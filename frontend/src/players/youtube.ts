import type { Adapter, AdapterFactory, AdapterState } from "./types";
import { withTimeout } from "./loadScript";

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoLoadedFraction(): number;
  setPlaybackRate(r: number): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: unknown) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiReady: Promise<void> | null = null;
export function loadApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  apiReady ??= new Promise<void>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      apiReady = null;
      reject(new Error("YouTube API failed to load"));
    };
    document.head.appendChild(s);
  });
  return apiReady;
}

const STATES: Record<number, AdapterState> = { [-1]: "idle", 0: "ended", 1: "playing", 2: "paused", 3: "buffering", 5: "paused" };

export const youtube: AdapterFactory = async ({ host, media, start, autoplay, volume, muted, emit }) => {
  await withTimeout(loadApi(), 15_000, "YouTube");
  const el = document.createElement("div");
  host.appendChild(el);
  let state: AdapterState = "idle";
  let player!: YTPlayer;

  await withTimeout(
    new Promise<void>((resolve) => {
      player = new window.YT!.Player(el, {
        width: "100%",
        height: "100%",
        videoId: media.src,
        playerVars: {
          autoplay: autoplay ? 1 : 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          rel: 0,
          playsinline: 1,
          iv_load_policy: 3,
          modestbranding: 1,
          start: Math.floor(start),
          origin: location.origin,
        },
        events: {
          onReady: () => {
            player.setVolume(Math.round(volume * 100));
            if (muted) player.mute();
            else player.unMute();
            resolve();
          },
          onStateChange: (e: { data: number }) => {
            state = STATES[e.data] ?? state;
            emit({ type: "state", state });
            if (e.data === 0) emit({ type: "ended" });
            if (e.data === 1) {
              const d = player.getDuration();
              if (d > 0) emit({ type: "duration", duration: d });
            }
          },
          onError: (e: { data: number }) => emit({ type: "error", message: `YouTube ${e.data}` }),
          onAutoplayBlocked: () => emit({ type: "autoplay-blocked" }),
        },
      });
    }),
    20_000,
    "YouTube player",
  );

  const adapter: Adapter = {
    caps: { seek: true, rate: true, fineRate: false, volume: true },
    seekLead: 0.35,
    play: () => player.playVideo(),
    pause: () => player.pauseVideo(),
    seek: (t) => player.seekTo(t, true),
    setRate: (r) => player.setPlaybackRate(r),
    setVolume: (v) => player.setVolume(Math.round(v * 100)),
    setMuted: (m) => (m ? player.mute() : player.unMute()),
    getTime: () => player.getCurrentTime?.() ?? 0,
    getDuration: () => player.getDuration?.() ?? 0,
    getState: () => state,
    bufferedAhead: () => {
      const d = player.getDuration?.() ?? 0;
      return d > 0 ? player.getVideoLoadedFraction() * d - player.getCurrentTime() : 0;
    },
    load: (m, s, ap) => {
      state = "idle";
      if (ap) player.loadVideoById({ videoId: m.src, startSeconds: s });
      else player.cueVideoById({ videoId: m.src, startSeconds: s });
    },
    destroy: () => {
      try {
        player.destroy();
      } catch {
        /* already gone */
      }
      el.remove();
    },
  };
  return adapter;
};
