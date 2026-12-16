import { ListPlus, LoaderCircle, RotateCw, ScreenShareOff, SkipForward, TriangleExclamationPoint, Volume2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { serverNow } from "../lib/clock";
import { clamp, fmtList } from "../lib/format";
import { refMatches, useExt } from "../lib/extension";
import { isRemote, thumbOf } from "../lib/media";
import { request, socket } from "../lib/socket";
import type { Media, SyncState } from "../lib/types";
import { FACTORIES, type Adapter, type AdapterEvent } from "../players";
import { SyncEngine, type EngineStatus } from "../players/sync";
import { useProfile } from "../store/profile";
import { useCan, useRoom } from "../store/room";
import { localScreenStream, stopScreen, useRtc } from "../store/rtc";
import { toast, useUi } from "../store/ui";
import { playback, stage } from "./control";
import Controls from "./Controls";
import { Countdown, Danmaku, EmptyScreen, LocalPrompt, SubtitleLine, Waiting } from "./Overlays";
import { RemoteScreen, useRemoteSync } from "./Remote";

type Phase = "idle" | "loading" | "ready" | "error";

/** What keeps this person from a film on another site: no extension, or no tab showing that film yet. */
function remoteState(m: Media): SyncState | null {
  const x = useExt.getState();
  if (x.checked && !x.installed) return "noext";
  const st = x.linked ? x.status : null;
  if (!st || !st.hasVideo || !refMatches(m, st.ref)) return "notab";
  return null;
}

/** Light from the screen falling into the room: the film's own frame when we can draw it, its poster otherwise. */
function Spill({ thumb, video }: { thumb: string | null; video: HTMLVideoElement | null }) {
  const ambient = useProfile((s) => s.prefs.ambient);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ambient || !video) return;
    const draw = () => {
      const c = canvas.current;
      if (!c || video.readyState < 2) return;
      try {
        c.getContext("2d")?.drawImage(video, 0, 0, c.width, c.height);
      } catch {
        /* a frame we may not draw: keep the last one */
      }
    };
    draw();
    const id = setInterval(draw, 500);
    return () => clearInterval(id);
  }, [ambient, video]);
  if (!ambient) return null;
  if (video)
    return (
      <div className="spill" aria-hidden="true">
        <canvas ref={canvas} width={48} height={27} />
      </div>
    );
  if (thumb)
    return (
      <div className="spill" aria-hidden="true">
        <img key={thumb} src={thumb} alt="" />
      </div>
    );
  return null;
}

