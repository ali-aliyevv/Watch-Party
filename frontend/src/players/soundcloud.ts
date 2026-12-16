import type { Adapter, AdapterFactory, AdapterState } from "./types";
import { loadScript, withTimeout } from "./loadScript";

interface SCWidget {
  bind(ev: string, fn: (e?: { currentPosition?: number; loadedProgress?: number }) => void): void;
  play(): void;
  pause(): void;
  seekTo(ms: number): void;
  setVolume(v: number): void;
  getDuration(cb: (ms: number) => void): void;
}
declare global {
  interface Window { SC?: { Widget: ((el: HTMLIFrameElement) => SCWidget) & { Events: Record<string, string> } } }
}

export const soundcloud: AdapterFactory = async ({ host, media, start, autoplay, volume, muted, emit }) => {
  await loadScript("https://w.soundcloud.com/player/api.js", () => !!window.SC?.Widget);
  const iframe = document.createElement("iframe");
  iframe.allow = "autoplay";
  iframe.title = media.title;
  iframe.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
  const q = new URLSearchParams({ url: media.src, auto_play: "false", visual: "true", hide_related: "true", show_comments: "false", show_reposts: "false", show_teaser: "false", buying: "false", sharing: "false", download: "false" });
  iframe.src = `https://w.soundcloud.com/player/?${q}`;
  host.appendChild(iframe);
  const widget = window.SC!.Widget(iframe);
  const E = window.SC!.Widget.Events;

  let state: AdapterState = "idle";
  let time = start;
  let at = performance.now();
  let duration = 0;
  let loaded = 0;
  let vol = volume;
  let isMuted = muted;
  const set = (s: AdapterState) => {
    state = s;
    emit({ type: "state", state: s });
  };
  await withTimeout(new Promise<void>((resolve) => widget.bind(E.READY, () => resolve())), 20_000, "SoundCloud widget");
  widget.setVolume(isMuted ? 0 : Math.round(vol * 100));
  widget.getDuration((ms) => {
    duration = ms / 1000;
    if (duration > 0) emit({ type: "duration", duration });
  });
  widget.bind(E.PLAY, () => set("playing"));
  widget.bind(E.PAUSE, () => set("paused"));
  widget.bind(E.FINISH, () => {
    set("ended");
    emit({ type: "ended" });
  });
  widget.bind(E.PLAY_PROGRESS, (e) => {
    if (typeof e?.currentPosition === "number") {
      time = e.currentPosition / 1000;
      at = performance.now();
    }
  });
  widget.bind(E.LOAD_PROGRESS, (e) => {
    loaded = e?.loadedProgress ?? loaded;
  });
  if (start > 1) widget.seekTo(start * 1000);
  if (autoplay) widget.play();

  return {
    caps: { seek: true, rate: false, fineRate: false, volume: true },
    seekLead: 0.3,
    play: () => widget.play(),
    pause: () => widget.pause(),
    seek: (t) => {
      time = t;
      at = performance.now();
      widget.seekTo(t * 1000);
    },
    setRate: () => {},
    setVolume: (v) => {
      vol = v;
      if (!isMuted) widget.setVolume(Math.round(v * 100));
    },
    setMuted: (m) => {
      isMuted = m;
      widget.setVolume(m ? 0 : Math.round(vol * 100));
    },
    getTime: () => (state === "playing" ? time + (performance.now() - at) / 1000 : time),
    getDuration: () => duration,
    getState: () => state,
    bufferedAhead: () => (duration ? loaded * duration - time : Infinity),
    destroy: () => iframe.remove(),
  } satisfies Adapter;
};
