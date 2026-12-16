import { create } from "zustand";
import { seedClock } from "../lib/clock";
import { socket } from "../lib/socket";
import type {
  ChatMessage, Cue, FloatingReaction, HistoryItem, Level, Mark, Member, Moment, Playback, Poll, QueueItem,
  RoomSnapshot, Settings, Stats, Subtitles, SyncReport,
} from "../lib/types";

export type RoomStatus = "idle" | "joined" | "kicked" | "banned" | "replaced" | "closed";

interface DanmakuItem { id: string; text: string; hue: number; lane: number }

interface RoomState {
  status: RoomStatus;
  connected: boolean;
  me: string;
  id: string;
  ownerId: string;
  hostId: string;
  createdAt: number;
  settings: Settings | null;
  members: Record<string, Member>;
  playback: Playback | null;
  queue: QueueItem[];
  history: HistoryItem[];
  chat: ChatMessage[];
  pinned: ChatMessage | null;
  polls: Poll[];
  moments: Moment[];
  marks: Mark[];
  subtitles: Subtitles | null;
  stats: Stats | null;
  typing: Record<string, { name: string; until: number }>;
  floating: FloatingReaction[];
  danmaku: DanmakuItem[];
  localSubs: { name: string; cues: Cue[] } | null;
  /** name|size → object URL of the file this person picked. */
  localFiles: Record<string, string>;
  /** Bumped when the server asks every player to jump to the room's time. */
  seekNonce: number;
  countdownTo: number;

  applySnapshot: (s: RoomSnapshot, me: string) => void;
  reset: () => void;
  setPlayback: (p: Playback) => void;
  setLocalSubs: (s: RoomState["localSubs"]) => void;
  setLocalFile: (key: string, url: string) => void;
  setStatus: (s: RoomStatus) => void;
}

const initial = {
  status: "idle" as RoomStatus,
  connected: true,
  me: "",
  id: "",
  ownerId: "",
  hostId: "",
  createdAt: 0,
  settings: null,
  members: {},
  playback: null,
  queue: [],
  history: [],
  chat: [],
  pinned: null,
  polls: [],
  moments: [],
  marks: [],
  subtitles: null,
  stats: null,
  typing: {},
  floating: [],
  danmaku: [],
  localSubs: null,
  seekNonce: 0,
  countdownTo: 0,
};

const byId = (list: Member[]) => Object.fromEntries(list.map((m) => [m.id, m]));

export const useRoom = create<RoomState>()((set) => ({
  ...initial,
  localFiles: {},
  applySnapshot: (s, me) => {
    seedClock(s.serverNow);
    set({
      status: "joined",
      me,
      id: s.id,
      ownerId: s.ownerId,
      hostId: s.hostId,
      createdAt: s.createdAt,
      settings: s.settings,
      members: byId(s.members),
      playback: s.playback,
      queue: s.queue,
      history: s.history,
      chat: s.chat,
      pinned: s.pinned,
      polls: s.polls,
      moments: s.moments,
      marks: s.marks,
      subtitles: s.subtitles,
      stats: s.stats,
      seekNonce: Date.now(),
    });
  },
  reset: () => set({ ...initial }),
  setPlayback: (playback) => set({ playback }),
  setLocalSubs: (localSubs) => set({ localSubs }),
  setLocalFile: (key, url) => set((s) => ({ localFiles: { ...s.localFiles, [key]: url } })),
  setStatus: (status) => set({ status }),
}));

/* ── derived helpers ─────────────────────────────────────────────────────── */

export function canDo(level: Level | undefined, me: Member | undefined): boolean {
  if (!me || !level) return false;
  if (me.role === "host" || level === "everyone") return true;
  return level === "cohosts" && me.role === "cohost";
}

export function useMe(): Member | undefined {
  return useRoom((s) => s.members[s.me]);
}

export function useCan(what: "playback" | "queue" | "chat"): boolean {
  return useRoom((s) => canDo(s.settings?.perms[what], s.members[s.me]));
}

export function useIsMod(): boolean {
  return useRoom((s) => (s.members[s.me]?.role ?? "member") !== "member");
}

/* ── socket → store ──────────────────────────────────────────────────────── */

let lane = 0;

export interface RoomEventHooks {
  onChat?: (m: ChatMessage) => void;
  onKicked?: (ban: boolean) => void;
  onReaction?: (r: FloatingReaction) => void;
}

