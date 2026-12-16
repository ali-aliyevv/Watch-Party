import { randomInt } from "node:crypto";
import { nanoid } from "nanoid";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import { MediaError, parseInput, resolveMedia, siteName } from "./media.js";
import {
  allowed, hashPassword, isMod, memberIdFromSecret, message, now, onlineMembers, position, publicSettings,
  pushMessage, rank, setHost, setMedia, snapshot, sortQueue, systemMessage, takeNext, verifyPassword,
} from "./logic.js";
import * as store from "./store.js";
import { REACTIONS, type Media, type Member, type Room, type SysKey } from "./types.js";

type Ack = (res: unknown) => void;
type Ctx = { room: Room; member: Member; rt: store.Runtime };
interface SocketData { roomId?: string; memberId?: string }

const OK = { ok: true };
const SEEK_LEAD_MS = 900;
/** Longest a jump waits for everyone's player to load the new spot. */
const SEEK_WAIT_MS = 6000;
const fail = (error: string, extra: Record<string, unknown> = {}) => ({ ok: false, error, ...extra });

/** Token buckets per socket: [burst, refill per second]. */
const LIMITS: Record<string, [number, number]> = {
  "chat:send": [6, 0.8],
  "chat:typing": [4, 0.5],
  reaction: [10, 2.5],
  "queue:add": [8, 0.3],
  "queue:addMany": [2, 0.05],
  "rtc:signal": [400, 80],
  "member:status": [10, 3],
  "time:sync": [24, 2],
  "room:join": [6, 0.2],
  "poll:create": [3, 0.05],
  "moment:add": [6, 0.3],
  "subtitles:set": [3, 0.05],
  "media:follow": [6, 0.5],
};
class Bucket {
  private tokens: number;
  private last = Date.now();
  constructor(private cap: number, private perSec: number) { this.tokens = cap; }
  take() {
    const t = Date.now();
    this.tokens = Math.min(this.cap, this.tokens + ((t - this.last) / 1000) * this.perSec);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

const levelZ = z.enum(["everyone", "cohosts", "host"]);
const reactionZ = z.enum(REACTIONS);
const idZ = z.string().min(1).max(40);

export function registerSockets(io: Server) {
  // ── emitters ────────────────────────────────────────────────────────────
  const emitPlayback = (room: Room, extra: Record<string, unknown> = {}) =>
    io.to(room.id).emit("playback", { ...room.playback, serverNow: now(), ...extra });
  const emitQueue = (room: Room) => io.to(room.id).emit("queue", room.queue);
  const emitMembers = (room: Room) => io.to(room.id).emit("members", { members: onlineMembers(room), hostId: room.hostId });
  const emitMember = (room: Room, m: Member) => io.to(room.id).emit("member", m);
  const emitSettings = (room: Room) => io.to(room.id).emit("settings", publicSettings(room));
  const emitPolls = (room: Room) => io.to(room.id).emit("polls", room.polls);
  const emitMoments = (room: Room) => io.to(room.id).emit("moments", room.moments.filter((m) => m.mediaId === room.playback.media?.id));
  const emitPinned = (room: Room) => io.to(room.id).emit("pinned", room.chat.find((m) => m.id === room.pinnedId && !m.deleted) ?? null);

  /** Everything that belongs to the film on screen changes together. */
  function emitMediaChange(room: Room) {
    const id = room.playback.media?.id;
    emitPlayback(room);
    emitQueue(room);
    io.to(room.id).emit("history", room.history.slice(-30));
    emitMoments(room);
    io.to(room.id).emit("marks", id ? (room.marks[id] ?? []) : []);
    io.to(room.id).emit("subtitles", room.subtitles && room.subtitles.mediaId === id ? room.subtitles : null);
  }

  function sys(room: Room, key: SysKey, p: Record<string, string | number> = {}) {
    const msg = systemMessage(key, p);
    pushMessage(room, msg);
    io.to(room.id).emit("chat", msg);
  }

  // ── room level helpers ─────────────────────────────────────────────────
  function scheduleHostHandoff(room: Room) {
    const rt = store.runtime(room.id);
    if (rt.hostTimer) return;
    rt.hostTimer = setTimeout(() => {
      rt.hostTimer = null;
      if (!store.get(room.id) || room.members[room.hostId]?.online) return;
      const next = onlineMembers(room).sort((a, b) => rank(b) - rank(a) || a.joinedAt - b.joinedAt)[0];
      if (!next) return;
      setHost(room, next.id);
      sys(room, "host", { name: next.name });
      emitMembers(room);
      store.touch(room);
    }, 45_000);
  }

  function clearWait(room: Room) {
    const rt = store.runtime(room.id);
    if (rt.waitTimer) clearTimeout(rt.waitTimer);
    rt.waitTimer = null;
    for (const t of rt.bufferTimers.values()) clearTimeout(t);
    rt.bufferTimers.clear();
  }

  function resumeFromWait(room: Room) {
    const pb = room.playback;
    if (!pb.systemPaused) return;
    clearWait(room);
    room.playback = { ...pb, playing: true, updatedAt: now() + 700, systemPaused: false, waiting: [] };
    store.runtime(room.id).waitCooldownUntil = now() + 5000;
    emitPlayback(room);
  }

  function dropFromWaiting(room: Room, id: string) {
    const pb = room.playback;
    if (!pb.systemPaused || !pb.waiting.includes(id)) return;
    pb.waiting = pb.waiting.filter((w) => w !== id);
    if (pb.waiting.length === 0) resumeFromWait(room);
    else emitPlayback(room);
  }

  /**
   * Wait for everyone: a member stuck buffering pauses the room until they catch up (20 s at most).
   * `fresh` says the report answers the room's current state, so a report sent before a jump cannot end the wait it started.
   */
  function onSyncReport(room: Room, member: Member, fresh: boolean) {
    const rt = store.runtime(room.id);
    const pb = room.playback;
    const stuck = member.sync.state === "buffering" || member.sync.state === "stalled";
    if (!stuck) {
      clearTimeout(rt.bufferTimers.get(member.id));
      rt.bufferTimers.delete(member.id);
      if (member.sync.state === "ok" && fresh) dropFromWaiting(room, member.id);
      return;
    }
    if (!room.settings.waitForAll || !pb.media || pb.media.live || pb.media.kind === "screen") return;
    if (pb.systemPaused) {
      if (!pb.waiting.includes(member.id)) { pb.waiting.push(member.id); emitPlayback(room); }
      return;
    }
    if (!pb.playing || now() < rt.waitCooldownUntil || rt.bufferTimers.has(member.id)) return;
    rt.bufferTimers.set(member.id, setTimeout(() => {
      rt.bufferTimers.delete(member.id);
      const m = room.members[member.id];
      const cur = room.playback;
      if (!m?.online || !(m.sync.state === "buffering" || m.sync.state === "stalled") || !cur.playing || cur.systemPaused) return;
      room.playback = { ...cur, playing: false, position: position(cur), updatedAt: now(), systemPaused: true, waiting: [m.id] };
      rt.waitTimer = setTimeout(() => resumeFromWait(room), 20_000);
      emitPlayback(room);
    }, 1800));
  }

  function stopShare(room: Room) {
    const prev = room.beforeShare;
    room.beforeShare = null;
    room.playback = prev
      ? { ...prev, playing: false, updatedAt: now(), systemPaused: false, waiting: [] }
      : { media: null, playing: false, position: 0, rate: 1, updatedAt: now(), systemPaused: false, waiting: [] };
    sys(room, "unshare");
    emitMediaChange(room);
  }

  function advance(room: Room, by: Member | null) {
    const next = takeNext(room);
    if (next) {
      setMedia(room, next, { play: true, lead: 800 });
      sys(room, "now", { title: next.title, name: by?.name ?? "" });
      emitMediaChange(room);
    } else {
      const pb = room.playback;
      room.playback = { ...pb, playing: false, position: pb.media?.duration ?? position(pb), updatedAt: now(), systemPaused: false, waiting: [] };
      emitPlayback(room);
    }
    store.touch(room);
  }

  async function mediaFromInput(input: string, member: Member): Promise<Media> {
    const parsed = parseInput(input);
    if (!parsed) throw new MediaError("unsupported");
    if (parsed.type === "playlist") throw new MediaError("playlist", { list: parsed.list });
    const ref = await resolveMedia(parsed);
    return { ...ref, id: nanoid(10), addedBy: member.id, addedByName: member.name, addedAt: now() };
  }

  // ── the clock: stats and films that ran out ─────────────────────────────
  setInterval(() => {
    for (const room of store.all()) {
      const rt = store.peekRuntime(room.id);
      if (!rt || rt.sockets.size === 0) continue;
      const pb = room.playback;
      if (!pb.playing || !pb.media || now() < pb.updatedAt) continue;
      room.stats.watchedSeconds += 1;
      store.touch();
      const d = pb.media.duration;
      if (d && !pb.media.live && position(pb) >= d && now() - pb.updatedAt > 4000) {
        // nobody reported the end (every tab in the background): move on ourselves after a short grace
        const over = pb.position + ((now() - pb.updatedAt) / 1000) * pb.rate - d;
        if (over > 4) {
          if (room.settings.autoplay) advance(room, null);
          else { room.playback = { ...pb, playing: false, position: d, updatedAt: now() }; emitPlayback(room); }
        }
      }
    }
  }, 1000);

  io.on("connection", (socket: Socket) => {
    const data = socket.data as SocketData;
    const buckets = new Map<string, Bucket>();
    const limited = (ev: string) => {
      let b = buckets.get(ev);
      if (!b) {
        const [cap, rate] = LIMITS[ev] ?? [40, 8];
        b = new Bucket(cap, rate);
        buckets.set(ev, b);
      }
      return !b.take();
    };

    function ctx(): Ctx | null {
      if (!data.roomId || !data.memberId) return null;
      const room = store.get(data.roomId);
      const member = room?.members[data.memberId];
      if (!room || !member || !member.online) return null;
      return { room, member, rt: store.runtime(room.id) };
    }

    function on<S extends z.ZodType>(ev: string, schema: S, fn: (d: z.output<S>, ack: Ack) => unknown) {
      socket.on(ev, async (payload: unknown, maybeAck?: unknown) => {
        const ack: Ack = typeof maybeAck === "function" ? (maybeAck as Ack) : () => {};
        if (limited(ev)) return ack(fail("rate"));
        const parsed = schema.safeParse(payload ?? {});
        if (!parsed.success) return ack(fail("invalid"));
        try {
          await fn(parsed.data, ack);
        } catch (err) {
          console.error(`[${ev}]`, err);
          ack(fail("server"));
        }
      });
    }

    function inRoom<S extends z.ZodType>(ev: string, schema: S, fn: (d: z.output<S>, c: Ctx, ack: Ack) => unknown) {
      on(ev, schema, (d, ack) => {
        const c = ctx();
        if (!c) return ack(fail("no-room"));
        return fn(d, c, ack);
      });
    }

    const can = (c: Ctx, what: "playback" | "queue" | "chat") => allowed(c.member, c.room.settings.perms[what]);

    socket.on("time:sync", (_t0: unknown, ack?: unknown) => {
      if (typeof ack === "function" && !limited("time:sync")) (ack as Ack)(now());
    });

    // ── joining and leaving ──────────────────────────────────────────────
    function leaveCurrent() {
      const c = ctx();
      if (!c) {
        if (data.roomId) socket.leave(data.roomId);
        data.roomId = data.memberId = undefined;
        return;
      }
      const { room, member, rt } = c;
      socket.leave(room.id);
      data.roomId = data.memberId = undefined;
      if (rt.sockets.get(member.id) !== socket.id) return; // a newer tab took over this seat
      rt.sockets.delete(member.id);
      member.online = false;
      member.lastSeenAt = now();
      member.rtc = store.emptyRtc();
      member.sync = store.idleSync();
      clearTimeout(rt.bufferTimers.get(member.id));
      rt.bufferTimers.delete(member.id);
      if (room.playback.media?.kind === "screen" && room.playback.media.src === member.id) stopShare(room);
      dropFromWaiting(room, member.id);
      rt.leaveTimers.set(member.id, setTimeout(() => {
        rt.leaveTimers.delete(member.id);
        const m = room.members[member.id];
        if (m && !m.online && store.get(room.id)) sys(room, "leave", { name: m.name });
      }, 20_000));
      if (room.hostId === member.id) scheduleHostHandoff(room);
      io.to(room.id).emit("rtc:left", member.id);
      emitMembers(room);
      store.touch(room);
    }

    on("room:join", z.object({
      roomId: z.string().trim().min(4).max(40),
      secret: z.string().min(16).max(200),
      name: z.string().trim().min(1).max(32),
      hue: z.number().int().min(0).max(359),
      password: z.string().max(128).optional(),
    }), async (d, ack) => {
      const room = store.get(d.roomId.toLowerCase());
      if (!room) return ack(fail("not-found"));
      const id = memberIdFromSecret(d.secret);
      if (room.bans.includes(id)) return ack(fail("banned"));
      if (data.roomId) leaveCurrent();

      const rt = store.runtime(room.id);
      const existing = room.members[id];
      const privileged = room.ownerId === id || (existing && existing.role !== "member");
      if (!privileged) {
        if (room.settings.locked && !existing) return ack(fail("locked"));
        if (room.passwordHash && !existing) {
          if (!d.password) return ack(fail("password-required"));
          if (!verifyPassword(d.password, room.passwordHash)) return ack(fail("password"));
        }
        if (!existing?.online && onlineMembers(room).length >= room.settings.maxMembers) return ack(fail("full"));
      }

      const t = now();
      const previous = rt.sockets.get(id);
      if (previous && previous !== socket.id) {
        const old = io.sockets.sockets.get(previous);
        if (old) {
          old.emit("room:replaced");
          old.leave(room.id);
          (old.data as SocketData).roomId = (old.data as SocketData).memberId = undefined;
        }
      }
      const returning = !!existing && (existing.online || t - existing.lastSeenAt < 20_000);
      const member: Member = existing ?? {
        id, name: d.name, hue: d.hue, role: "member", online: true, joinedAt: t, lastSeenAt: t, rtc: store.emptyRtc(), sync: store.idleSync(),
      };
      Object.assign(member, { name: d.name, hue: d.hue, online: true, lastSeenAt: t, rtc: store.emptyRtc(), sync: store.idleSync() });
      room.members[id] = member;

      if (room.ownerId === id && room.hostId !== id) setHost(room, id); // the owner always gets the room back
      else if (!room.members[room.hostId]) setHost(room, id);
      else if (room.hostId === id) member.role = "host";
      else if (!room.members[room.hostId].online) scheduleHostHandoff(room);
      if (room.hostId === id && rt.hostTimer) { clearTimeout(rt.hostTimer); rt.hostTimer = null; }

      clearTimeout(rt.leaveTimers.get(id));
      rt.leaveTimers.delete(id);
      rt.sockets.set(id, socket.id);
      if (!returning) sys(room, "join", { name: member.name });
      data.roomId = room.id;
      data.memberId = id;
      await socket.join(room.id);
      room.stats.peak = Math.max(room.stats.peak, onlineMembers(room).length);
      store.touch(room);
      ack({ ok: true, me: id, state: snapshot(room) });
      emitMembers(room);
    });

    on("room:leave", z.unknown(), (_d, ack) => { leaveCurrent(); ack(OK); });
    socket.on("disconnect", () => leaveCurrent());

    inRoom("profile:update", z.object({ name: z.string().trim().min(1).max(32), hue: z.number().int().min(0).max(359) }), (d, c, ack) => {
      c.member.name = d.name;
      c.member.hue = d.hue;
      emitMember(c.room, c.member);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("room:info", z.unknown(), (_d, c, ack) => {
      ack({ ok: true, stats: c.room.stats, createdAt: c.room.createdAt, bans: c.room.bans.length });
    });

    // ── playback ─────────────────────────────────────────────────────────
    const posZ = z.number().min(0).max(864_000);

    inRoom("playback:play", z.object({ position: posZ.optional() }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      if (!pb.media) return ack(fail("no-media"));
      clearWait(c.room);
      c.room.playback = { ...pb, playing: true, position: d.position ?? position(pb), updatedAt: now(), systemPaused: false, waiting: [] };
      emitPlayback(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("playback:pause", z.object({ position: posZ.optional() }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      if (!pb.media) return ack(fail("no-media"));
      clearWait(c.room);
      c.room.playback = { ...pb, playing: false, position: d.position ?? position(pb), updatedAt: now(), systemPaused: false, waiting: [] };
      emitPlayback(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("playback:seek", z.object({ position: posZ }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      if (!pb.media || pb.media.live) return ack(fail("no-media"));
      const target = pb.media.duration ? Math.min(d.position, pb.media.duration) : d.position;
      const watching = Object.values(c.room.members)
        .filter((m) => m.online && (m.sync.state === "ok" || m.sync.state === "buffering" || m.sync.state === "stalled"))
        .map((m) => m.id);
      if ((pb.playing || pb.systemPaused) && c.room.settings.waitForAll && watching.length > 0) {
        // everyone jumps while paused; the film starts again on one tick once every player has loaded the new spot
        clearWait(c.room);
        c.room.playback = { ...pb, playing: false, position: target, updatedAt: now(), systemPaused: true, waiting: watching };
        store.runtime(c.room.id).waitTimer = setTimeout(() => resumeFromWait(c.room), SEEK_WAIT_MS);
      } else {
        // without waiting: a short lead, so every player jumps, buffers and starts on the same tick
        c.room.playback = { ...pb, position: target, updatedAt: now() + (pb.playing ? SEEK_LEAD_MS : 0) };
      }
      emitPlayback(c.room, { seek: true });
      store.touch(c.room);
      ack(OK);
    });

    inRoom("playback:rate", z.object({ rate: z.number().min(0.25).max(2) }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      c.room.playback = { ...pb, position: position(pb), rate: Math.round(d.rate * 100) / 100, updatedAt: now() };
      emitPlayback(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("playback:countdown", z.object({ seconds: z.number().int().min(3).max(10) }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      if (!pb.media) return ack(fail("no-media"));
      clearWait(c.room);
      c.room.playback = { ...pb, playing: true, position: position(pb), updatedAt: now() + d.seconds * 1000, systemPaused: false, waiting: [] };
      sys(c.room, "countdown", { name: c.member.name, seconds: d.seconds });
      emitPlayback(c.room, { countdown: d.seconds });
      store.touch(c.room);
      ack(OK);
    });

    inRoom("playback:resync", z.unknown(), (_d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      emitPlayback(c.room, { seek: true });
      ack(OK);
    });

    inRoom("playback:ended", z.object({ mediaId: idZ }), (d, c, ack) => {
      const pb = c.room.playback;
      ack(OK);
      if (!pb.media || pb.media.id !== d.mediaId || pb.media.live || !pb.playing) return;
      const dur = pb.media.duration;
      if (dur && position(pb) < dur - 5) return; // a player that ran ahead does not end the film for everyone
      if (c.room.settings.autoplay) advance(c.room, null);
      else {
        c.room.playback = { ...pb, playing: false, position: dur ?? position(pb), updatedAt: now() };
        emitPlayback(c.room);
      }
    });

    inRoom("playback:duration", z.object({ mediaId: idZ, duration: z.number().positive().max(864_000) }), (d, c, ack) => {
      const media = c.room.playback.media;
      ack(OK);
      if (!media || media.id !== d.mediaId || media.duration || media.live) return;
      media.duration = Math.round(d.duration * 10) / 10;
      emitPlayback(c.room);
      store.touch(c.room);
    });

    inRoom("member:status", z.object({
      state: z.enum(["ok", "buffering", "stalled", "idle", "nofile", "error", "noext", "notab"]),
      drift: z.number().min(-1e5).max(1e5),
      /** The updatedAt of the room state this report answers. */
      pb: z.number().optional(),
    }), (d, c, ack) => {
      c.member.sync = { state: d.state, drift: Math.round(d.drift * 100) / 100, at: now() };
      socket.to(c.room.id).volatile.emit("member:sync", { id: c.member.id, sync: c.member.sync });
      onSyncReport(c.room, c.member, d.pb === undefined || d.pb === c.room.playback.updatedAt);
      ack(OK);
    });

    /**
     * Netflix and other sites move on by themselves (the next episode, a link clicked on the page).
     * Someone who may steer the room tells it where their tab went, and everyone else follows.
     */
    inRoom("media:follow", z.object({
      mediaId: idZ,
      src: z.string().trim().min(1).max(2000),
      title: z.string().trim().max(200).optional(),
      position: posZ.optional(),
      duration: z.number().positive().max(864_000).optional(),
    }), (d, c, ack) => {
      const pb = c.room.playback;
      const cur = pb.media;
      if (!cur || cur.id !== d.mediaId || (cur.kind !== "netflix" && cur.kind !== "web")) return ack(fail("no-media"));
      if (!can(c, "playback")) return ack(fail("forbidden"));
      let src = d.src;
      if (cur.kind === "netflix") {
        if (!/^\d{5,10}$/.test(src)) return ack(fail("invalid"));
      } else {
        const parsed = parseInput(src);
        if (!parsed || parsed.type !== "media" || parsed.kind !== "web") return ack(fail("invalid"));
        src = parsed.src;
      }
      const title = d.title?.slice(0, 200);
      if (src === cur.src) {
        // the same film, now with its real name
        if (title && title !== cur.title) {
          cur.title = title;
          emitPlayback(c.room);
          store.touch(c.room);
        }
        return ack(OK);
      }
      const media: Media = {
        ...cur,
        id: nanoid(10),
        src,
        title: title || (cur.kind === "netflix" ? "Netflix" : siteName(src)),
        // the next episode of a show keeps the show's poster
        thumb: cur.kind === "netflix" ? cur.thumb : null,
        duration: d.duration ?? null,
        addedBy: c.member.id,
        addedByName: c.member.name,
        addedAt: now(),
      };
      clearWait(c.room);
      setMedia(c.room, media, { play: pb.playing || pb.systemPaused, position: d.position ?? 0 });
      sys(c.room, "now", { title: media.title, name: c.member.name });
      emitMediaChange(c.room);
      store.touch(c.room);
      ack({ ok: true, media });
    });

    // ── queue ────────────────────────────────────────────────────────────
    inRoom("queue:add", z.object({
      input: z.string().trim().min(1).max(2000).optional(),
      local: z.object({ name: z.string().min(1).max(255), size: z.number().int().min(0), duration: z.number().positive().optional() }).optional(),
      playNow: z.boolean().optional(),
    }), async (d, c, ack) => {
      if (!can(c, "queue")) return ack(fail("forbidden"));
      if (c.room.queue.length >= 200) return ack(fail("queue-full"));
      let media: Media;
      if (d.local) {
        media = {
          id: nanoid(10), kind: "local", src: `${d.local.name}|${d.local.size}`, title: d.local.name.slice(0, 200), thumb: null,
          duration: d.local.duration ?? null, live: false, addedBy: c.member.id, addedByName: c.member.name, addedAt: now(),
        };
      } else if (d.input) {
        try {
          media = await mediaFromInput(d.input, c.member);
        } catch (err) {
          if (err instanceof MediaError) return ack(fail(err.code, err.data ?? {}));
          throw err;
        }
      } else return ack(fail("invalid"));
      if (!store.get(c.room.id)) return ack(fail("no-room"));

      if ((d.playNow && can(c, "playback")) || !c.room.playback.media) {
        setMedia(c.room, media, { play: true, lead: 600 });
        sys(c.room, "now", { title: media.title, name: c.member.name });
        emitMediaChange(c.room);
      } else {
        c.room.queue.push({ ...media, votes: [] });
        sortQueue(c.room);
        sys(c.room, "added", { title: media.title, name: c.member.name });
        emitQueue(c.room);
      }
      store.touch(c.room);
      ack({ ok: true, media });
    });

    inRoom("queue:addMany", z.object({ inputs: z.array(z.string().max(300)).min(1).max(50) }), async (d, c, ack) => {
      if (!can(c, "queue")) return ack(fail("forbidden"));
      const room = c.room;
      const space = 200 - room.queue.length;
      const inputs = d.inputs.slice(0, Math.max(0, space));
      const results: Media[] = [];
      for (let i = 0; i < inputs.length; i += 5) {
        const batch = await Promise.allSettled(inputs.slice(i, i + 5).map((x) => mediaFromInput(x, c.member)));
        for (const r of batch) if (r.status === "fulfilled") results.push(r.value);
      }
      if (!store.get(room.id) || results.length === 0) return ack(fail("unsupported"));
      let start = 0;
      if (!room.playback.media) {
        setMedia(room, results[0], { play: true, lead: 600 });
        start = 1;
      }
      for (const m of results.slice(start)) room.queue.push({ ...m, votes: [] });
      sortQueue(room);
      sys(room, "added", { title: `${results.length}`, name: c.member.name, many: 1 });
      if (start) emitMediaChange(room); else emitQueue(room);
      store.touch(room);
      ack({ ok: true, count: results.length });
    });

    inRoom("queue:vote", z.object({ id: idZ }), (d, c, ack) => {
      const item = c.room.queue.find((q) => q.id === d.id);
      if (!item) return ack(fail("not-found"));
      item.votes = item.votes.includes(c.member.id) ? item.votes.filter((v) => v !== c.member.id) : [...item.votes, c.member.id];
      sortQueue(c.room);
      emitQueue(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("queue:remove", z.object({ id: idZ }), (d, c, ack) => {
      const item = c.room.queue.find((q) => q.id === d.id);
      if (!item) return ack(fail("not-found"));
      if (item.addedBy !== c.member.id && !isMod(c.member)) return ack(fail("forbidden"));
      c.room.queue = c.room.queue.filter((q) => q.id !== d.id);
      emitQueue(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("queue:move", z.object({ id: idZ, to: z.number().int().min(0).max(199) }), (d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      const from = c.room.queue.findIndex((q) => q.id === d.id);
      if (from < 0) return ack(fail("not-found"));
      const [item] = c.room.queue.splice(from, 1);
      c.room.queue.splice(Math.min(d.to, c.room.queue.length), 0, item);
      if (c.room.settings.voteSort) { c.room.settings.voteSort = false; emitSettings(c.room); }
      emitQueue(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("queue:shuffle", z.unknown(), (_d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      const q = c.room.queue;
      for (let i = q.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [q[i], q[j]] = [q[j], q[i]];
      }
      if (c.room.settings.voteSort) { c.room.settings.voteSort = false; emitSettings(c.room); }
      emitQueue(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("queue:clear", z.unknown(), (_d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      c.room.queue = [];
      emitQueue(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("queue:next", z.unknown(), (_d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      if (c.room.playback.media?.kind === "screen") return ack(fail("sharing"));
      advance(c.room, c.member);
      ack(OK);
    });

    inRoom("queue:play", z.object({ id: idZ }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const i = c.room.queue.findIndex((q) => q.id === d.id);
      if (i < 0) return ack(fail("not-found"));
      const [{ votes: _v, ...media }] = c.room.queue.splice(i, 1);
      setMedia(c.room, media, { play: true, lead: 600 });
      sys(c.room, "now", { title: media.title, name: c.member.name });
      emitMediaChange(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("history:replay", z.object({ id: idZ, now: z.boolean().optional() }), (d, c, ack) => {
      const item = c.room.history.find((h) => h.id === d.id);
      if (!item) return ack(fail("not-found"));
      const { playedAt: _p, ...rest } = item;
      const media: Media = { ...rest, id: nanoid(10), addedBy: c.member.id, addedByName: c.member.name, addedAt: now() };
      if (d.now && can(c, "playback")) {
        setMedia(c.room, media, { play: true, lead: 600 });
        sys(c.room, "now", { title: media.title, name: c.member.name });
        emitMediaChange(c.room);
      } else {
        if (!can(c, "queue")) return ack(fail("forbidden"));
        c.room.queue.push({ ...media, votes: [] });
        sortQueue(c.room);
        emitQueue(c.room);
      }
      store.touch(c.room);
      ack(OK);
    });

    // ── chat ─────────────────────────────────────────────────────────────
    inRoom("chat:send", z.object({ text: z.string().trim().min(1).max(1000), replyTo: idZ.optional() }), (d, c, ack) => {
      if (!can(c, "chat")) return ack(fail("forbidden"));
      const slow = c.room.settings.slowMode;
      if (slow > 0 && !isMod(c.member)) {
        const wait = (c.rt.lastMessageAt.get(c.member.id) ?? 0) + slow * 1000 - now();
        if (wait > 0) return ack(fail("slow", { wait: Math.ceil(wait / 1000) }));
      }
      c.rt.lastMessageAt.set(c.member.id, now());

      let text = d.text;
      let type: "text" | "me" = "text";
      const roll = text.match(/^\/roll(?:\s+(\d{1,7}))?\s*$/i);
      if (roll) {
        const max = Math.min(1_000_000, Math.max(2, Number(roll[1] ?? 100)));
        sys(c.room, "roll", { name: c.member.name, value: randomInt(1, max + 1), max });
        store.touch(c.room);
        return ack(OK);
      }
      if (/^\/me\s+\S/i.test(text)) {
        type = "me";
        text = text.replace(/^\/me\s+/i, "");
      }
      const target = d.replyTo ? c.room.chat.find((m) => m.id === d.replyTo && !m.deleted && m.type !== "system") : undefined;
      const pb = c.room.playback;
      const msg = message({
        type,
        userId: c.member.id,
        name: c.member.name,
        hue: c.member.hue,
        text,
        replyTo: target ? { id: target.id, name: target.name ?? "", text: target.text.slice(0, 140) } : null,
        mediaTime: pb.media && !pb.media.live && pb.media.kind !== "screen" ? Math.round(position(pb)) : null,
      });
      pushMessage(c.room, msg);
      c.room.stats.messages += 1;
      io.to(c.room.id).emit("chat", msg);
      store.touch(c.room);
      ack({ ok: true, id: msg.id });
    });

    inRoom("chat:react", z.object({ id: idZ, r: reactionZ }), (d, c, ack) => {
      const msg = c.room.chat.find((m) => m.id === d.id);
      if (!msg || msg.deleted || msg.type === "system") return ack(fail("not-found"));
      const list = msg.reactions[d.r] ?? [];
      msg.reactions[d.r] = list.includes(c.member.id) ? list.filter((x) => x !== c.member.id) : [...list, c.member.id];
      if (msg.reactions[d.r]!.length === 0) delete msg.reactions[d.r];
      io.to(c.room.id).emit("chat:update", msg);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("chat:edit", z.object({ id: idZ, text: z.string().trim().min(1).max(1000) }), (d, c, ack) => {
      const msg = c.room.chat.find((m) => m.id === d.id);
      if (!msg || msg.deleted || msg.userId !== c.member.id) return ack(fail("forbidden"));
      msg.text = d.text;
      msg.edited = true;
      io.to(c.room.id).emit("chat:update", msg);
      if (c.room.pinnedId === msg.id) emitPinned(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("chat:delete", z.object({ id: idZ }), (d, c, ack) => {
      const msg = c.room.chat.find((m) => m.id === d.id);
      if (!msg || msg.type === "system") return ack(fail("not-found"));
      if (msg.userId !== c.member.id && !isMod(c.member)) return ack(fail("forbidden"));
      Object.assign(msg, { deleted: true, text: "", reactions: {}, replyTo: null });
      io.to(c.room.id).emit("chat:update", msg);
      if (c.room.pinnedId === msg.id) { c.room.pinnedId = null; emitPinned(c.room); }
      store.touch(c.room);
      ack(OK);
    });

    inRoom("chat:pin", z.object({ id: idZ.nullable() }), (d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      const msg = d.id ? c.room.chat.find((m) => m.id === d.id && !m.deleted && m.type !== "system") : null;
      if (d.id && !msg) return ack(fail("not-found"));
      c.room.pinnedId = msg?.id ?? null;
      emitPinned(c.room);
      if (msg) sys(c.room, "pin", { name: c.member.name });
      store.touch(c.room);
      ack(OK);
    });

    inRoom("chat:typing", z.unknown(), (_d, c) => {
      socket.to(c.room.id).volatile.emit("typing", { id: c.member.id, name: c.member.name });
    });

    // ── reactions on the film ────────────────────────────────────────────
    inRoom("reaction", z.object({ r: reactionZ }), (d, c, ack) => {
      if (!c.room.settings.reactions) return ack(fail("forbidden"));
      const pb = c.room.playback;
      const timed = pb.media && !pb.media.live && pb.media.kind !== "screen";
      const t = timed ? Math.round(position(pb) * 10) / 10 : null;
      if (timed && pb.media) {
        const marks = (c.room.marks[pb.media.id] ??= []);
        marks.push({ t: t!, r: d.r });
        if (marks.length > 3000) marks.splice(0, marks.length - 3000);
      }
      c.room.stats.reactions += 1;
      io.to(c.room.id).emit("reaction", { id: nanoid(8), by: c.member.id, r: d.r, t, mediaId: pb.media?.id ?? null });
      store.touch(c.room);
      ack(OK);
    });

    // ── polls ────────────────────────────────────────────────────────────
    inRoom("poll:create", z.object({
      question: z.string().trim().min(1).max(200),
      options: z.array(z.string().trim().min(1).max(100)).min(2).max(8),
      multi: z.boolean().default(false),
    }), (d, c, ack) => {
      if (!can(c, "chat")) return ack(fail("forbidden"));
      if (c.room.polls.filter((p) => !p.closed).length >= 3) return ack(fail("polls-full"));
      const poll = {
        id: nanoid(8), question: d.question, multi: d.multi, createdBy: c.member.id, createdByName: c.member.name, createdAt: now(), closed: false,
        options: [...new Set(d.options)].map((text) => ({ id: nanoid(6), text, votes: [] as string[] })),
      };
      if (poll.options.length < 2) return ack(fail("invalid"));
      c.room.polls.push(poll);
      if (c.room.polls.length > 20) c.room.polls.splice(0, c.room.polls.length - 20);
      sys(c.room, "poll", { name: c.member.name, question: poll.question, id: poll.id });
      emitPolls(c.room);
      store.touch(c.room);
      ack({ ok: true, id: poll.id });
    });

    inRoom("poll:vote", z.object({ id: idZ, options: z.array(idZ).max(8) }), (d, c, ack) => {
      const poll = c.room.polls.find((p) => p.id === d.id);
      if (!poll || poll.closed) return ack(fail("not-found"));
      const chosen = new Set(poll.multi ? d.options : d.options.slice(0, 1));
      for (const o of poll.options) {
        o.votes = o.votes.filter((v) => v !== c.member.id);
        if (chosen.has(o.id)) o.votes.push(c.member.id);
      }
      emitPolls(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("poll:close", z.object({ id: idZ }), (d, c, ack) => {
      const poll = c.room.polls.find((p) => p.id === d.id);
      if (!poll) return ack(fail("not-found"));
      if (poll.createdBy !== c.member.id && !isMod(c.member)) return ack(fail("forbidden"));
      poll.closed = true;
      emitPolls(c.room);
      store.touch(c.room);
      ack(OK);
    });

    // ── moments on the timeline ──────────────────────────────────────────
    inRoom("moment:add", z.object({ note: z.string().trim().max(120).default(""), t: posZ.optional() }), (d, c, ack) => {
      const pb = c.room.playback;
      if (!pb.media || pb.media.live || pb.media.kind === "screen") return ack(fail("no-media"));
      const t = Math.round((d.t ?? position(pb)) * 10) / 10;
      const moment = { id: nanoid(8), mediaId: pb.media.id, t, note: d.note, by: c.member.id, name: c.member.name, hue: c.member.hue, at: now() };
      c.room.moments.push(moment);
      if (c.room.moments.length > 300) c.room.moments.splice(0, c.room.moments.length - 300);
      sys(c.room, "moment", { name: c.member.name, t, note: d.note });
      emitMoments(c.room);
      store.touch(c.room);
      ack({ ok: true, moment });
    });

    inRoom("moment:remove", z.object({ id: idZ }), (d, c, ack) => {
      const m = c.room.moments.find((x) => x.id === d.id);
      if (!m) return ack(fail("not-found"));
      if (m.by !== c.member.id && !isMod(c.member)) return ack(fail("forbidden"));
      c.room.moments = c.room.moments.filter((x) => x.id !== d.id);
      emitMoments(c.room);
      store.touch(c.room);
      ack(OK);
    });

    // ── subtitles for everyone ───────────────────────────────────────────
    inRoom("subtitles:set", z.object({
      mediaId: idZ,
      name: z.string().trim().min(1).max(120),
      cues: z.array(z.object({ s: z.number().min(0), e: z.number().min(0), t: z.string().max(500) })).max(6000),
    }), (d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      if (c.room.playback.media?.id !== d.mediaId) return ack(fail("no-media"));
      c.room.subtitles = { mediaId: d.mediaId, name: d.name, cues: d.cues, by: c.member.name };
      io.to(c.room.id).emit("subtitles", c.room.subtitles);
      sys(c.room, "subtitles", { name: c.member.name, file: d.name });
      store.touch(c.room);
      ack(OK);
    });

    inRoom("subtitles:clear", z.unknown(), (_d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      c.room.subtitles = null;
      io.to(c.room.id).emit("subtitles", null);
      store.touch(c.room);
      ack(OK);
    });

    // ── settings and people ──────────────────────────────────────────────
    inRoom("room:settings", z.object({
      name: z.string().trim().min(1).max(60).optional(),
      description: z.string().trim().max(280).optional(),
      visibility: z.enum(["public", "unlisted"]).optional(),
      locked: z.boolean().optional(),
      maxMembers: z.number().int().min(2).max(100).optional(),
      perms: z.object({ playback: levelZ, queue: levelZ, chat: levelZ }).partial().optional(),
      waitForAll: z.boolean().optional(),
      autoplay: z.boolean().optional(),
      voteSort: z.boolean().optional(),
      slowMode: z.number().int().min(0).max(300).optional(),
      reactions: z.boolean().optional(),
      password: z.string().max(128).nullable().optional(),
    }), (d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      const { password, perms, ...rest } = d;
      Object.assign(c.room.settings, rest);
      if (perms) {
        if (c.member.role !== "host") return ack(fail("forbidden"));
        c.room.settings.perms = { ...c.room.settings.perms, ...perms };
      }
      if (password !== undefined) c.room.passwordHash = password ? hashPassword(password) : null;
      if (d.voteSort) { sortQueue(c.room); emitQueue(c.room); }
      if (d.waitForAll === false && c.room.playback.systemPaused) resumeFromWait(c.room);
      emitSettings(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("member:role", z.object({ id: idZ, role: z.enum(["cohost", "member"]) }), (d, c, ack) => {
      if (c.member.role !== "host") return ack(fail("forbidden"));
      const target = c.room.members[d.id];
      if (!target || target.role === "host") return ack(fail("not-found"));
      target.role = d.role;
      emitMember(c.room, target);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("room:transfer", z.object({ id: idZ }), (d, c, ack) => {
      if (c.member.role !== "host") return ack(fail("forbidden"));
      const target = c.room.members[d.id];
      if (!target?.online || target.id === c.member.id) return ack(fail("not-found"));
      setHost(c.room, target.id);
      sys(c.room, "host", { name: target.name });
      emitMembers(c.room);
      store.touch(c.room);
      ack(OK);
    });

    function removeMember(c: Ctx, id: string, ban: boolean, ack: Ack) {
      const target = c.room.members[id];
      if (!target || target.id === c.member.id) return ack(fail("not-found"));
      if (!isMod(c.member) || rank(target) >= rank(c.member) || target.id === c.room.ownerId) return ack(fail("forbidden"));
      const sid = c.rt.sockets.get(id);
      const s = sid ? io.sockets.sockets.get(sid) : undefined;
      if (s) {
        s.emit("room:kicked", { ban });
        s.leave(c.room.id);
        (s.data as SocketData).roomId = (s.data as SocketData).memberId = undefined;
      }
      c.rt.sockets.delete(id);
      if (c.room.playback.media?.kind === "screen" && c.room.playback.media.src === id) stopShare(c.room);
      dropFromWaiting(c.room, id);
      delete c.room.members[id];
      if (ban && !c.room.bans.includes(id)) c.room.bans.push(id);
      sys(c.room, ban ? "ban" : "kick", { name: target.name });
      io.to(c.room.id).emit("rtc:left", id);
      emitMembers(c.room);
      store.touch(c.room);
      ack(OK);
    }
    inRoom("member:kick", z.object({ id: idZ }), (d, c, ack) => removeMember(c, d.id, false, ack));
    inRoom("member:ban", z.object({ id: idZ }), (d, c, ack) => removeMember(c, d.id, true, ack));

    inRoom("room:unbanAll", z.unknown(), (_d, c, ack) => {
      if (!isMod(c.member)) return ack(fail("forbidden"));
      c.room.bans = [];
      store.touch(c.room);
      ack(OK);
    });

    inRoom("room:close", z.unknown(), (_d, c, ack) => {
      if (c.member.role !== "host") return ack(fail("forbidden"));
      const id = c.room.id;
      io.to(id).emit("room:closed");
      for (const sid of c.rt.sockets.values()) {
        const s = io.sockets.sockets.get(sid);
        if (s) { s.leave(id); (s.data as SocketData).roomId = (s.data as SocketData).memberId = undefined; }
      }
      store.remove(id);
      ack(OK);
    });

    // ── voice, camera and screen (WebRTC signalling) ─────────────────────
    inRoom("rtc:signal", z.object({ to: idZ, data: z.unknown() }), (d, c) => {
      const target = c.rt.sockets.get(d.to);
      if (!target || JSON.stringify(d.data ?? null).length > 64_000) return;
      io.to(target).emit("rtc:signal", { from: c.member.id, data: d.data });
    });

    inRoom("rtc:state", z.object({
      mic: z.boolean(), cam: z.boolean(), screen: z.boolean(),
      userStream: z.string().max(100).nullable(), screenStream: z.string().max(100).nullable(),
    }), (d, c, ack) => {
      c.member.rtc = d;
      emitMember(c.room, c.member);
      ack(OK);
    });

    inRoom("screen:start", z.unknown(), (_d, c, ack) => {
      if (!can(c, "playback")) return ack(fail("forbidden"));
      const pb = c.room.playback;
      if (pb.media?.kind === "screen" && pb.media.src !== c.member.id && !isMod(c.member)) return ack(fail("busy"));
      if (pb.media?.kind !== "screen") c.room.beforeShare = { ...pb, playing: false, position: position(pb), updatedAt: now(), systemPaused: false, waiting: [] };
      clearWait(c.room);
      const media: Media = {
        id: nanoid(10), kind: "screen", src: c.member.id, title: c.member.name, thumb: null, duration: null, live: true,
        addedBy: c.member.id, addedByName: c.member.name, addedAt: now(),
      };
      c.room.playback = { media, playing: true, position: 0, rate: 1, updatedAt: now(), systemPaused: false, waiting: [] };
      sys(c.room, "share", { name: c.member.name });
      emitMediaChange(c.room);
      store.touch(c.room);
      ack(OK);
    });

    inRoom("screen:stop", z.unknown(), (_d, c, ack) => {
      const pb = c.room.playback;
      if (pb.media?.kind !== "screen") return ack(OK);
      if (pb.media.src !== c.member.id && !isMod(c.member)) return ack(fail("forbidden"));
      stopShare(c.room);
      store.touch(c.room);
      ack(OK);
    });
  });
}
