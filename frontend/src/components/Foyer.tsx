import { ArrowUpRight, LoaderCircle, Lock, Mic, MicOff, MonitorPlay, Video, VideoOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useT } from "../i18n";
import { HuePicker } from "../dialogs/ProfileDialog";
import { useExt } from "../lib/extension";
import type { MediaKind, RoomPreview } from "../lib/types";
import { useProfile } from "../store/profile";
import Seat from "./Seat";

interface Props {
  preview: RoomPreview;
  busy: boolean;
  error: string | null;
  needPassword: boolean;
  onEnter: (o: { password?: string; mic: boolean; cam: boolean }) => void;
}

/** The lobby of one room: what is on screen, who is inside, and your seat. */
export default function Foyer({ preview, busy, error, needPassword, onEnter }: Props) {
  const t = useT();
  const profile = useProfile();
  const [name, setName] = useState(profile.name);
  const [hue, setHue] = useState(profile.hue);
  const [password, setPassword] = useState("");
  const [mic, setMic] = useState(false);
  const [cam, setCam] = useState(false);
  const [touched, setTouched] = useState(false);
  const askPassword = needPassword || preview.hasPassword;
  const secure = window.isSecureContext && !!navigator.mediaDevices;
  const p = preview.playing;
  const blocked = preview.full ? t.roomFull : preview.locked ? t.roomLocked : null;

  return (
    <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14 lg:py-14">
      <section className="hall rise" aria-label={preview.name || t.untitledRoom}>
        {p?.thumb && (
          <div className="spill" aria-hidden="true">
            <img src={p.thumb} alt="" />
          </div>
        )}
        <div className="screen">
          {p?.thumb ? (
            <>
              <img src={p.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <div className="scrim-bottom absolute inset-x-0 bottom-0 px-5 pt-16 pb-4">
                <p className="text-sm text-fg-2">{p.live ? t.live : p.playing ? t.onScreen : t.pausedNow}</p>
                <p className="mt-1 line-clamp-2 text-lg text-fg">{p.title}</p>
              </div>
            </>
          ) : (
            <div className="lit-screen absolute inset-0 flex flex-col justify-end p-5 sm:p-6">
              <p className="text-sm text-light-fg/60">{p ? (p.playing ? t.onScreen : t.pausedNow) : t.nothingPlaying}</p>
              {p && <p className="mt-1 line-clamp-2 text-lg text-light-fg">{p.title}</p>}
            </div>
          )}
        </div>
        <div className="mt-6 flex items-end justify-center gap-3">
          {preview.people.map((m, i) => (
            <Seat key={i} name={m.name} hue={m.hue} size={40} />
          ))}
          <span className="seat seat-empty" style={{ "--size": "40px", "--h": hue } as React.CSSProperties} aria-hidden="true" />
        </div>
        <p className="mt-3 text-center text-sm text-fg-2">{t.inside(preview.online)}</p>
      </section>

      <section className="card p-6 sm:p-7">
        <p className="text-sm text-fg-3">{t.appName}</p>
        <h1 className="display mt-1 text-3xl leading-tight">{preview.name || t.untitledRoom}</h1>
        {preview.description && <p className="mt-2 text-fg-2">{preview.description}</p>}
        {p && (p.kind === "netflix" || p.kind === "web") && <AwayNotice kind={p.kind} site={p.site ?? null} />}

        <form
          className="mt-6 flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            const n = name.trim().slice(0, 32);
            if (!n || busy) return;
            profile.setProfile({ name: n, hue });
            onEnter({ password: askPassword ? password : undefined, mic, cam });
          }}
        >
          <div>
            <label className="label" htmlFor="foyer-name">{t.yourName}</label>
            <input
              id="foyer-name"
              className="field"
              value={name}
              maxLength={32}
              autoFocus={!profile.name}
              autoComplete="nickname"
              placeholder={t.namePlaceholder}
              aria-invalid={touched && !name.trim()}
              onChange={(e) => setName(e.target.value)}
            />
            {touched && !name.trim() && <p className="mt-1.5 text-sm text-danger">{t.nameRequired}</p>}
          </div>
          <HuePicker name={name} hue={hue} onChange={setHue} />
          {askPassword && (
            <div>
              <label className="label" htmlFor="foyer-pw">
                <Lock size={12} strokeWidth={1.75} className="mr-1 inline align-[-1px]" />
                {t.passwordLabel}
              </label>
              <input id="foyer-pw" className="field" type="password" value={password} maxLength={128} autoComplete="off" onChange={(e) => setPassword(e.target.value)} />
            </div>
          )}
          {secure && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="label">{t.onEntry}</legend>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-raised min-w-0" aria-pressed={mic} onClick={() => setMic((v) => !v)}>
                  {mic ? <Mic size={16} strokeWidth={1.5} /> : <MicOff size={16} strokeWidth={1.5} />}
                  <span className="truncate">{t.micShort}</span>
                </button>
                <button type="button" className="btn btn-raised min-w-0" aria-pressed={cam} onClick={() => setCam((v) => !v)}>
                  {cam ? <Video size={16} strokeWidth={1.5} /> : <VideoOff size={16} strokeWidth={1.5} />}
                  <span className="truncate">{t.camShort}</span>
                </button>
              </div>
            </fieldset>
          )}
          {(error || blocked) && (
            <p className="rounded-md border border-danger/40 px-3 py-2 text-sm text-danger" role="alert">{error ?? blocked}</p>
          )}
          <button type="submit" className="btn btn-light btn-lg w-full" disabled={busy}>
            {busy && <LoaderCircle size={18} strokeWidth={1.5} className="spin" />}
            {busy ? t.entering : t.enter}
          </button>
          {mic && <p className="hint -mt-2 text-center">{t.headphonesTip}</p>}
        </form>
      </section>
    </div>
  );
}

/** The room's film plays on Netflix or another site: say what it takes before people walk in. */
function AwayNotice({ kind, site }: { kind: MediaKind; site: string | null }) {
  const t = useT();
  const installed = useExt((s) => s.installed);
  const version = useExt((s) => s.version);
  return (
    <div className="notice mt-5">
      <MonitorPlay size={18} strokeWidth={1.5} />
      <div className="min-w-0">
        <p>{kind === "netflix" ? t.foyerNetflix : t.foyerSite(site ?? t.anySite)}</p>
        {installed ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-fg-2">
            <span className="status-dot status-dot-ok" aria-hidden="true" />
            {t.extInstalled(version ?? "")}
          </p>
        ) : (
          <Link
            to="/extension"
            target="_blank"
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-accent underline-offset-4 hover:underline"
          >
            {t.extInstall}
            <ArrowUpRight size={14} strokeWidth={1.75} />
          </Link>
        )}
      </div>
    </div>
  );
}
