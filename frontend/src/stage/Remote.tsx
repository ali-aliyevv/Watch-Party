import { CircleAlert, ExternalLink, LoaderCircle, MonitorPlay, Play, Puzzle, SquareArrowOutUpRight, Unlink } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useMemo, useReducer, useRef } from "react";
import { Link } from "react-router";
import { syncText } from "../components/PersonMenu";
import Seat from "../components/Seat";
import { useT } from "../i18n";
import { act } from "../lib/actions";
import { ext, holdCommands, onExt, refMatches, sameSite, useExt } from "../lib/extension";
import { fmtList, fmtTime } from "../lib/format";
import { remoteUrl, siteOf, thumbOf } from "../lib/media";
import { request } from "../lib/socket";
import type { Media, Member } from "../lib/types";
import { useProfile } from "../store/profile";
import { canDo, useRoom } from "../store/room";
import { toast } from "../store/ui";
import { playback } from "./control";

const mayPlay = () => {
  const r = useRoom.getState();
  return canDo(r.settings?.perms.playback, r.members[r.me]);
};

/**
 * Keeps a film on another site (Netflix, any page) tied to the room: what the person does in that tab
 * reaches the room, the room follows the next episode, and the tab shows the room's status.
 */
export function useRemoteSync(media: Media | null) {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const id = media?.id ?? "";

  /* the person paused, played or jumped in the film's own tab */
  const warnUntil = useRef(0);
  useEffect(() => {
    if (!id) return;
    return onExt((msg) => {
      if (msg.type !== "user") return;
      const cur = useRoom.getState().playback?.media;
      const st = useExt.getState().status;
      if (!cur || cur.id !== id || !st || !refMatches(cur, st.ref)) return;
      if (!mayPlay()) {
        // the sync engine puts their player back where the room is
        warnUntil.current = Date.now() + 3500;
        ext.hud(tRef.current.onlyHost, "warn");
        toast(tRef.current.onlyHost);
        return;
      }
      holdCommands(1500);
      const position = Math.max(0, Number(msg.time) || 0);
      if (msg.action === "pause") void playback.pause(position);
      else if (msg.action === "play") void act("playback:play", { position });
      else if (msg.action === "seek") void playback.seek(position);
    });
  }, [id]);

  /* the tab moved to another video: the next episode, or a page on the same site */
  useEffect(() => {
    if (!id) return;
    let matched = false;
    let mismatchSince = 0;
    let sentRef = "";
    let titled = false;
    const check = () => {
      const s = useExt.getState();
      const st = s.linked ? s.status : null;
      const cur = useRoom.getState().playback?.media;
      if (!cur || cur.id !== id || !st || !st.hasVideo || !st.ref) {
        mismatchSince = 0;
        return;
      }
      const can = mayPlay();
      if (refMatches(cur, st.ref)) {
        matched = true;
        mismatchSince = 0;
        // the site knows the film's real name ("Show · E3 · Episode") better than a link does
        const better =
          !!st.title &&
          st.title !== cur.title &&
          (cur.title === "Netflix" || cur.title === siteOf(cur.src) || (cur.kind === "netflix" && st.title.startsWith(cur.title)));
        if (can && better && !titled) {
          titled = true;
          void request("media:follow", { mediaId: cur.id, src: cur.src, title: st.title }).catch(() => {});
        }
        return;
      }
      // somewhere else entirely is not the room's business
      if (cur.kind === "web" && !sameSite(st.ref, cur.src)) return;
      const justOpened = Date.now() - s.openedAt < 30_000;
      if (can && (matched || justOpened)) {
        if (sentRef === st.ref) return;
        sentRef = st.ref;
        void request("media:follow", {
          mediaId: cur.id,
          src: st.ref,
          ...(st.title ? { title: st.title } : {}),
          position: Math.max(0, st.time),
          ...(st.duration > 0 ? { duration: st.duration } : {}),
        }).catch(() => {
          sentRef = "";
        });
        return;
      }
      // someone who does not steer goes back to the room's film, unless the host's tab gets there first
      if (!matched) return;
      if (!mismatchSince) mismatchSince = Date.now();
      else if (Date.now() - mismatchSince > 8000) {
        mismatchSince = Date.now() + 30_000;
        ext.open(cur);
      }
    };
    check();
    return useExt.subscribe(check);
  }, [id]);

  /* the room's state, shown over the film in its own tab */
  const linked = useExt((s) => s.linked);
  const playing = useRoom((s) => !!s.playback?.playing);
  const waiting = useRoom((s) =>
    s.playback?.systemPaused
      ? (s.playback.waiting ?? [])
          .map((w) => s.members[w]?.name)
          .filter(Boolean)
          .slice(0, 3)
          .join("\u0001")
      : null,
  );
  const lang = useProfile((s) => s.lang);
  useEffect(() => {
    if (!id || !linked) return;
    const show = () => {
      if (waiting !== null) ext.hud(waiting ? t.waitingFor(fmtList(waiting.split("\u0001"), lang)) : t.loading, "wait");
      else if (!playing) ext.hud(t.pausedNow, "idle");
      else ext.hud(t.hudSynced, "ok");
    };
    const wait = warnUntil.current - Date.now();
    if (wait <= 0) return show();
    const timer = setTimeout(show, wait);
    return () => clearTimeout(timer);
  }, [id, linked, playing, waiting, lang, t]);
}

