import type { Media } from "../lib/types";

export type AdapterState = "idle" | "playing" | "paused" | "buffering" | "ended";

export type AdapterEvent =
  | { type: "state"; state: AdapterState }
  | { type: "duration"; duration: number }
  | { type: "ended" }
  | { type: "error"; message?: string }
  | { type: "autoplay-blocked" }
  /** A player in another tab reported in: worth a tick even when this tab is in the background. */
  | { type: "tick" }
  /** That player has just appeared (or come back): start its sync afresh. */
  | { type: "ready" };

export interface Caps {
  seek: boolean;
  /** Can play at another speed at all. */
  rate: boolean;
  /** Accepts any speed, so drift can be corrected by nudging the speed instead of jumping. */
  fineRate: boolean;
  volume: boolean;
}

/** One player for one kind of source, driven by the sync engine. */
export interface Adapter {
  readonly caps: Caps;
  /** Extra time to aim ahead when jumping during playback, because seeking itself takes a moment. */
  readonly seekLead: number;
  play(): void;
  pause(): void;
  seek(t: number): void;
  setRate(r: number): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  getTime(): number;
  getDuration(): number;
  getState(): AdapterState;
  /** Seconds buffered ahead of the playhead; Infinity when the player does not say. */
  bufferedAhead(): number;
  /** Swap to another film of the same kind without rebuilding the player. */
  load?(media: Media, start: number, autoplay: boolean): void;
  /** The element for picture-in-picture, when there is one. */
  videoElement?(): HTMLVideoElement | null;
  destroy(): void;
}

export interface AdapterInit {
  host: HTMLElement;
  media: Media;
  start: number;
  autoplay: boolean;
  volume: number;
  muted: boolean;
  emit: (e: AdapterEvent) => void;
  /** For local files: the object URL of the file this person picked. */
  url?: string;
  /** For screen sharing: the stream to show. */
  stream?: MediaStream | null;
  localPreview?: boolean;
}

export type AdapterFactory = (init: AdapterInit) => Promise<Adapter>;
