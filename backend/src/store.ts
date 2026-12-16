import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { customAlphabet } from "nanoid";
import { config } from "./config.js";
import type { Playback, Room, RtcState, Settings, SyncReport } from "./types.js";

/** Lower case, no look-alike characters: easy to read out loud. */
const newRoomId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 8);

export const emptyRtc = (): RtcState => ({ mic: false, cam: false, screen: false, userStream: null, screenStream: null });
export const idleSync = (): SyncReport => ({ state: "idle", drift: 0, at: Date.now() });
export const emptyPlayback = (): Playback => ({ media: null, playing: false, position: 0, rate: 1, updatedAt: Date.now(), systemPaused: false, waiting: [] });

export function defaultSettings(name: string): Settings {
  return {
    name,
    description: "",
    visibility: "public",
    locked: false,
    maxMembers: 50,
    perms: { playback: "host", queue: "everyone", chat: "everyone" },
    waitForAll: true,
    autoplay: true,
    voteSort: true,
    slowMode: 0,
    reactions: true,
  };
}

/** Live, unsaved state of a room: sockets and timers. */
export interface Runtime {
  sockets: Map<string, string>;
  leaveTimers: Map<string, NodeJS.Timeout>;
  bufferTimers: Map<string, NodeJS.Timeout>;
  hostTimer: NodeJS.Timeout | null;
  waitTimer: NodeJS.Timeout | null;
  waitCooldownUntil: number;
  lastMessageAt: Map<string, number>;
}

const rooms = new Map<string, Room>();
const runtimes = new Map<string, Runtime>();
let dirty = false;
let saving = false;

export const get = (id: string) => rooms.get(id);
export const all = () => rooms.values();

export function runtime(id: string): Runtime {
  let rt = runtimes.get(id);
  if (!rt) {
    rt = { sockets: new Map(), leaveTimers: new Map(), bufferTimers: new Map(), hostTimer: null, waitTimer: null, waitCooldownUntil: 0, lastMessageAt: new Map() };
    runtimes.set(id, rt);
  }
  return rt;
}
export const peekRuntime = (id: string) => runtimes.get(id);

export function touch(room?: Room) {
  if (room) room.lastActiveAt = Date.now();
  dirty = true;
}

export function create(opts: { name: string; visibility: Settings["visibility"]; ownerId: string; passwordHash: string | null }): Room {
  let id = newRoomId();
  while (rooms.has(id)) id = newRoomId();
  const t = Date.now();
  const room: Room = {
    id,
    createdAt: t,
    lastActiveAt: t,
    ownerId: opts.ownerId,
    hostId: opts.ownerId,
    settings: { ...defaultSettings(opts.name), visibility: opts.visibility },
    passwordHash: opts.passwordHash,
    members: {},
    bans: [],
    playback: emptyPlayback(),
    queue: [],
    history: [],
    chat: [],
    pinnedId: null,
    polls: [],
    moments: [],
    marks: {},
    subtitles: null,
    stats: { watchedSeconds: 0, messages: 0, reactions: 0, played: 0, peak: 0 },
    beforeShare: null,
  };
  rooms.set(id, room);
  touch(room);
  return room;
}

export function remove(id: string) {
  const rt = runtimes.get(id);
  if (rt) {
    for (const t of [...rt.leaveTimers.values(), ...rt.bufferTimers.values()]) clearTimeout(t);
    if (rt.hostTimer) clearTimeout(rt.hostTimer);
    if (rt.waitTimer) clearTimeout(rt.waitTimer);
  }
  runtimes.delete(id);
  rooms.delete(id);
  touch();
}

/** A room read from disk: nobody is online yet, a playing film is paused where it was. */
function revive(raw: Room, savedAt: number): Room {
  const room: Room = { ...raw, settings: { ...defaultSettings(raw.settings?.name ?? "Kino"), ...raw.settings } };
  room.settings.perms = { ...defaultSettings("").perms, ...raw.settings?.perms };
  for (const m of Object.values(room.members)) {
    m.online = false;
    m.rtc = emptyRtc();
    m.sync = idleSync();
  }
  const pb = room.playback ?? emptyPlayback();
  if (pb.media?.kind === "screen") {
    room.playback = room.beforeShare ?? emptyPlayback();
    room.beforeShare = null;
  } else if (pb.playing) {
    const elapsed = Math.max(0, (savedAt - pb.updatedAt) / 1000) * pb.rate;
    const pos = pb.position + elapsed;
    room.playback = { ...pb, playing: false, position: pb.media?.duration ? Math.min(pos, pb.media.duration) : pos };
  }
  room.playback = { ...room.playback, updatedAt: Date.now(), systemPaused: false, waiting: [] };
  room.moments ??= [];
  room.marks ??= {};
  room.polls ??= [];
  room.history ??= [];
  room.bans ??= [];
  room.stats ??= { watchedSeconds: 0, messages: 0, reactions: 0, played: 0, peak: 0 };
  return room;
}

export async function load() {
  try {
    const json = JSON.parse(await readFile(config.dataFile, "utf8")) as { savedAt: number; rooms: Room[] };
    for (const raw of json.rooms ?? []) rooms.set(raw.id, revive(raw, json.savedAt ?? Date.now()));
    console.log(`Restored ${rooms.size} room(s) from ${config.dataFile}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Could not read saved rooms:", (err as Error).message);
  }
}

const serialize = () => JSON.stringify({ version: 2, savedAt: Date.now(), rooms: [...rooms.values()] });

export async function save() {
  if (!dirty || saving) return;
  dirty = false;
  saving = true;
  try {
    await mkdir(dirname(config.dataFile), { recursive: true });
    const tmp = `${config.dataFile}.tmp`;
    await writeFile(tmp, serialize());
    await rename(tmp, config.dataFile);
  } catch (err) {
    dirty = true;
    console.warn("Could not save rooms:", (err as Error).message);
  } finally {
    saving = false;
  }
}

export function saveSync() {
  try {
    mkdirSync(dirname(config.dataFile), { recursive: true });
    const tmp = `${config.dataFile}.tmp`;
    writeFileSync(tmp, serialize());
    renameSync(tmp, config.dataFile);
  } catch (err) {
    console.warn("Could not save rooms:", (err as Error).message);
  }
}

/** Removes rooms nobody used for a while and members who left long ago. */
export function sweep() {
  const t = Date.now();
  for (const room of rooms.values()) {
    const online = runtimes.get(room.id)?.sockets.size ?? 0;
    if (online === 0 && t - room.lastActiveAt > config.roomTtlHours * 3_600_000) {
      remove(room.id);
      continue;
    }
    for (const m of Object.values(room.members)) {
      if (!m.online && m.role === "member" && m.id !== room.ownerId && t - m.lastSeenAt > 7 * 86_400_000) delete room.members[m.id];
    }
  }
}
