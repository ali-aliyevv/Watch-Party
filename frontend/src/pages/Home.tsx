import {
  Bookmark, Captions, ChartBar, Clapperboard, FilePlay, Film, Hourglass, LoaderCircle, Lock, Mic, ScreenShare, Search, Settings2,
  ShieldCheck, Users, X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import LangMenu from "../components/LangMenu";
import Logo from "../components/Logo";
import Menu from "../components/Menu";
import Seat from "../components/Seat";
import ProfileDialog from "../dialogs/ProfileDialog";
import { errorText, useLang, useT } from "../i18n";
import { relativeTime } from "../lib/format";
import { deviceSecret, forgetRoom, recentRooms, rememberRoom, type RecentRoom } from "../lib/identity";
import { looksPlayable, resolveLink, type Resolved } from "../lib/media";
import { api, RequestError } from "../lib/socket";
import type { RoomPreview } from "../lib/types";
import { useProfile } from "../store/profile";
import { toast, useUi } from "../store/ui";

export default function Home() {
  const t = useT();
  const name = useProfile((s) => s.name);
  const hue = useProfile((s) => s.hue);
  const open = useUi((s) => s.open);
  useEffect(() => {
    document.title = "WatchParty";
  }, []);

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1200px] items-center gap-3 px-5 sm:px-8">
        <Logo />
        <div className="ml-auto flex items-center gap-1">
          <LangMenu />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open("profile")} aria-label={t.profile} title={t.profile}>
            <Seat name={name || "?"} hue={hue} size={22} />
            <span className="hidden max-w-32 truncate sm:inline">{name || t.profile}</span>
          </button>
        </div>
      </header>

      <main>
        <Hero />
        <NowShowing />
        <Recent />
        <Inside />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-4 px-5 py-8 sm:px-8">
          <Logo />
          <p className="text-sm text-fg-3">{t.footer}</p>
          <div className="ml-auto">
            <LangMenu />
          </div>
        </div>
      </footer>
      <ProfileDialog />
    </div>
  );
}

/* ── hero: the lit screen is where a room begins ─────────────────────────── */

