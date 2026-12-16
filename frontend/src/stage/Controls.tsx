import {
  Captions, CaptionsOff, Check, Maximize, Minimize, Minus, Pause, PictureInPicture2, Play, Plus, RectangleHorizontal,
  RefreshCw, Settings, SkipForward, Timer, Trash, Upload, Volume1, Volume2, VolumeX,
} from "lucide-react";
import { useRef } from "react";
import Menu from "../components/Menu";
import { useT } from "../i18n";
import { act } from "../lib/actions";
import { fmtTime } from "../lib/format";
import { readSubtitleFile } from "../lib/subtitles";
import type { Media } from "../lib/types";
import { useProfile } from "../store/profile";
import { useRoom } from "../store/room";
import { toast } from "../store/ui";
import { playback } from "./control";
import Timeline from "./Timeline";

interface Props {
  media: Media;
  time: number;
  duration: number;
  playing: boolean;
  live: boolean;
  canPlayback: boolean;
  canSeek: boolean;
  canRate: boolean;
  /** The film plays in another tab (Netflix, another site): its sound and subtitles live there. */
  remote?: boolean;
  hasNext: boolean;
  hidden: boolean;
  fullscreen: boolean;
  pip: boolean;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onFullscreen: () => void;
  onPip: () => void;
  onHover: (inside: boolean) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export default function Controls(p: Props) {
  const t = useT();
  const prefs = useProfile((s) => s.prefs);
  const setPrefs = useProfile((s) => s.setPrefs);
  const marks = useRoom((s) => s.marks);
  const moments = useRoom((s) => s.moments);
  const rate = useRoom((s) => s.playback?.rate ?? 1);
  const roomSubs = useRoom((s) => s.subtitles);
  const localSubs = useRoom((s) => s.localSubs);
  const setLocalSubs = useRoom((s) => s.setLocalSubs);
  const roomFile = useRef<HTMLInputElement>(null);
  const ownFile = useRef<HTMLInputElement>(null);

  const subsName = localSubs?.name ?? (roomSubs?.mediaId === p.media.id ? roomSubs.name : null);
  const VolIcon = prefs.muted || prefs.volume === 0 ? VolumeX : prefs.volume < 0.5 ? Volume1 : Volume2;
  const btn = "btn btn-ghost btn-icon btn-sm stage-btn";
  const ic = { size: 18, strokeWidth: 1.5 } as const;

  async function loadSubs(file: File, forRoom: boolean) {
    const cues = await readSubtitleFile(file).catch(() => []);
    if (!cues.length) return toast(t.subsFailed, "error");
    if (forRoom) {
      const ok = await act("subtitles:set", { mediaId: p.media.id, name: file.name.slice(0, 120), cues });
      if (ok) setLocalSubs(null);
    } else {
      setLocalSubs({ name: file.name, cues });
      toast(t.subsLoaded(file.name));
    }
    setPrefs({ subs: true });
  }

  return (
    <div
      className="controls scrim-bottom absolute inset-x-0 bottom-0 z-[6] px-3 pt-10 pb-2 sm:px-4"
      data-hidden={p.hidden}
      onPointerEnter={() => p.onHover(true)}
      onPointerLeave={() => p.onHover(false)}
    >
      {!p.live && (
        <Timeline time={p.time} duration={p.duration} canSeek={p.canSeek} onSeek={p.onSeek} marks={marks} moments={moments} />
      )}
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={btn}
          onClick={p.onTogglePlay}
          disabled={!p.canPlayback}
          aria-label={p.playing ? t.pause : t.play}
          title={p.canPlayback ? `${p.playing ? t.pause : t.play} (k)` : t.hostControls}
        >
          {p.playing ? <Pause {...ic} /> : <Play {...ic} />}
        </button>
        {p.canPlayback && p.hasNext && (
          <button type="button" className={btn} onClick={() => void playback.next()} aria-label={t.next} title={`${t.next} (n)`}>
            <SkipForward {...ic} />
          </button>
        )}
        {!p.remote && <div className="group/vol flex items-center">
          <button
            type="button"
            className={btn}
            onClick={() => setPrefs({ muted: !prefs.muted })}
            aria-label={prefs.muted ? t.unmute : t.mute}
            title={`${prefs.muted ? t.unmute : t.mute} (m)`}
          >
            <VolIcon {...ic} />
          </button>
          <input
            type="range"
            className="range hidden w-20 sm:block"
            min={0}
            max={1}
            step={0.02}
            value={prefs.muted ? 0 : prefs.volume}
            aria-label={t.volume}
            onChange={(e) => setPrefs({ volume: Number(e.target.value), muted: Number(e.target.value) === 0 })}
          />
        </div>}
        {p.live ? (
          <span className="badge badge-live ml-2">{t.live}</span>
        ) : (
          <span className="tnum ml-2 text-sm whitespace-nowrap text-fg-2">
            <span className="text-fg">{fmtTime(p.time)}</span>
            {/* a film on another site has no known length until someone's tab reports it */}
            {p.duration > 0 && <> / {fmtTime(p.duration)}</>}
          </span>
        )}
        {rate !== 1 && !p.live && <span className="tnum ml-2 text-sm text-fg-2">{rate}×</span>}

        <div className="ml-auto flex items-center gap-1">
          {!p.live && !p.remote && (
            <Menu
              label={t.subtitles}
              placement="top"
              trigger={(tp) => (
                <button type="button" {...tp} className={btn} aria-label={t.subtitles} title={`${t.subtitles} (s)`}>
                  {prefs.subs && subsName ? <Captions {...ic} /> : <CaptionsOff {...ic} />}
                </button>
              )}
            >
              {(close) => (
                <>
                  <div className="menu-label">{subsName ? t.subsLoaded(subsName) : t.subtitles}</div>
                  {subsName && (
                    <button type="button" role="menuitemcheckbox" aria-checked={prefs.subs} className="menu-item" onClick={() => setPrefs({ subs: !prefs.subs })}>
                      <Captions size={16} strokeWidth={1.5} />
                      <span className="flex-1">{t.subtitles}</span>
                      <span className="text-fg-3">{prefs.subs ? t.on : t.off}</span>
                    </button>
                  )}
                  {p.canPlayback && (
                    <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); roomFile.current?.click(); }}>
                      <Upload size={16} strokeWidth={1.5} />
                      {t.subsRoom}
                    </button>
                  )}
                  <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); ownFile.current?.click(); }}>
                    <Upload size={16} strokeWidth={1.5} />
                    {t.subsLocal}
                  </button>
                  <div className="menu-sep" />
                  <div className="menu-label">{t.subsSize}</div>
                  <div className="grid grid-cols-3 gap-1 px-1">
                    {(["s", "m", "l"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        role="menuitemradio"
                        aria-checked={prefs.subsSize === s}
                        className="menu-item justify-center"
                        onClick={() => setPrefs({ subsSize: s })}
                      >
                        {s === "s" ? t.small : s === "m" ? t.medium : t.large}
                      </button>
                    ))}
                  </div>
                  <Stepper
                    label={t.subsDelay}
                    value={prefs.subsDelay}
                    step={0.5}
                    onChange={(v) => setPrefs({ subsDelay: v })}
                    unit={t.seconds}
                  />
                  {subsName && (localSubs || p.canPlayback) && (
                    <>
                      <div className="menu-sep" />
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => {
                          close();
                          if (localSubs) setLocalSubs(null);
                          else void act("subtitles:clear");
                        }}
                      >
                        <Trash size={16} strokeWidth={1.5} />
                        {t.subsClear}
                      </button>
                    </>
                  )}
                </>
              )}
            </Menu>
          )}

          <Menu
            label={t.roomSettings}
            placement="top"
            trigger={(tp) => (
              <button type="button" {...tp} className={btn} aria-label={t.more} title={t.more}>
                <Settings {...ic} />
              </button>
            )}
          >
            {(close) => (
              <>
                {p.canRate && (
                  <>
                    <div className="menu-label">{t.speed}</div>
                    <div className="grid grid-cols-3 gap-1 px-1">
                      {SPEEDS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          role="menuitemradio"
                          aria-checked={rate === s}
                          className="menu-item tnum justify-center"
                          onClick={() => void playback.rate(s)}
                        >
                          {s}×
                        </button>
                      ))}
                    </div>
                    <div className="menu-sep" />
                  </>
                )}
                {p.canPlayback && (
                  <>
                    <div className="menu-label">{t.countdown}</div>
                    <div className="grid grid-cols-3 gap-1 px-1">
                      {[3, 5, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="menuitem"
                          className="menu-item tnum justify-center"
                          onClick={() => {
                            close();
                            void playback.countdown(n);
                          }}
                        >
                          <Timer size={14} strokeWidth={1.5} />
                          {n}
                        </button>
                      ))}
                    </div>
                    {!p.live && (
                      <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); void playback.resync(); }}>
                        <RefreshCw size={16} strokeWidth={1.5} />
                        {t.resync}
                      </button>
                    )}
                    <div className="menu-sep" />
                  </>
                )}
                {!p.live && !p.remote && (
                  <Stepper
                    label={t.audioDelay}
                    hint={t.audioDelayHint}
                    value={prefs.audioDelay}
                    step={0.1}
                    onChange={(v) => setPrefs({ audioDelay: v })}
                    unit={t.seconds}
                  />
                )}
                <Toggle label={t.ambient} on={prefs.ambient} onChange={(v) => setPrefs({ ambient: v })} />
                <Toggle label={t.danmaku} on={prefs.danmaku} onChange={(v) => setPrefs({ danmaku: v })} />
              </>
            )}
          </Menu>

          {p.pip && !p.remote && (
            <button type="button" className={btn} onClick={p.onPip} aria-label={t.pip} title={t.pip}>
              <PictureInPicture2 {...ic} />
            </button>
          )}
          {!p.fullscreen && (
            <button
              type="button"
              className={`${btn} hidden lg:inline-flex`}
              onClick={() => setPrefs({ theater: !prefs.theater })}
              aria-pressed={prefs.theater}
              aria-label={prefs.theater ? t.exitTheater : t.theater}
              title={`${prefs.theater ? t.exitTheater : t.theater} (t)`}
            >
              <RectangleHorizontal {...ic} />
            </button>
          )}
          <button
            type="button"
            className={btn}
            onClick={p.onFullscreen}
            aria-label={p.fullscreen ? t.exitFullscreen : t.fullscreen}
            title={`${p.fullscreen ? t.exitFullscreen : t.fullscreen} (f)`}
          >
            {p.fullscreen ? <Minimize {...ic} /> : <Maximize {...ic} />}
          </button>
        </div>
      </div>
      <input ref={roomFile} type="file" accept=".srt,.vtt,text/vtt" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadSubs(f, true); }} />
      <input ref={ownFile} type="file" accept=".srt,.vtt,text/vtt" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadSubs(f, false); }} />
    </div>
  );
}

function Stepper({ label, hint, value, step, unit, onChange }: { label: string; hint?: string; value: number; step: number; unit: (n: number) => string; onChange: (v: number) => void }) {
  const round = (v: number) => Math.round(v * 10) / 10;
  return (
    <div className="px-2.5 py-1.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-base">{label}</span>
        <button type="button" role="menuitem" className="btn btn-ghost btn-icon btn-sm" aria-label={`${label} −`} onClick={() => onChange(round(value - step))}>
          <Minus size={14} strokeWidth={1.5} />
        </button>
        <span className="tnum w-14 text-center text-sm">{unit(round(value))}</span>
        <button type="button" role="menuitem" className="btn btn-ghost btn-icon btn-sm" aria-label={`${label} +`} onClick={() => onChange(round(value + step))}>
          <Plus size={14} strokeWidth={1.5} />
        </button>
      </div>
      {hint && <p className="hint mt-1 max-w-64">{hint}</p>}
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} className="menu-item" onClick={() => onChange(!on)}>
      <span className="flex-1">{label}</span>
      {on && <Check size={16} strokeWidth={1.5} />}
    </button>
  );
}