type View = "checking" | "noext" | "open" | "opening" | "novideo" | "other" | "access" | "on";

/** Phones and tablets have no extensions for this: the film can still be opened there, just not in sync. */
const handheld =
  typeof navigator !== "undefined" &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));

const ease = [0.22, 1, 0.36, 1] as const;

/** The screen while the film plays on its own site: what it is, how to open it, and who is ready. */
export function RemoteScreen({ media, time }: { media: Media; time: number }) {
  const t = useT();
  const installed = useExt((s) => s.installed);
  const checked = useExt((s) => s.checked);
  const linked = useExt((s) => s.linked);
  const status = useExt((s) => s.status);
  const needAccess = useExt((s) => s.needAccess);
  const openedAt = useExt((s) => s.openedAt);
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  // "opening…" lasts a while, then the button comes back
  useEffect(() => {
    if (!openedAt) return;
    const timer = setTimeout(rerender, Math.max(0, openedAt + 20_000 - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [openedAt]);

  const netflix = media.kind === "netflix";
  const site = netflix ? "Netflix" : siteOf(media.src);
  const thumb = thumbOf(media);
  const st = linked ? status : null;
  const matched = !!st && st.hasVideo && refMatches(media, st.ref);
  const opening = !st && Date.now() - openedAt < 20_000;
  const view: View = !installed
    ? checked
      ? "noext"
      : "checking"
    : needAccess
      ? "access"
      : matched
        ? "on"
        : st?.hasVideo
          ? "other"
          : st
            ? "novideo"
            : opening
              ? "opening"
              : "open";
  const openLabel = netflix ? t.openNetflix : t.openSite;

  return (
    <div className="remote absolute inset-0 z-[1]">
      {thumb ? <img src={thumb} alt="" className="remote-poster" /> : <div className="remote-poster remote-poster-blank" aria-hidden="true" />}
      <div className="remote-scrim" aria-hidden="true" />
      <div className="remote-body">
        <span className="remote-chip">
          <MonitorPlay size={14} strokeWidth={1.75} />
          {netflix ? t.onNetflix : t.onSite(site)}
        </span>
        <h2 className="display remote-title">{media.title}</h2>
        {matched && st.title && st.title !== media.title && <p className="remote-sub">{st.title}</p>}

        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={view}
            className="remote-state"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.24, ease }}
          >
            {view === "checking" && (
              <p className="remote-status">
                <LoaderCircle size={16} strokeWidth={1.5} className="spin" />
                {t.loading}
              </p>
            )}

            {view === "noext" && handheld && (
              <>
                <p className="remote-text">{t.remotePhone}</p>
                <div className="remote-actions">
                  <a href={remoteUrl(media)} target="_blank" rel="noopener noreferrer" className="btn btn-raised">
                    {openLabel}
                    <ExternalLink size={14} strokeWidth={1.5} />
                  </a>
                </div>
              </>
            )}

            {view === "noext" && !handheld && (
              <>
                <p className="remote-text">{t.extNeeded}</p>
                <div className="remote-actions">
                  <Link to="/extension" target="_blank" className="btn btn-light">
                    <Puzzle size={16} strokeWidth={1.5} />
                    {t.extInstall}
                  </Link>
                  <a href={remoteUrl(media)} target="_blank" rel="noopener noreferrer" className="btn btn-raised">
                    {openLabel}
                    <ExternalLink size={14} strokeWidth={1.5} />
                  </a>
                </div>
                <p className="remote-hint">{t.extDesktopOnly}</p>
              </>
            )}

            {view === "open" && (
              <>
                <div className="remote-actions">
                  <button type="button" className="btn btn-light btn-lg" onClick={() => ext.open(media)}>
                    <Play size={18} strokeWidth={1.75} />
                    {openLabel}
                  </button>
                </div>
                <p className="remote-hint">{netflix ? t.remoteOwnAccount : t.remoteSiteNote}</p>
              </>
            )}

            {view === "opening" && (
              <>
                <p className="remote-status">
                  <LoaderCircle size={16} strokeWidth={1.5} className="spin" />
                  {t.remoteOpening}
                </p>
                <div className="remote-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => ext.open(media)}>
                    {openLabel}
                  </button>
                </div>
              </>
            )}

            {view === "novideo" && (
              <>
                <p className="remote-text">{t.remoteNoVideo}</p>
                <div className="remote-actions">
                  <button type="button" className="btn btn-light" onClick={() => ext.open(media)}>
                    <Play size={16} strokeWidth={1.75} />
                    {openLabel}
                  </button>
                  <button type="button" className="btn btn-raised" onClick={ext.focus}>
                    <SquareArrowOutUpRight size={16} strokeWidth={1.5} />
                    {t.remoteShowTab}
                  </button>
                </div>
              </>
            )}

            {view === "other" && (
              <>
                <p className="remote-text">{t.remoteOther}</p>
                <div className="remote-actions">
                  <button type="button" className="btn btn-light" onClick={() => ext.open(media)}>
                    <Play size={16} strokeWidth={1.75} />
                    {t.remoteOpenRoomFilm}
                  </button>
                </div>
              </>
            )}

            {view === "access" && (
              <>
                <p className="remote-text">{t.remoteNeedAccess}</p>
                <div className="remote-actions">
                  <button type="button" className="btn btn-raised" onClick={ext.focus}>
                    <SquareArrowOutUpRight size={16} strokeWidth={1.5} />
                    {t.remoteShowTab}
                  </button>
                </div>
              </>
            )}

            {view === "on" && st && (
              <>
                <p className="remote-status">
                  {st.blocked ? (
                    <CircleAlert size={16} strokeWidth={1.75} className="text-accent" />
                  ) : (
                    <span className="live-dot" aria-hidden="true" />
                  )}
                  <span>{st.blocked ? t.remoteBlocked : t.remotePlaying}</span>
                  <span className="tnum text-fg-3">{fmtTime(time)}</span>
                </p>
                <div className="remote-actions">
                  <button type="button" className="btn btn-raised btn-sm" onClick={ext.focus}>
                    <SquareArrowOutUpRight size={14} strokeWidth={1.5} />
                    {t.remoteShowTab}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={ext.unlink}>
                    <Unlink size={14} strokeWidth={1.5} />
                    {t.remoteUnlink}
                  </button>
                </div>
              </>
            )}
          </m.div>
        </AnimatePresence>

        <Roster />
      </div>
    </div>
  );
}

const rank = (m: Member) => (m.role === "host" ? 2 : m.role === "cohost" ? 1 : 0);

/** Who has the film open: seats with a light each, and a count. */
function Roster() {
  const t = useT();
  const members = useRoom((s) => s.members);
  const list = useMemo(
    () => Object.values(members).filter((x) => x.online).sort((a, b) => rank(b) - rank(a) || a.joinedAt - b.joinedAt),
    [members],
  );
  const ready = list.filter((x) => x.sync.state === "ok" || x.sync.state === "buffering" || x.sync.state === "stalled").length;
  const tone = (x: Member) =>
    x.sync.state === "ok" ? "ok" : x.sync.state === "noext" || x.sync.state === "error" ? "off" : x.sync.state === "idle" ? "idle" : "wait";
  return (
    <div className="remote-roster">
      <ul className="flex items-center -space-x-1">
        {list.slice(0, 8).map((x) => (
          <li key={x.id} className="relative" title={`${x.name}: ${syncText(t, x)}`}>
            <Seat name={x.name} hue={x.hue} size={26} />
            <span className={`roster-dot roster-${tone(x)}`} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <span className="tnum text-sm text-fg-2">{t.remoteReady(ready, list.length)}</span>
    </div>
  );
}
