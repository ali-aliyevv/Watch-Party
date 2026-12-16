import type { Adapter, AdapterFactory, AdapterState } from "./types";
import { loadScript, withTimeout } from "./loadScript";

interface TwitchPlayer {
  play(): void;
  pause(): void;
  seek(t: number): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  isPaused(): boolean;
  getEnded(): boolean;
  addEventListener(ev: string, fn: () => void): void;
}
interface TwitchNs {
  Player: (new (el: HTMLElement, opts: unknown) => TwitchPlayer) & Record<string, string>;
}
declare global {
  interface Window { Twitch?: TwitchNs }
}

/* Twitch VODs can be seeked; live channels only play and pause. */
export const twitch: AdapterFactory = async ({ host, media, start, autoplay, volume, muted, emit }) => {
  await loadScript("https://player.twitch.tv/js/embed/v1.js", () => !!window.Twitch?.Player);
  const el = document.createElement("div");
  el.id = `twitch-${Math.random().toString(36).slice(2)}`;
  el.style.cssText = "position:absolute;inset:0";
  host.appendChild(el);
  const isVod = media.src.startsWith("v");
  const T = window.Twitch!.Player;
  const player = new T(el, {
    width: "100%",
    height: "100%",
    parent: [location.hostname],
    autoplay,
    muted,
    time: isVod && start > 1 ? `${Math.floor(start / 3600)}h${Math.floor((start % 3600) / 60)}m${Math.floor(start % 60)}s` : undefined,
    ...(isVod ? { video: media.src.slice(1) } : { channel: media.src.slice(1) }),
  });

  let state: AdapterState = "idle";
  const set = (s: AdapterState) => {
    state = s;
    emit({ type: "state", state: s });
  };
  await withTimeout(new Promise<void>((resolve) => player.addEventListener(T.READY, () => resolve())), 20_000, "Twitch player");
  player.setVolume(volume);
  player.addEventListener(T.PLAY, () => set("buffering"));
  player.addEventListener(T.PLAYING, () => {
    set("playing");
    const d = player.getDuration();
    if (isVod && d > 0) emit({ type: "duration", duration: d });
  });
  player.addEventListener(T.PAUSE, () => set("paused"));
  player.addEventListener(T.ENDED, () => {
    set("ended");
    emit({ type: "ended" });
  });

  return {
    caps: { seek: isVod, rate: false, fineRate: false, volume: true },
    seekLead: 0.5,
    play: () => player.play(),
    pause: () => player.pause(),
    seek: (t) => isVod && player.seek(t),
    setRate: () => {},
    setVolume: (v) => player.setVolume(v),
    setMuted: (m) => player.setMuted(m),
    getTime: () => player.getCurrentTime() ?? 0,
    getDuration: () => (isVod ? player.getDuration() : 0),
    getState: () => state,
    bufferedAhead: () => Infinity,
    destroy: () => el.remove(),
  } satisfies Adapter;
};
