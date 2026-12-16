import { act } from "../lib/actions";

/** Room-wide playback: every change goes to the server, which tells everyone at once. */
export const playback = {
  play: () => act("playback:play"),
  pause: (position?: number) => act("playback:pause", position === undefined ? {} : { position: Math.max(0, position) }),
  seek: (position: number) => act("playback:seek", { position: Math.max(0, position) }),
  rate: (rate: number) => act("playback:rate", { rate }),
  countdown: (seconds: number) => act("playback:countdown", { seconds }),
  resync: () => act("playback:resync"),
  next: () => act("queue:next"),
};

/** Filled in by the mounted Stage, so the keyboard and the media keys reach the player. */
export const stage = {
  time: (): number => 0,
  togglePlay: (): void => {},
  seekBy: (_s: number): void => {},
  toggleFullscreen: (): void => {},
};