function Hero() {
  const t = useT();
  const navigate = useNavigate();
  const name = useProfile((s) => s.name);
  const hue = useProfile((s) => s.hue);
  const [link, setLink] = useState("");
  const [roomName, setRoomName] = useState("");
  const [priv, setPriv] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [film, setFilm] = useState<Resolved | null>(null);
  const [code, setCode] = useState("");

  // a pasted link shows its picture on the screen before the room exists
  useEffect(() => {
    const v = link.trim();
    if (!looksPlayable(v)) return setFilm(null);
    let live = true;
    const id = setTimeout(() => void resolveLink(v).then((r) => live && setFilm(r)), 350);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [link]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ id: string }>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({
          name: roomName.trim(),
          visibility: priv ? "unlisted" : "public",
          ...(password.trim() ? { password: password.trim() } : {}),
          secret: deviceSecret(),
          ownerName: useProfile.getState().name,
          ...(link.trim() ? { input: link.trim() } : {}),
        }),
      });
      rememberRoom({ id: res.id, name: roomName.trim(), at: Date.now(), title: film?.title ?? null, thumb: film?.thumb ?? null });
      navigate(`/room/${res.id}`);
    } catch (err) {
      const c = err instanceof RequestError ? err.code : "server";
      toast(c === "server" || c.startsWith("http") ? t.createFailed : errorText(t, c), "error");
      setBusy(false);
    }
  };

  const join = () => {
    const v = code.trim();
    const m = v.match(/\/room\/([a-z0-9]{4,40})/i) ?? v.match(/^([a-z0-9]{4,40})$/i);
    if (!m) return toast(t.badCode, "error");
    navigate(`/room/${m[1].toLowerCase()}`);
  };

  return (
    <section className="hero-grid mx-auto max-w-[1200px] px-5 pt-6 pb-16 sm:px-8 lg:min-h-[calc(100dvh-64px)] lg:pb-20">
      <div className="hero-text rise">
        <h1 className="display text-4xl leading-[1.05] sm:text-5xl">{t.heroTitle}</h1>
        <p className="mt-5 max-w-[440px] text-lg text-fg-2">{t.heroText}</p>
      </div>
      <form
          className="hero-join max-w-[400px]"
          onSubmit={(e) => {
            e.preventDefault();
            join();
          }}
        >
          <label className="label" htmlFor="join-code">{t.orJoin}</label>
          <div className="flex gap-2">
            <input
              id="join-code"
              className="field"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t.codePlaceholder}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="join-hint"
            />
            <button type="submit" className="btn btn-raised" disabled={!code.trim()}>{t.join}</button>
          </div>
          <p id="join-hint" className="hint mt-1.5">{t.codeLabel}</p>
      </form>

      <div className="hall hero-hall rise" style={{ animationDelay: "60ms" }}>
        {film?.thumb ? (
          <div className="spill" aria-hidden="true">
            <img src={film.thumb} alt="" />
          </div>
        ) : (
          <div className="spill spill-lit" aria-hidden="true" />
        )}
        <div className="screen hero-screen">
          {film?.thumb && <img src={film.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          {!film?.thumb && <div className="lit-screen absolute inset-0" />}
          <form
            className={`absolute inset-0 flex flex-col gap-3 p-4 sm:p-8 ${film?.thumb ? "scrim-bottom justify-end" : "justify-center"}`}
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className={`text-sm ${film?.thumb ? "text-fg-2" : "text-light-fg/70"}`} htmlFor="hero-link">
              {film ? film.title : t.screenLabel}
            </label>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input
                id="hero-link"
                className={`field ${film?.thumb ? "" : "field-light"} min-w-0 flex-1 basis-full sm:basis-auto`}
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder={t.screenPlaceholder}
                autoComplete="off"
                spellCheck={false}
              />
              <Menu
                label={t.roomSettings}
                align="end"
                trigger={(p) => (
                  <button
                    type="button"
                    {...p}
                    className={`btn btn-icon ${film?.thumb ? "btn-raised" : "btn-on-light"}`}
                    aria-label={t.roomSettings}
                    title={t.roomSettings}
                  >
                    <Settings2 size={18} strokeWidth={1.5} />
                  </button>
                )}
              >
                {() => (
                  <div className="flex w-72 flex-col gap-4 p-2">
                    <div>
                      <label className="label" htmlFor="hero-name">{t.roomNameLabel}</label>
                      <input id="hero-name" className="field" value={roomName} maxLength={60} onChange={(e) => setRoomName(e.target.value)} placeholder={t.roomNamePlaceholder} />
                    </div>
                    <label className="flex items-center gap-3 text-base">
                      <input type="checkbox" className="switch" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
                      {t.privateRoom}
                    </label>
                    <div>
                      <label className="label" htmlFor="hero-pw">{t.passwordOptional}</label>
                      <input id="hero-pw" className="field" type="password" autoComplete="new-password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    </div>
                  </div>
                )}
              </Menu>
              <button type="submit" className={`btn flex-1 sm:flex-none ${film?.thumb ? "btn-light" : "btn-dark"}`} disabled={busy}>
                {busy && <LoaderCircle size={16} strokeWidth={1.5} className="spin" />}
                {busy ? t.opening : t.openRoom}
              </button>
            </div>
            {!film && <p className="text-sm text-light-fg/60">{t.screenHint}</p>}
          </form>
        </div>
        <ul className="mt-6 flex items-end justify-center gap-3 sm:gap-4" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="flex flex-col items-center gap-1.5" style={{ transform: `translateY(${-Math.round(((i - 2) / 2) ** 2 * 8)}px)` }}>
              {i === 2 ? (
                <Seat name={name || "?"} hue={hue} size={44} />
              ) : (
                <span className="seat seat-empty" style={{ "--size": "44px" } as React.CSSProperties} />
              )}
              <span className={`text-xs ${i === 2 ? "text-fg" : "text-fg-3"}`}>{i === 2 ? t.yourSeat : t.freeSeat}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ── rooms open right now ────────────────────────────────────────────────── */

function NowShowing() {
  const t = useT();
  const [q, setQ] = useState("");
  const [rooms, setRooms] = useState<RoomPreview[] | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api<RoomPreview[]>(`/api/rooms${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
        .then((r) => live && setRooms(r))
        .catch(() => live && setRooms((x) => x ?? []));
    const first = setTimeout(load, q ? 300 : 0);
    const every = setInterval(load, 15_000);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [q]);

  return (
    <section className="border-t border-line">
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="display text-3xl">{t.nowShowing}</h2>
          <div className="relative w-full sm:w-72">
            <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-3" />
            <input className="field pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchRooms} aria-label={t.searchRooms} />
          </div>
        </div>
        {rooms === null ? (
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <div className="skeleton aspect-video" />
                <div className="skeleton mt-3 h-4 w-2/3" />
              </li>
            ))}
          </ul>
        ) : rooms.length === 0 ? (
          <p className="mt-8 max-w-md text-fg-2">{q ? t.noRoomsFound : t.nowShowingEmpty}</p>
        ) : (
          <ul className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((r) => (
              <RoomCard key={r.id} r={r} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function RoomCard({ r }: { r: RoomPreview }) {
  const t = useT();
  const p = r.playing;
  return (
    <li>
      <Link to={`/room/${r.id}`} className="room-card group block rounded-lg">
        <div className="relative aspect-video overflow-hidden rounded-lg bg-night">
          {p?.thumb ? (
            <img src={p.thumb} alt="" loading="lazy" className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-85" />
          ) : (
            <div className="grid h-full w-full place-items-center text-fg-3">
              <Film size={24} strokeWidth={1.25} />
            </div>
          )}
          <div className="absolute top-2 left-2 flex gap-1">
            {p?.live && <span className="badge badge-live">{t.live}</span>}
            {p && !p.live && !p.playing && <span className="badge">{t.pausedNow}</span>}
            {r.hasPassword && (
              <span className="badge">
                <Lock size={11} strokeWidth={2} />
                {t.withPassword}
              </span>
            )}
          </div>
          <span className="badge tnum absolute right-2 bottom-2">
            <Users size={11} strokeWidth={2} />
            {r.online}
          </span>
        </div>
        <div className="mt-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.name || t.untitledRoom}</p>
            <p className="truncate text-sm text-fg-2">{p?.title ?? t.nothingPlaying}</p>
          </div>
          <div className="flex shrink-0 -space-x-1.5 pt-0.5">
            {r.people.slice(0, 4).map((m, i) => (
              <Seat key={i} name={m.name} hue={m.hue} size={22} className="ring-2 ring-ground" />
            ))}
          </div>
        </div>
      </Link>
    </li>
  );
}

/* ── rooms this device was in ────────────────────────────────────────────── */

function Recent() {
  const t = useT();
  const lang = useLang();
  const [list, setList] = useState<RecentRoom[]>(() => recentRooms());
  if (list.length === 0) return null;
  return (
    <section className="border-t border-line">
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8">
        <h2 className="display text-2xl">{t.recentRooms}</h2>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {list.map((r) => (
            <li key={r.id} className="group relative">
              <Link to={`/room/${r.id}`} className="flex items-center gap-3 rounded-lg border border-line bg-panel p-3 pr-10 transition-colors hover:border-line-2">
                {r.thumb ? (
                  <img src={r.thumb} alt="" loading="lazy" className="aspect-video w-16 shrink-0 rounded-sm object-cover" />
                ) : (
                  <span className="grid aspect-video w-16 shrink-0 place-items-center rounded-sm bg-raised text-fg-3">
                    <Clapperboard size={14} strokeWidth={1.5} />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-base font-medium">{r.name || t.untitledRoom}</span>
                  <span className="block truncate text-xs text-fg-3">{r.title ?? relativeTime(r.at, lang)}</span>
                </span>
              </Link>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm absolute top-1/2 right-1.5 -translate-y-1/2"
                aria-label={t.forget}
                title={t.forget}
                onClick={() => {
                  forgetRoom(r.id);
                  setList(recentRooms());
                }}
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ── what the room can do ────────────────────────────────────────────────── */

function Inside() {
  const t = useT();
  const sources: [typeof Film, string][] = [
    [Clapperboard, t.srcStreams],
    [Film, t.srcFiles],
    [FilePlay, t.srcLocal],
    [ScreenShare, t.srcScreen],
  ];
  const features: [typeof Film, string][] = [
    [Mic, t.featVoice],
    [Hourglass, t.featWait],
    [Captions, t.featSubs],
    [Bookmark, t.featHeat],
    [ChartBar, t.featPolls],
    [ShieldCheck, t.featRoles],
  ];
  return (
    <section className="border-t border-line">
      <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="display text-2xl">{t.whatToWatch}</h2>
          <p className="mt-3 max-w-[480px] text-fg-2">{t.whatToWatchText}</p>
          <ul className="mt-6 flex flex-col gap-4">
            {sources.map(([Icon, text]) => (
              <li key={text} className="flex gap-3">
                <Icon size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-fg-3" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="display text-2xl">{t.insideTitle}</h2>
          <ul className="mt-6 flex flex-col gap-4">
            {features.map(([Icon, text]) => (
              <li key={text} className="flex gap-3">
                <Icon size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-fg-3" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
