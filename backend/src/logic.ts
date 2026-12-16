import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { nanoid } from "nanoid";
import { siteName } from "./media.js";
import type { ChatMessage, Level, Media, Member, Playback, QueueItem, Room, SysKey } from "./types.js";

export const now = () => Date.now();

/** A public id derived from the private device secret: the secret never leaves the device's own requests. */
export const memberIdFromSecret = (secret: string) => createHash("sha256").update(`wp:${secret}`).digest("base64url").slice(0, 16);

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString("hex")}:${scryptSync(pw, salt, 32).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [, saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(pw, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

/** Where the film is right now, by the server's clock. */
export function position(pb: Playback, at = now()): number {
  if (!pb.media) return 0;
  if (!pb.playing || at < pb.updatedAt) return pb.position;
  const t = pb.position + ((at - pb.updatedAt) / 1000) * pb.rate;
  return pb.media.duration ? Math.min(t, pb.media.duration) : t;
}

export const rank = (m: Member) => (m.role === "host" ? 2 : m.role === "cohost" ? 1 : 0);
export const isMod = (m: Member) => m.role !== "member";

export function allowed(m: Member, level: Level): boolean {
  if (m.role === "host" || level === "everyone") return true;
  return level === "cohosts" && m.role === "cohost";
}

export const onlineMembers = (room: Room) => Object.values(room.members).filter((m) => m.online);

export function setHost(room: Room, id: string) {
  const prev = room.members[room.hostId];
  if (prev && prev.id !== id) prev.role = "cohost";
  room.hostId = id;
  const next = room.members[id];
  if (next) next.role = "host";
}

export function message(partial: Partial<ChatMessage> & Pick<ChatMessage, "type">): ChatMessage {
  return {
    id: nanoid(10),
    at: now(),
    userId: null,
    name: null,
    hue: null,
    text: "",
    sys: null,
    replyTo: null,
    reactions: {},
    mediaTime: null,
    edited: false,
    deleted: false,
    ...partial,
  };
}

export function pushMessage(room: Room, msg: ChatMessage) {
  room.chat.push(msg);
  if (room.chat.length > 300) room.chat.splice(0, room.chat.length - 300);
}

export const systemMessage = (key: SysKey, p: Record<string, string | number> = {}) => message({ type: "system", sys: { key, p } });

export function sortQueue(room: Room) {
  if (!room.settings.voteSort) return;
  room.queue.sort((a, b) => b.votes.length - a.votes.length || a.addedAt - b.addedAt);
}

export function takeNext(room: Room): Media | undefined {
  sortQueue(room);
  const next = room.queue.shift();
  if (!next) return undefined;
  const { votes: _votes, ...media } = next as QueueItem;
  return media;
}

/** Puts a new film on the screen; the one before it goes into the history. */
export function setMedia(room: Room, media: Media | null, opts: { play: boolean; position?: number; lead?: number }) {
  const prev = room.playback.media;
  if (prev && prev.kind !== "screen" && prev.id !== media?.id) {
    room.history.push({ ...prev, playedAt: now() });
    if (room.history.length > 50) room.history.splice(0, room.history.length - 50);
  }
  if (prev?.kind === "screen") room.beforeShare = null;
  room.playback = {
    media,
    playing: !!media && opts.play,
    position: opts.position ?? 0,
    rate: 1,
    updatedAt: now() + (opts.lead ?? 0),
    systemPaused: false,
    waiting: [],
  };
  if (media && media.kind !== "screen") room.stats.played += 1;
  if (room.subtitles && room.subtitles.mediaId !== media?.id) room.subtitles = null;
  // reaction marks are kept for the last few films only
  const keep = new Set([media?.id, ...room.history.slice(-10).map((h) => h.id)]);
  for (const id of Object.keys(room.marks)) if (!keep.has(id)) delete room.marks[id];
  room.moments = room.moments.filter((m) => keep.has(m.mediaId)).slice(-300);
}

export function publicSettings(room: Room) {
  return { ...room.settings, hasPassword: !!room.passwordHash };
}

export function snapshot(room: Room) {
  const mediaId = room.playback.media?.id;
  return {
    id: room.id,
    ownerId: room.ownerId,
    hostId: room.hostId,
    createdAt: room.createdAt,
    settings: publicSettings(room),
    members: onlineMembers(room),
    playback: room.playback,
    queue: room.queue,
    history: room.history.slice(-30),
    chat: room.chat.slice(-150),
    pinned: room.chat.find((m) => m.id === room.pinnedId && !m.deleted) ?? null,
    polls: room.polls,
    moments: room.moments.filter((m) => m.mediaId === mediaId),
    marks: mediaId ? (room.marks[mediaId] ?? []) : [],
    subtitles: room.subtitles && room.subtitles.mediaId === mediaId ? room.subtitles : null,
    stats: room.stats,
    serverNow: now(),
  };
}

/** What the lobby shows about a room. */
export function preview(room: Room, online: number) {
  const media = room.playback.media;
  const people = onlineMembers(room)
    .sort((a, b) => rank(b) - rank(a) || a.joinedAt - b.joinedAt)
    .slice(0, 6)
    .map((m) => ({ name: m.name, hue: m.hue }));
  return {
    id: room.id,
    name: room.settings.name,
    description: room.settings.description,
    online,
    max: room.settings.maxMembers,
    locked: room.settings.locked,
    hasPassword: !!room.passwordHash,
    visibility: room.settings.visibility,
    playing: media
      ? {
          title: media.title,
          thumb: media.thumb,
          kind: media.kind,
          // only the site's name: a page link can carry private tokens, and the lobby is open to anyone with the room link
          site: media.kind === "web" ? siteName(media.src) : null,
          live: media.live,
          playing: room.playback.playing,
        }
      : null,
    people,
  };
}
