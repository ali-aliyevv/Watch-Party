import { create } from "zustand";
import { isRemote, remoteUrl } from "./media";
import type { Media } from "./types";

/*
 * The WatchParty browser extension. Netflix and other sites cannot be embedded, so each person plays
 * the film on its own site; the extension links that tab with this room tab. Messages travel through
 * a content script (extension/bridge.js) over window.postMessage.
 */

/** What the film's tab reports, about twice a second. */
export interface PlayerStatus {
  /** Date.now() when it was measured (same machine, same clock). */
  at: number;
  time: number;
  duration: number;
  paused: boolean;
  buffering: boolean;
  ended: boolean;
  rate: number;
  /** Seconds loaded ahead of the playhead. */
  ahead: number;
  hasVideo: boolean;
  canSeek: boolean;
  /** The browser wants a click in that tab before it plays. */
  blocked: boolean;
  site: "netflix" | "web";
  /** Netflix: the video id playing · other sites: the page address. */
  ref: string;
  title: string;
}

export type UserAction = "play" | "pause" | "seek";

interface ExtState {
  /** The extension answered on this page. */
  installed: boolean;
  /** Whether we have waited long enough to say it is missing. */
  checked: boolean;
  version: string | null;
  /** A tab with the film is connected to this room tab. */
  linked: boolean;
  /** That tab is on another site and needs one click on the extension's icon. */
  needAccess: boolean;
  status: PlayerStatus | null;
  /** When this page last asked the extension to open the film. */
  openedAt: number;
}

export const useExt = create<ExtState>(() => ({
  installed: false,
  checked: false,
  version: null,
  linked: false,
  needAccess: false,
  status: null,
  openedAt: 0,
}));

type ExtMessage = { type: string; [k: string]: unknown };
const listeners = new Set<(m: ExtMessage) => void>();

export function onExt(fn: (m: ExtMessage) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function send(msg: Record<string, unknown>) {
  window.postMessage({ wp: "page", ...msg }, location.origin);
}

let roomInfo: Record<string, unknown> | null = null;
let leaveTimer = 0;

/** The person left the room: its film tab is no longer tied to anything. */
export function extLeave() {
  clearTimeout(leaveTimer);
  // a quick remount (StrictMode, another room) sends the room straight back and cancels this
  leaveTimer = window.setTimeout(() => {
    roomInfo = null;
    send({ type: "leave" });
    useExt.setState({ linked: false, status: null, openedAt: 0 });
  }, 400);
}

/** Tells the extension what the room shows, so a Netflix tab opened by hand joins this room. */
export function extRoom(name: string, media: Media | null) {
  clearTimeout(leaveTimer);
  roomInfo = {
    name,
    media: media && isRemote(media.kind) ? { kind: media.kind, ref: media.src, url: remoteUrl(media), title: media.title } : null,
  };
  send({ type: "room", ...roomInfo });
}

export const ext = {
  open(media: Media) {
    useExt.setState({ openedAt: Date.now() });
    send({ type: "open", url: remoteUrl(media) });
  },
  focus: () => send({ type: "focus" }),
  unlink: () => send({ type: "unlink" }),
  command: (cmd: "play" | "pause" | "seek" | "rate", value?: number) => send({ type: "cmd", cmd, value }),
  hud: (text: string, tone: "ok" | "wait" | "warn" | "off" | "idle") => send({ type: "hud", text, tone }),
  chat: (name: string, hue: number, text: string) => send({ type: "chat", name, hue, text }),
  react: (name: string, hue: number, r: string) => send({ type: "react", name, hue, r }),
};

/* After the person pauses or jumps in the film's tab, the room needs a moment to answer: until then the
   sync engine must not undo what they did. */
let heldUntil = 0;
export const holdCommands = (ms: number) => void (heldUntil = Date.now() + ms);
export const commandsHeld = () => Date.now() < heldUntil;

const normWeb = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname.replace(/\/$/, "")}${u.search}`;
  } catch {
    return url;
  }
};

/** Whether the film's tab shows this room's film. */
export function refMatches(media: Pick<Media, "kind" | "src">, ref: string) {
  if (!ref) return false;
  return media.kind === "netflix" ? ref === media.src : normWeb(ref) === normWeb(media.src);
}

export const sameSite = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  const m = e.data as ExtMessage | null;
  if (!m || typeof m !== "object" || (m as { wp?: string }).wp !== "ext" || typeof m.type !== "string") return;
  switch (m.type) {
    case "ready":
      send({ type: "hello" });
      break;
    case "hello":
      useExt.setState({ installed: true, checked: true, version: String(m.version ?? "") });
      if (roomInfo) send({ type: "room", ...roomInfo });
      break;
    case "link":
      useExt.setState(m.linked ? { linked: true } : { linked: false, status: null });
      break;
    case "status":
      useExt.setState({ linked: true, needAccess: false, status: m.status as PlayerStatus });
      break;
    case "access":
      useExt.setState({ needAccess: !!m.need });
      break;
  }
  for (const fn of listeners) fn(m);
});

send({ type: "hello" });
setTimeout(() => useExt.setState({ checked: true }), 1200);
