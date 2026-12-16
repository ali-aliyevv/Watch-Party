import { isHls } from "../lib/media";
import type { Adapter, AdapterFactory, AdapterState } from "./types";

/* Direct files, HLS streams and local files all play in one <video> element. */
export const html5: AdapterFactory = async ({ host, media, start, autoplay, volume, muted, emit, url }) => {
  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  video.volume = volume;
  video.muted = muted;
  video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000";
  host.appendChild(video);

  const src = url ?? media.src;
  let hls: { destroy(): void } | null = null;
  /** Ends the wait for the first frame early, when the stream has already failed. */
  let giveUp = () => {};
  if (media.kind === "file" && isHls(src) && !video.canPlayType("application/vnd.apple.mpegurl")) {
    const { default: Hls } = await import("hls.js");
    if (Hls.isSupported()) {
      const h = new Hls({ maxBufferLength: 30 });
      h.loadSource(src);
      h.attachMedia(video);
      h.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        emit({ type: "error", message: `HLS ${data.type}` });
        giveUp();
      });
      hls = h;
    } else {
      video.src = src;
    }
  } else {
    video.src = src;
  }

  let state: AdapterState = "idle";
  const set = (s: AdapterState) => {
    if (s === state) return;
    state = s;
    emit({ type: "state", state: s });
  };
  video.addEventListener("playing", () => set("playing"));
  video.addEventListener("pause", () => set(video.ended ? "ended" : "paused"));
  video.addEventListener("waiting", () => set("buffering"));
  video.addEventListener("seeking", () => !video.paused && set("buffering"));
  video.addEventListener("seeked", () => set(video.paused ? "paused" : "playing"));
  video.addEventListener("ended", () => {
    set("ended");
    emit({ type: "ended" });
  });
  video.addEventListener("error", () => emit({ type: "error", message: video.error?.message ?? "media error" }));
  video.addEventListener("durationchange", () => {
    if (Number.isFinite(video.duration) && video.duration > 0) emit({ type: "duration", duration: video.duration });
  });

  await new Promise<void>((resolve) => {
    if (video.readyState >= 1) return resolve();
    const done = () => resolve();
    giveUp = done;
    video.addEventListener("loadedmetadata", done, { once: true });
    video.addEventListener("error", done, { once: true });
    setTimeout(done, 12_000);
  });
  if (start > 0) video.currentTime = start;

  const play = () => {
    video.play().catch((e: DOMException) => {
      if (e.name === "NotAllowedError") emit({ type: "autoplay-blocked" });
    });
  };
  if (autoplay) play();

  return {
    caps: { seek: true, rate: true, fineRate: true, volume: true },
    seekLead: 0.05,
    play,
    pause: () => video.pause(),
    seek: (t) => {
      video.currentTime = t;
    },
    setRate: (r) => {
      video.playbackRate = r;
    },
    setVolume: (v) => {
      video.volume = v;
    },
    setMuted: (m) => {
      video.muted = m;
    },
    getTime: () => video.currentTime,
    getDuration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    getState: () => state,
    bufferedAhead: () => {
      const t = video.currentTime;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= t + 0.5 && video.buffered.end(i) >= t) return video.buffered.end(i) - t;
      }
      return 0;
    },
    videoElement: () => video,
    destroy: () => {
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
    },
  } satisfies Adapter;
};

/* A shared screen: a live stream, nothing to seek. */
export const screen: AdapterFactory = async ({ host, volume, muted, stream, localPreview }) => {
  const video = document.createElement("video");
  video.playsInline = true;
  video.autoplay = true;
  video.muted = localPreview || muted;
  video.volume = volume;
  video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000";
  host.appendChild(video);
  if (stream) video.srcObject = stream;
  void video.play().catch(() => {});
  return {
    caps: { seek: false, rate: false, fineRate: false, volume: true },
    seekLead: 0,
    play: () => void video.play().catch(() => {}),
    pause: () => {},
    seek: () => {},
    setRate: () => {},
    setVolume: (v) => {
      video.volume = v;
    },
    setMuted: (m) => {
      video.muted = localPreview || m;
    },
    getTime: () => 0,
    getDuration: () => 0,
    getState: () => (video.paused ? "paused" : "playing"),
    bufferedAhead: () => Infinity,
    videoElement: () => video,
    destroy: () => {
      video.srcObject = null;
      video.remove();
    },
  } satisfies Adapter;
};
