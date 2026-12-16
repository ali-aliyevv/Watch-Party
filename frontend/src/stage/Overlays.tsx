import { FilePlay, ListPlus, LoaderCircle, MonitorPlay, ScreenShare } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { useLang, useT } from "../i18n";
import { act } from "../lib/actions";
import { useExt } from "../lib/extension";
import { fmtBytes } from "../lib/format";
import { cueAt } from "../lib/subtitles";
import type { Cue, Media } from "../lib/types";
import { useProfile } from "../store/profile";
import { dropDanmaku, useCan, useRoom } from "../store/room";
import { startScreen } from "../store/rtc";
import { playback } from "./control";

/* Chat messages flying across the picture, in six lanes. */
export function Danmaku() {
  const items = useRoom((s) => s.danmaku);
  const on = useProfile((s) => s.prefs.danmaku);
  if (!on) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[4%] bottom-[24%] z-[3] overflow-hidden" aria-hidden="true">
      {items.map((d) => (
        <span
          key={d.id}
          className="danmaku-item"
          style={{ top: `${d.lane * 15}%`, color: `oklch(0.94 0.05 ${d.hue})` }}
          onAnimationEnd={() => dropDanmaku(d.id)}
        >
          {d.text}
        </span>
      ))}
    </div>
  );
}

const SUB_SIZE = { s: "clamp(13px, 2.2cqw, 20px)", m: "clamp(15px, 2.9cqw, 27px)", l: "clamp(17px, 3.7cqw, 35px)" };

export function SubtitleLine({ time, lifted }: { time: number; lifted: boolean }) {
  const media = useRoom((s) => s.playback?.media ?? null);
  const room = useRoom((s) => s.subtitles);
  const local = useRoom((s) => s.localSubs);
  const { subs, subsSize, subsDelay } = useProfile((s) => s.prefs);
  const cues: Cue[] | null = local?.cues ?? (room && media && room.mediaId === media.id ? room.cues : null);
  if (!subs || !cues) return null;
  const cue = cueAt(cues, time - subsDelay);
  if (!cue) return null;
  return (
    <div
      className="pointer-events-none absolute inset-x-[6%] z-[3] text-center transition-[bottom] duration-200"
      style={{ bottom: lifted ? 84 : "6%", fontSize: SUB_SIZE[subsSize] }}
    >
      <span className="subtitle-cue">{cue.t}</span>
    </div>
  );
}

export function Countdown({ ms }: { ms: number }) {
  const t = useT();
  const n = Math.ceil(ms / 1000);
  return (
    <div className="absolute inset-0 z-[4] grid place-items-center bg-black/65" role="status">
      <div className="text-center">
        <p className="text-fg">{t.startsIn}</p>
        <p key={n} className="display countdown-num tnum">{n}</p>
      </div>
    </div>
  );
}

export function Waiting({ names }: { names: string }) {
  const t = useT();
  const canPlayback = useCan("playback");
  return (
    <div className="absolute inset-x-0 top-0 z-[5] flex justify-center p-3">
      <div className="screen-note flex items-center gap-3" role="status">
        <LoaderCircle size={16} strokeWidth={1.5} className="spin shrink-0 text-fg-2" />
        <span className="text-sm">{t.waitingFor(names)}</span>
        {canPlayback && (
          <button type="button" className="btn btn-sm btn-raised" onClick={() => void playback.play()}>
            {t.continueAnyway}
          </button>
        )}
      </div>
    </div>
  );
}

/** The screen before the first film: the place to start. */
export function EmptyScreen() {
  const t = useT();
  const canQueue = useCan("queue");
  const canPlayback = useCan("playback");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const secure = typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getDisplayMedia;
  const installed = useExt((s) => s.installed);
  const checked = useExt((s) => s.checked);
  return (
    <div className="absolute inset-0 z-[4] grid place-items-center p-6">
      <div className="w-full max-w-[520px] text-center">
        <h2 className="display text-[clamp(22px,4.2cqw,40px)] leading-tight">{t.emptyScreenTitle}</h2>
        <p className="mt-2 text-fg-2">{t.emptyScreenText}</p>
        {canQueue && (
          <form
            className="mt-6 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!value.trim() || busy) return;
              setBusy(true);
              const ok = await act("queue:add", { input: value.trim() });
              setBusy(false);
              if (ok) setValue("");
            }}
          >
            <label className="visually-hidden" htmlFor="screen-link">{t.screenLabel}</label>
            <input
              id="screen-link"
              className="field"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t.screenPlaceholder}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="btn btn-light" disabled={busy || !value.trim()}>
              {busy ? <LoaderCircle size={16} strokeWidth={1.5} className="spin" /> : <ListPlus size={16} strokeWidth={1.5} />}
              {t.playNow}
            </button>
          </form>
        )}
        {canQueue && (
          <ul className="empty-sources mt-4 flex flex-wrap justify-center gap-1.5" aria-label={t.whatToWatch}>
            {["YouTube", "Netflix", "Vimeo", "Twitch", "MP4"].map((s) => (
              <li key={s} className={`chip ${s === "Netflix" ? "chip-accent" : ""}`}>{s}</li>
            ))}
            <li className="chip">{t.anySite}</li>
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1">
          {canQueue && !installed && checked && (
            <Link to="/extension" target="_blank" className="btn btn-ghost btn-sm empty-sources">
              <MonitorPlay size={16} strokeWidth={1.5} className="text-accent" />
              {t.extNav}
            </Link>
          )}
          {canPlayback && secure && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void startScreen().catch(() => {})}>
              <ScreenShare size={16} strokeWidth={1.5} />
              {t.shareScreen}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A film from everyone's own disk: each person points at their copy, playback stays in sync. */
export function LocalPrompt({ media }: { media: Media }) {
  const t = useT();
  const lang = useLang();
  const setLocalFile = useRoom((s) => s.setLocalFile);
  const input = useRef<HTMLInputElement>(null);
  const [mismatch, setMismatch] = useState<File | null>(null);
  const [name, sizeStr] = media.src.split("|");
  const size = Number(sizeStr);
  const accept = (f: File) => setLocalFile(media.src, URL.createObjectURL(f));
  return (
    <div className="absolute inset-0 z-[4] grid place-items-center bg-night/80 p-6" lang={lang}>
      <div className="max-w-[440px] text-center">
        <FilePlay size={28} strokeWidth={1.25} className="mx-auto text-fg-2" />
        <h2 className="mt-3 text-lg">{t.localTitle}</h2>
        <p className="mt-1 break-words text-fg-2">{t.localText(name, fmtBytes(size))}</p>
        {mismatch ? (
          <div className="mt-5">
            <p className="text-sm text-fg-2">{t.localMismatch}</p>
            <div className="mt-3 flex justify-center gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMismatch(null)}>{t.cancel}</button>
              <button type="button" className="btn btn-sm btn-light" onClick={() => accept(mismatch)}>{t.localPlayAnyway}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-light mt-5" onClick={() => input.current?.click()}>
            {t.localPick}
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="video/*,audio/*,.mkv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (`${f.name}|${f.size}` === media.src) accept(f);
            else setMismatch(f);
          }}
        />
      </div>
    </div>
  );
}