export function bindRoomEvents(hooks: RoomEventHooks = {}) {
  const set = useRoom.setState;
  const get = useRoom.getState;

  const handlers: Record<string, (...args: never[]) => void> = {
    playback: (p: Playback) => {
      if (p.serverNow) seedClock(p.serverNow);
      set((s) => ({
        playback: p,
        seekNonce: p.seek ? Date.now() : s.seekNonce,
        countdownTo: p.countdown ? p.updatedAt : s.countdownTo,
      }));
    },
    queue: (queue: QueueItem[]) => set({ queue }),
    history: (history: HistoryItem[]) => set({ history }),
    members: ({ members, hostId }: { members: Member[]; hostId: string }) => set({ members: byId(members), hostId }),
    member: (m: Member) => set((s) => ({ members: m.online ? { ...s.members, [m.id]: m } : s.members, hostId: m.role === "host" ? m.id : s.hostId })),
    "member:sync": ({ id, sync }: { id: string; sync: SyncReport }) =>
      set((s) => (s.members[id] ? { members: { ...s.members, [id]: { ...s.members[id], sync } } } : {})),
    settings: (settings: Settings) => set({ settings }),
    chat: (m: ChatMessage) => {
      set((s) => {
        const typing = { ...s.typing };
        if (m.userId) delete typing[m.userId];
        const danmaku =
          m.type === "text" && m.text.length <= 140
            ? [...s.danmaku.slice(-24), { id: m.id, text: m.text, hue: m.hue ?? 30, lane: lane++ % 6 }]
            : s.danmaku;
        return { chat: [...s.chat.slice(-299), m], typing, danmaku };
      });
      hooks.onChat?.(m);
    },
    "chat:update": (m: ChatMessage) =>
      set((s) => ({ chat: s.chat.map((x) => (x.id === m.id ? m : x)), pinned: s.pinned?.id === m.id ? (m.deleted ? null : m) : s.pinned })),
    pinned: (pinned: ChatMessage | null) => set({ pinned }),
    typing: ({ id, name }: { id: string; name: string }) => set((s) => ({ typing: { ...s.typing, [id]: { name, until: Date.now() + 3500 } } })),
    polls: (polls: Poll[]) => set({ polls }),
    moments: (moments: Moment[]) => set({ moments }),
    marks: (marks: Mark[]) => set({ marks }),
    subtitles: (subtitles: Subtitles | null) => set({ subtitles }),
    reaction: (r: FloatingReaction & { t: number | null; mediaId: string | null }) => {
      set((s) => ({
        floating: [...s.floating.slice(-30), { id: r.id, by: r.by, r: r.r }],
        marks: r.t !== null && r.mediaId === s.playback?.media?.id ? [...s.marks, { t: r.t, r: r.r }] : s.marks,
      }));
      hooks.onReaction?.(r);
      setTimeout(() => set((s) => ({ floating: s.floating.filter((f) => f.id !== r.id) })), 2600);
    },
    "room:kicked": ({ ban }: { ban: boolean }) => {
      set({ status: ban ? "banned" : "kicked" });
      hooks.onKicked?.(ban);
    },
    "room:replaced": () => set({ status: "replaced" }),
    "room:closed": () => set({ status: "closed" }),
  };

  for (const [ev, fn] of Object.entries(handlers)) socket.on(ev, fn as (...args: unknown[]) => void);
  const onDisconnect = () => set({ connected: false });
  const onConnect = () => set({ connected: true });
  socket.on("disconnect", onDisconnect);
  socket.on("connect", onConnect);

  // typing indicators fade on their own (danmaku items are dropped by the overlay when their flight ends)
  const sweep = setInterval(() => {
    const s = get();
    const now = Date.now();
    const typing = Object.fromEntries(Object.entries(s.typing).filter(([, v]) => v.until > now));
    if (Object.keys(typing).length !== Object.keys(s.typing).length) set({ typing });
  }, 1000);

  return () => {
    for (const [ev, fn] of Object.entries(handlers)) socket.off(ev, fn as (...args: unknown[]) => void);
    socket.off("disconnect", onDisconnect);
    socket.off("connect", onConnect);
    clearInterval(sweep);
  };
}

export function dropDanmaku(id: string) {
  useRoom.setState((s) => ({ danmaku: s.danmaku.filter((d) => d.id !== id) }));
}