export default function Stage() {
  const t = useT();
  const pb = useRoom((s) => s.playback);
  /** Playing, or about to: a room waiting for someone's player still means to play. */
  const intendsToPlay = !!pb?.playing || !!pb?.systemPaused;
  /* a short wait (after every jump) passes quietly; a long one names who the room is waiting for */
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    setLongWait(false);
    if (!pb?.systemPaused) return;
    const id = setTimeout(() => setLongWait(true), 1200);
    return () => clearTimeout(id);
  }, [pb?.systemPaused]);
  const me = useRoom((s) => s.me);
  const seekNonce = useRoom((s) => s.seekNonce);
  const countdownTo = useRoom((s) => s.countdownTo);
  const localFiles = useRoom((s) => s.localFiles);
  const members = useRoom((s) => s.members);
  const hasNext = useRoom((s) => s.queue.length > 0);
  const canPlayback = useCan("playback");
  const prefs = useProfile((s) => s.prefs);
  const setPrefs = useProfile((s) => s.setPrefs);
  const remote = useRtc((s) => s.remote);
  const speaking = useRtc((s) => s.speaking);
  const deafened = useRtc((s) => s.deafened);
  const sharingMine = useRtc((s) => s.screen);
  useRtc((s) => s.version);

  const media = pb?.media ?? null;
  const live = !!media && (media.live || media.kind === "screen");
  const offsite = !!media && isRemote(media.kind);
  useRemoteSync(offsite ? media : null);
  const engine = useMemo(() => new SyncEngine(), []);
  if (import.meta.env.DEV) (window as unknown as { __wpEngine: SyncEngine }).__wpEngine = engine;
  const adapterRef = useRef<Adapter | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const pendingBlocked = useRef(false);
  const attachedAt = useRef(0);
  const phaseRef = useRef<Phase>("idle");
  const [phase, setPhaseState] = useState<Phase>("idle");
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const [st, setSt] = useState<EngineStatus | null>(null);
  const [startsIn, setStartsIn] = useState(0);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [fs, setFs] = useState(false);
  const [awake, setAwake] = useState(true);
  const [overControls, setOverControls] = useState(false);

  /* what this person needs before the film can start: their own copy, or the sharer's stream */
  const localUrl = media?.kind === "local" ? localFiles[media.src] : undefined;
  let stream: MediaStream | null = null;
  if (media?.kind === "screen") {
    stream = media.src === me ? localScreenStream() : (remote[media.src]?.[members[media.src]?.rtc.screenStream ?? ""] ?? null);
  }
  const streamId = stream?.id ?? "";

  /* one beat of the clock (below); also run by a player in another tab */
  const step = useRef(() => {});

  /* events from the player */
  const onEvent = useRef<(e: AdapterEvent, id: string) => void>(() => {});
  onEvent.current = (e, id) => {
    const current = useRoom.getState().playback?.media;
    if (!current || current.id !== id) return;
    if (e.type === "duration") {
      if (!current.duration && !current.live && e.duration > 0) void request("playback:duration", { mediaId: id, duration: e.duration }).catch(() => {});
    } else if (e.type === "ended") {
      void request("playback:ended", { mediaId: id }).catch(() => {});
    } else if (e.type === "error") {
      setPhase("error");
    } else if (e.type === "tick") {
      // a background tab's timers slow down; the film's own tab keeps the beat instead
      if (document.hidden) step.current();
    } else if (e.type === "ready") {
      const a = adapterRef.current;
      if (a) {
        engine.attach(a, id);
        engine.update(useRoom.getState().playback);
        engine.requestSeek();
        attachedAt.current = performance.now();
      }
    } else if (e.type === "autoplay-blocked") {
      const a = adapterRef.current;
      if (!a) pendingBlocked.current = true;
      else {
        a.setMuted(true);
        a.play();
        setSoundBlocked(true);
      }
    }
  };

  /* one player per film */
  const mediaId = media?.id ?? "";
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const host = hostRef.current;
    const m = useRoom.getState().playback?.media;
    if (!host || !m || m.id !== mediaId) return setPhase("idle");
    if (m.kind === "local" && !localUrl) return setPhase("idle");
    if (m.kind === "screen" && !stream) return setPhase("loading");

    let cancelled = false;
    let failed = false;
    let adapter: Adapter | null = null;
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;inset:0";
    host.appendChild(el);
    setPhase("loading");
    setSoundBlocked(false);
    setSt(null);
    pendingBlocked.current = false;
    const p = useProfile.getState().prefs;
    engine.update(useRoom.getState().playback);
    FACTORIES[m.kind]({
      host: el,
      media: m,
      start: engine.target(),
      autoplay: !!useRoom.getState().playback?.playing && engine.startsIn() === 0,
      volume: p.volume,
      muted: p.muted,
      emit: (e) => {
        if (e.type === "error") failed = true;
        onEvent.current(e, m.id);
      },
      url: localUrl,
      stream,
      localPreview: m.kind === "screen" && m.src === useRoom.getState().me,
    })
      .then((a) => {
        if (cancelled) return a.destroy();
        // a source that failed while loading (a 403, a dead link) stays an error instead of an empty "ready" player
        if (failed) {
          a.destroy();
          return setPhase("error");
        }
        adapter = a;
        adapterRef.current = a;
        engine.attach(a, m.id);
        engine.update(useRoom.getState().playback);
        attachedAt.current = performance.now();
        setVideoEl(a.videoElement?.() ?? null);
        if (pendingBlocked.current) {
          a.setMuted(true);
          a.play();
          setSoundBlocked(true);
        }
        setPhase("ready");
      })
      .catch((err) => {
        console.warn("player failed", err);
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
      if (adapterRef.current === adapter) adapterRef.current = null;
      engine.detach();
      adapter?.destroy();
      el.remove();
      setVideoEl(null);
    };
    // the stream is keyed by its id; the rest is read fresh inside
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, localUrl, streamId, engine, attempt]);

  useEffect(() => engine.update(pb), [pb, engine]);
  useEffect(() => {
    if (seekNonce) engine.requestSeek();
  }, [seekNonce, engine]);
  useEffect(() => {
    engine.audioDelay = prefs.audioDelay;
  }, [prefs.audioDelay, engine]);

  /* the film gets quieter while a friend speaks */
  const ducked = !deafened && prefs.duck && Object.entries(speaking).some(([id, on]) => on && id !== "me");
  const volume = prefs.volume * (ducked ? 0.3 : 1);
  const muted = prefs.muted || soundBlocked;
  useEffect(() => {
    const a = adapterRef.current;
    if (!a || phase !== "ready") return;
    a.setVolume(volume);
    a.setMuted(muted);
  }, [volume, muted, phase]);

  /* the clock: correct the player, tell the room how we are doing */
  const lastReport = useRef({ state: "", at: 0, pb: 0 });
  const startTimer = useRef(0);
  step.current = () => {
    const s = engine.tick();
    setSt(s);
    const startsIn = engine.startsIn();
    setStartsIn(startsIn);
    // a scheduled start gets its own timer: the 250 ms clock alone would start each player up to a tick late
    if (startsIn > 0 && startsIn < 1000 && !startTimer.current) {
      startTimer.current = window.setTimeout(() => {
        startTimer.current = 0;
        engine.tick();
      }, startsIn + 10);
    }
    if (!socket.connected) return;
    const room = useRoom.getState();
    const m = room.playback?.media;
    let state: SyncState = "idle";
    let drift = 0;
    const remoteGap = m && isRemote(m.kind) ? remoteState(m) : null;
    if (m?.kind === "local" && !room.localFiles[m.src]) state = "nofile";
    else if (remoteGap) state = remoteGap;
    else if (m && phaseRef.current === "error") state = "error";
    else if (m && s) {
      state = s.state;
      drift = s.drift;
      // a player that just appeared gets a moment to settle before it may hold up the room
      if (state !== "ok" && performance.now() - attachedAt.current < 5000) state = "idle";
    }
    const now = Date.now();
    const answers = room.playback?.updatedAt ?? 0;
    if (state !== lastReport.current.state || answers !== lastReport.current.pb || now - lastReport.current.at > 3000) {
      lastReport.current = { state, at: now, pb: answers };
      void request("member:status", { state, drift: Math.round(drift * 100) / 100, pb: answers }).catch(() => {});
    }
  };
  useEffect(() => {
    const id = setInterval(() => step.current(), 250);
    return () => {
      clearInterval(id);
      clearTimeout(startTimer.current);
      startTimer.current = 0;
    };
  }, [engine]);

  /* commands */
  const canSeek = canPlayback && !live && (adapterRef.current?.caps.seek ?? true);
  // until the film's own tab answers, the room's clock is the best answer to "where are we"
  const away = offsite && !!media && remoteState(media) !== null;
  const time = live ? 0 : away ? engine.target(serverNow()) : (st?.time ?? engine.target(serverNow()));
  const duration = st?.duration || media?.duration || 0;

  const togglePlay = useCallback(() => {
    const cur = useRoom.getState().playback;
    if (!cur?.media) return;
    if (!canPlayback) return toast(t.onlyHost);
    if (cur.playing || cur.systemPaused) void playback.pause(adapterRef.current?.getTime() || engine.target());
    else void playback.play();
  }, [canPlayback, engine, t]);

  const seekTo = useCallback(
    (to: number) => {
      if (!canSeek) return;
      void playback.seek(clamp(to, 0, duration > 0 ? duration - 0.5 : Infinity));
    },
    [canSeek, duration],
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {});
    const el = document.getElementById("auditorium");
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {});
    else (videoEl as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
  }, [videoEl]);

  useEffect(() => {
    stage.togglePlay = togglePlay;
    stage.seekBy = (s) => seekTo(engine.target() + s);
    stage.time = () => adapterRef.current?.getTime() || engine.target();
    stage.toggleFullscreen = toggleFullscreen;
  });

  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  /* controls rest while the film plays and the pointer is still */
  const sleep = useRef(0);
  const poke = useCallback(() => {
    setAwake(true);
    clearTimeout(sleep.current);
    sleep.current = window.setTimeout(() => setAwake(false), 2600);
  }, []);
  useEffect(() => () => clearTimeout(sleep.current), []);
  const showControls = !!media && (awake || overControls || !intendsToPlay || phase !== "ready");

  /* in fullscreen the seats float along the top edge: anywhere in the hall wakes the controls, and the seats follow them */
  useEffect(() => {
    const hall = document.getElementById("auditorium");
    if (!hall || !fs) return;
    hall.addEventListener("pointermove", poke);
    hall.addEventListener("pointerdown", poke);
    return () => {
      hall.removeEventListener("pointermove", poke);
      hall.removeEventListener("pointerdown", poke);
    };
  }, [fs, poke]);
  useEffect(() => {
    const hall = document.getElementById("auditorium");
    if (!hall) return;
    hall.dataset.chrome = showControls || !media ? "on" : "off";
    return () => void delete hall.dataset.chrome;
  }, [showControls, media]);

  /* one click plays or pauses, two clicks go fullscreen; a tap on a phone shows the controls first */
  const clickTimer = useRef(0);
  const onShieldClick = () => {
    const coarse = matchMedia("(pointer: coarse)").matches;
    if (coarse && !showControls) return poke();
    poke();
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = 0;
      return toggleFullscreen();
    }
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = 0;
      if (canPlayback) togglePlay();
    }, 240);
  };

  /* media keys and the lock screen */
  const thumb = media ? thumbOf(media) : null;
  useEffect(() => {
    if (!("mediaSession" in navigator) || !media) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({ title: media.title, artist: "WatchParty", artwork: thumb ? [{ src: thumb, sizes: "480x360", type: "image/jpeg" }] : [] });
    } catch {
      /* metadata is optional */
    }
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* unsupported action */
      }
    };
    set("play", () => void playback.play());
    set("pause", () => void playback.pause(stage.time()));
    set("seekbackward", () => stage.seekBy(-10));
    set("seekforward", () => stage.seekBy(10));
    set("nexttrack", () => void playback.next());
    return () => {
      for (const a of ["play", "pause", "seekbackward", "seekforward", "nexttrack"] as MediaSessionAction[]) set(a, null);
    };
  }, [media, thumb]);
  useEffect(() => {
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = media ? (intendsToPlay ? "playing" : "paused") : "none";
  }, [media, intendsToPlay]);

  const pipOk = !!videoEl && typeof document !== "undefined" && document.pictureInPictureEnabled;
  const onPip = () => {
    if (!videoEl) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    else void videoEl.requestPictureInPicture().catch(() => {});
  };

  const waitingNames = pb?.systemPaused
    ? fmtList(
        (pb.waiting ?? []).map((id) => members[id]?.name).filter((n): n is string => !!n).slice(0, 3),
        useProfile.getState().lang,
      )
    : "";
  const sharer = media?.kind === "screen" ? members[media.src] : undefined;
  const mine = media?.kind === "screen" && media.src === me;
  const audioOnly = !!media && (media.kind === "soundcloud" || ((media.kind === "file" || media.kind === "local") && /\.(mp3|m4a|aac|wav|flac|opus|ogg)(\?|#|$|\|)/i.test(media.src)));

  return (
    <>
      <Spill thumb={thumb} video={videoEl} />
      <div className="stage-wrap">
        <div
          className="screen"
          onPointerMove={poke}
          onPointerDown={poke}
          style={{ cursor: showControls || !media ? undefined : "none" }}
        >
          <div ref={hostRef} className="absolute inset-0" />

          {media && phase === "ready" && audioOnly && media.kind !== "soundcloud" && (
            <div className="pointer-events-none absolute inset-0 z-[1] grid place-items-center p-8 text-center">
              <div>
                <p className="text-sm text-fg-3">{t.audioOnly}</p>
                <p className="display mt-2 text-[clamp(20px,3.6cqw,36px)] leading-tight">{media.title}</p>
              </div>
            </div>
          )}

          {media && !offsite && (
            <div
              className="shield"
              style={{ pointerEvents: st?.stalled && !live ? "none" : undefined }}
              onClick={onShieldClick}
              aria-hidden="true"
            />
          )}

          {!offsite && <SubtitleLine time={time} lifted={showControls} />}
          <Danmaku />

          {!media && <EmptyScreen />}
          {media && offsite && <RemoteScreen media={media} time={time} />}
          {media?.kind === "local" && !localUrl && <LocalPrompt media={media} />}
          {media && phase === "loading" && !offsite && !(media.kind === "screen" && !stream && mine) && (
            <div className="pointer-events-none absolute inset-0 z-[4] grid place-items-center">
              <div className="flex items-center gap-2 text-sm text-fg-2">
                <LoaderCircle size={18} strokeWidth={1.5} className="spin" />
                {media.kind === "screen" ? t.waitingStream : t.loading}
              </div>
            </div>
          )}
          {media && phase === "error" && (
            <div className="absolute inset-0 z-[4] grid place-items-center bg-night/85 p-6 text-center">
              <div>
                <TriangleExclamationPoint size={24} strokeWidth={1.5} className="mx-auto text-fg-2" />
                <p className="mt-3">{t.playerError}</p>
                <p className="mt-1 max-w-[420px] break-words text-sm text-fg-3">{media.title}</p>
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" className="btn btn-sm btn-raised" onClick={() => setAttempt((n) => n + 1)}>
                    <RotateCw size={16} strokeWidth={1.5} />
                    {t.retry}
                  </button>
                  {canPlayback && hasNext && (
                    <button type="button" className="btn btn-sm btn-raised" onClick={() => void playback.next()}>
                      <SkipForward size={16} strokeWidth={1.5} />
                      {t.next}
                    </button>
                  )}
                  {canPlayback && !hasNext && (
                    <button
                      type="button"
                      className="btn btn-sm btn-raised"
                      onClick={() => {
                        useUi.getState().setTab("queue");
                        requestAnimationFrame(() => document.getElementById("queue-input")?.focus());
                      }}
                    >
                      <ListPlus size={16} strokeWidth={1.5} />
                      {t.otherVideo}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {media && phase !== "error" && startsIn > 0 && (countdownTo === pb?.updatedAt || startsIn > 1500) && <Countdown ms={startsIn} />}
          {pb?.systemPaused && longWait && waitingNames && <Waiting names={waitingNames} />}

          <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] flex flex-wrap items-start gap-2 p-3">
            {sharer && (
              <span className="screen-note pointer-events-auto flex items-center gap-2 text-sm">
                {mine ? t.yourScreen : t.sharing(sharer.name)}
                {(mine || sharingMine) && (
                  <button type="button" className="btn btn-sm btn-raised" onClick={() => void stopScreen()}>
                    <ScreenShareOff size={16} strokeWidth={1.5} />
                    {t.stopSharing}
                  </button>
                )}
              </span>
            )}
            {soundBlocked && (
              <button
                type="button"
                className="screen-note pointer-events-auto flex items-center gap-2 text-sm"
                onClick={() => {
                  setSoundBlocked(false);
                  setPrefs({ muted: false });
                  const a = adapterRef.current;
                  a?.setMuted(false);
                  a?.play();
                }}
              >
                <Volume2 size={16} strokeWidth={1.5} />
                <span className="text-fg-2">{t.soundIsOff}</span>
                <span className="font-medium">{t.turnSoundOn}</span>
              </button>
            )}
            {st?.stalled && !live && phase === "ready" && <span className="screen-note text-sm">{t.needsClick}</span>}
          </div>

          {media && (
            <Controls
              media={media}
              time={time}
              duration={duration}
              playing={intendsToPlay}
              live={live}
              canPlayback={canPlayback}
              canSeek={canSeek}
              canRate={canPlayback && !live && (adapterRef.current?.caps.rate ?? false)}
              remote={offsite}
              hasNext={hasNext}
              hidden={!showControls}
              fullscreen={fs}
              pip={pipOk}
              onTogglePlay={togglePlay}
              onSeek={seekTo}
              onFullscreen={toggleFullscreen}
              onPip={onPip}
              onHover={setOverControls}
            />
          )}
        </div>
      </div>
    </>
  );
}
