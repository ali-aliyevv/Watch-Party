import type { Adapter, AdapterFactory, AdapterState } from "./types";
import { loadScript, withTimeout } from "./loadScript";

interface VimeoPlayer {
  ready(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  setCurrentTime(t: number): Promise<number>;
  setPlaybackRate(r: number): Promise<number>;
  setVolume(v: number): Promise<number>;
  setMuted(m: boolean): Promise<boolean>;
  getDuration(): Promise<number>;
  on(ev: string, fn: (d: { seconds?: number; duration?: number; percent?: number }) => void): void;
  destroy(): Promise<void>;
}
declare global {
  interface Window { Vimeo?: { Player: new (el: HTMLElement, opts: unknown) => VimeoPlayer } }
}

/* The Vimeo API answers with promises, so time is kept from its events and extrapolated between them. */
export const vimeo: AdapterFactory = async ({ host, media, start, autoplay, volume, muted, emit }) => {
  await loadScript("https://player.vimeo.com/api/player.js", () => !!window.Vimeo?.Player);
  const el = document.createElement("div");
  el.style.cssText = "position:absolute;inset:0";
  host.appendChild(el);
  const [id, hash] = media.src.split(":");
  const player = new window.Vimeo!.Player(el, {
    url: `https://vimeo.com/${id}${hash ? `/${hash}` : ""}`,
    autopause: false,
    autoplay,
    controls: false,
    dnt: true,
    responsive: false,
    width: 640,
    title: false,
    byline: false,
    portrait: false,
    muted,
  });
  await withTimeout(player.ready(), 20_000, "Vimeo player");
  const iframe = el.querySelector("iframe");
  if (iframe) iframe.style.cssText = "position:absolute;inset:0;width:100%;height:100%";

  let state: AdapterState = "idle";
  let time = start;
  let at = performance.now();
  let rate = 1;
  let duration = 0;
  let loadedPercent = 0;
  const setState = (s: AdapterState) => {
    state = s;
    emit({ type: "state", state: s });
  };
  const mark = (seconds?: number) => {
    if (typeof seconds === "number") {
      time = seconds;
      at = performance.now();
    }
  };
  player.on("play", (d) => { mark(d.seconds); setState("playing"); });
  player.on("playing", (d) => { mark(d.seconds); setState("playing"); });
  player.on("pause", (d) => { mark(d.seconds); setState("paused"); });
  player.on("bufferstart", () => setState("buffering"));
  player.on("bufferend", () => setState(state === "buffering" ? "playing" : state));
  player.on("timeupdate", (d) => mark(d.seconds));
  player.on("seeked", (d) => mark(d.seconds));
  player.on("progress", (d) => { loadedPercent = d.percent ?? loadedPercent; });
  player.on("ended", () => { setState("ended"); emit({ type: "ended" }); });
  player.on("error", () => emit({ type: "error", message: "Vimeo" }));
  player.on("loaded", () => {
    void player.getDuration().then((d) => {
      duration = d;
      if (d > 0) emit({ type: "duration", duration: d });
    });
  });
  void player.setVolume(volume).catch(() => {});
  if (start > 1) void player.setCurrentTime(start).catch(() => {});

  const adapter: Adapter = {
    caps: { seek: true, rate: true, fineRate: false, volume: true },
    seekLead: 0.3,
    play: () => void player.play().catch((e: { name?: string }) => { if (e?.name === "NotAllowedError") emit({ type: "autoplay-blocked" }); }),
    pause: () => void player.pause().catch(() => {}),
    seek: (t) => {
      mark(t);
      void player.setCurrentTime(t).catch(() => {});
    },
    setRate: (r) => {
      rate = r;
      void player.setPlaybackRate(r).catch(() => {});
    },
    setVolume: (v) => void player.setVolume(v).catch(() => {}),
    setMuted: (m) => void player.setMuted(m).catch(() => {}),
    getTime: () => (state === "playing" ? time + ((performance.now() - at) / 1000) * rate : time),
    getDuration: () => duration,
    getState: () => state,
    bufferedAhead: () => (duration ? loadedPercent * duration - adapter.getTime() : Infinity),
    destroy: () => {
      void player.destroy().catch(() => {});
      el.remove();
    },
  };
  return adapter;
};
