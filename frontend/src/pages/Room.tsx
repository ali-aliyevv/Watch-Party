import {
  ChartBar, ChevronDown, Ellipsis, Info, Keyboard, ListVideo, LogOut, MessagesSquare, Settings, UserRound, UserRoundPlus, Users, WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import Chat from "../components/Chat";
import Foyer from "../components/Foyer";
import Logo from "../components/Logo";
import Menu from "../components/Menu";
import People from "../components/People";
import Polls from "../components/Polls";
import Queue from "../components/Queue";
import RemoteAudio from "../components/RemoteAudio";
import Row, { ReactionLayer, sendReaction } from "../components/Row";
import { REACTIONS } from "../components/Icon";
import InviteDialog from "../dialogs/InviteDialog";
import ProfileDialog from "../dialogs/ProfileDialog";
import RoomInfoDialog from "../dialogs/RoomInfoDialog";
import SettingsDialog from "../dialogs/SettingsDialog";
import ShortcutsDialog from "../dialogs/ShortcutsDialog";
import { errorText, useT } from "../i18n";
import { act } from "../lib/actions";
import { syncClock } from "../lib/clock";
import { fmtTime } from "../lib/format";
import { deviceSecret, recentRooms, rememberRoom } from "../lib/identity";
import { ext, extLeave, extRoom, useExt } from "../lib/extension";
import { isRemote, thumbOf } from "../lib/media";
import { notify } from "../lib/notify";
import { api, request, RequestError, socket } from "../lib/socket";
import type { RoomPreview, RoomSnapshot } from "../lib/types";
import { useProfile } from "../store/profile";
import { bindRoomEvents, useCan, useIsMod, useRoom } from "../store/room";
import { destroyRtc, initRtc, setCam, setMic, stopScreen, syncPeers, useRtc } from "../store/rtc";
import { toast, useUi, type Tab } from "../store/ui";
import { playback, stage } from "../stage/control";
import Stage from "../stage/Stage";

type Phase = "loading" | "foyer" | "joining" | "in" | "notfound";

function connectSocket(): Promise<void> {
  if (socket.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("connect", ok);
      reject(new RequestError("timeout"));
    }, 10_000);
    function ok() {
      clearTimeout(timer);
      resolve();
    }
    socket.once("connect", ok);
    socket.connect();
  });
}

async function joinRoom(roomId: string, password?: string) {
  const p = useProfile.getState();
  const res = await request<{ me: string; state: RoomSnapshot }>(
    "room:join",
    { roomId, secret: deviceSecret(), name: p.name.trim().slice(0, 32), hue: p.hue, ...(password ? { password } : {}) },
    12_000,
  );
  useRoom.getState().applySnapshot(res.state, res.me);
  return res;
}

const mentionsName = (text: string, name: string) =>
  new RegExp(`@${name.split(/\s/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);

export default function Room() {
  const { id = "" } = useParams();
  const roomId = id.toLowerCase();
  const t = useT();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("loading");
  const [preview, setPreview] = useState<RoomPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needPassword, setNeedPassword] = useState(false);
  const [auto, setAuto] = useState(false);
  const password = useRef<string | undefined>(undefined);
  const status = useRoom((s) => s.status);
  const tRef = useRef(t);
  tRef.current = t;

  /* the room's events live as long as the page */
  useEffect(() => {
    const unbind = bindRoomEvents({
      onChat: (m) => {
        const room = useRoom.getState();
        if (m.userId === room.me || m.type === "system") return;
        // a film on Netflix or another site: messages show over it, in its own tab
        const pm = room.playback?.media;
        if (pm && isRemote(pm.kind) && useExt.getState().linked) ext.chat(m.name ?? "", m.hue ?? 30, m.text);
        const ui = useUi.getState();
        if (ui.tab !== "chat" || document.hidden) ui.setUnread((n) => n + 1);
        const prefs = useProfile.getState().prefs;
        const myName = room.members[room.me]?.name;
        if (prefs.notify && myName && (mentionsName(m.text, myName) || m.replyTo?.name === myName)) notify(m.name ?? "WatchParty", m.text);
      },
      onReaction: (r) => {
        const room = useRoom.getState();
        const pm = room.playback?.media;
        if (r.by === room.me || !pm || !isRemote(pm.kind) || !useExt.getState().linked) return;
        const who = room.members[r.by];
        ext.react(who?.name ?? "", who?.hue ?? 30, r.r);
      },
      onKicked: () => {
        void stopScreen(false);
        destroyRtc();
      },
    });
    return () => {
      unbind();
      void request("room:leave", {}, 2000).catch(() => {});
      destroyRtc();
      useRoom.getState().reset();
      socket.disconnect();
    };
  }, []);

  const enter = useCallback(
    async (o: { password?: string; mic?: boolean; cam?: boolean } = {}) => {
      const t = tRef.current;
      setPhase("joining");
      setError(null);
      password.current = o.password;
      try {
        await connectSocket();
        const res = await joinRoom(roomId, o.password);
        setPhase("in");
        setNeedPassword(false);
        void syncClock();
        await initRtc(res.me);
        syncPeers();
        if (o.mic) void setMic(true);
        if (o.cam) void setCam(true);
      } catch (err) {
        const code = err instanceof RequestError ? err.code : "server";
        if (code === "not-found") return setPhase("notfound");
        if (code === "password-required" || code === "password") {
          setNeedPassword(true);
          setError(code === "password" ? t.passwordWrong : null);
        } else setError(code === "full" ? t.roomFull : code === "locked" ? t.roomLocked : code === "banned" ? t.banned : errorText(t, code));
        setPhase("foyer");
        setAuto(false);
      }
    },
    [roomId],
  );

  /* first look at the room; people who were here before walk straight in */
  useEffect(() => {
    let live = true;
    setPhase("loading");
    api<RoomPreview>(`/api/rooms/${encodeURIComponent(roomId)}`)
      .then((p) => {
        if (!live) return;
        setPreview(p);
        const known = !!useProfile.getState().name && recentRooms().some((r) => r.id === roomId);
        setAuto(known);
        if (known) void enter({});
        else setPhase("foyer");
      })
      .catch(() => live && setPhase("notfound"));
    return () => {
      live = false;
    };
  }, [roomId, enter]);

  /* back after a dropped connection: take the seat again */
  useEffect(() => {
    if (phase !== "in") return;
    const onConnect = async () => {
      try {
        const { mic, cam } = useRtc.getState();
        const res = await joinRoom(roomId, password.current);
        void syncClock();
        void stopScreen(false);
        destroyRtc();
        await initRtc(res.me);
        syncPeers();
        if (mic) void setMic(true);
        if (cam) void setCam(true);
      } catch (err) {
        const code = err instanceof RequestError ? err.code : "server";
        if (code === "banned") useRoom.getState().setStatus("banned");
        else if (code === "not-found") useRoom.getState().setStatus("closed");
      }
    };
    socket.on("connect", onConnect);
    return () => {
      socket.off("connect", onConnect);
    };
  }, [phase, roomId]);

  if (status === "kicked" || status === "banned" || status === "replaced" || status === "closed") {
    const title = status === "kicked" ? t.kicked : status === "banned" ? t.bannedNow : status === "replaced" ? t.replaced : t.roomClosed;
    return (
      <Notice title={title} text={status === "replaced" ? t.replacedText : undefined}>
        {status === "replaced" && (
          <button
            type="button"
            className="btn btn-light"
            onClick={() => {
              useRoom.getState().setStatus("idle");
              void enter({ password: password.current });
            }}
          >
            {t.useHere}
          </button>
        )}
      </Notice>
    );
  }
  if (phase === "notfound") return <Notice title={t.roomNotFound} text={t.roomNotFoundText} />;
  if (phase === "in") return <RoomView onLeave={() => navigate("/")} />;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center px-5 sm:px-8">
        <Logo />
      </header>
      {/* centred in the space under the header, a little above the middle */}
      <main className="flex flex-1 items-center lg:pb-16">
        {preview && !(auto && phase === "joining") ? (
          <Foyer preview={preview} busy={phase === "joining"} error={error} needPassword={needPassword} onEnter={(o) => void enter(o)} />
        ) : (
          <p className="w-full text-center text-fg-3">{t.loading}</p>
        )}
      </main>
      <ProfileDialog />
    </div>
  );
}

function Notice({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  const t = useT();
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="display text-3xl">{title}</h1>
        {text && <p className="mt-3 text-fg-2">{text}</p>}
        <div className="mt-8 flex justify-center gap-2">
          {children}
          <Link to="/" className="btn btn-raised">{t.toLobby}</Link>
        </div>
      </div>
    </div>
  );
}

/* ── inside the room ──────────────────────────────────────────────────────── */

function RoomView({ onLeave }: { onLeave: () => void }) {
  const t = useT();
  const id = useRoom((s) => s.id);
  const name = useRoom((s) => s.settings?.name) || t.untitledRoom;
  const connected = useRoom((s) => s.connected);
  const media = useRoom((s) => s.playback?.media ?? null);
  const queueLen = useRoom((s) => s.queue.length);
  const openPolls = useRoom((s) => s.polls.filter((p) => !p.closed).length);
  const onlineIds = useRoom((s) =>
    Object.values(s.members)
      .filter((m) => m.online)
      .map((m) => m.id)
      .sort()
      .join(","),
  );
  const isMod = useIsMod();
  const theater = useProfile((s) => s.prefs.theater);
  const tab = useUi((s) => s.tab);
  const setTab = useUi((s) => s.setTab);
  const unread = useUi((s) => s.unread);
  const open = useUi((s) => s.open);
  const online = onlineIds ? onlineIds.split(",").length : 0;

  useEffect(() => syncPeers(), [onlineIds]);

  /* the tab title counts what you missed */
  useEffect(() => {
    document.title = `${unread ? `(${unread}) ` : ""}${name} – WatchParty`;
    return () => {
      document.title = "WatchParty";
    };
  }, [unread, name]);
  useEffect(() => {
    const onVis = () => !document.hidden && useUi.getState().tab === "chat" && useUi.getState().setUnread(0);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  /* the extension learns the room's name and film, for its popup and the film's tab */
  useEffect(() => {
    extRoom(name, media);
  }, [name, media]);
  useEffect(() => extLeave, []);

  /* the recent list on the home page shows what was on screen */
  useEffect(() => {
    rememberRoom({ id, name: useRoom.getState().settings?.name ?? "", at: Date.now(), title: media?.title ?? null, thumb: media ? thumbOf(media) : null });
  }, [id, media]);

  useShortcuts();

  const tabs: { id: Tab; label: string; icon: typeof MessagesSquare; count?: number; fresh?: boolean }[] = [
    { id: "chat", label: t.tabChat, icon: MessagesSquare, count: unread || undefined, fresh: unread > 0 },
    { id: "queue", label: t.tabQueue, icon: ListVideo, count: queueLen || undefined },
    { id: "polls", label: t.tabPolls, icon: ChartBar, count: openPolls || undefined, fresh: openPolls > 0 },
    { id: "people", label: t.tabPeople, icon: Users, count: online },
  ];

  return (
    <div className="room-shell" data-theater={theater}>
      <header className="room-top">
        <Logo compact />
        <button type="button" className="room-title" onClick={() => open("info")} title={t.roomInfo}>
          <span className="truncate">{name}</span>
          <ChevronDown size={14} strokeWidth={1.5} className="shrink-0 text-fg-3" />
        </button>
        <span className="tnum hidden text-sm text-fg-3 sm:inline">{t.viewers(online)}</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className="btn btn-light btn-sm" onClick={() => open("invite")}>
            <UserRoundPlus size={16} strokeWidth={1.5} />
            <span className="hidden sm:inline">{t.invite}</span>
          </button>
          {isMod && (
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => open("settings")} aria-label={t.roomSettings} title={t.roomSettings}>
              <Settings size={18} strokeWidth={1.5} />
            </button>
          )}
          <Menu
            label={t.more}
            trigger={(p) => (
              <button type="button" {...p} className="btn btn-ghost btn-icon btn-sm" aria-label={t.more} title={t.more}>
                <Ellipsis size={18} strokeWidth={1.5} />
              </button>
            )}
          >
            {(close) => (
              <>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); open("profile"); }}>
                  <UserRound size={16} strokeWidth={1.5} />
                  {t.profile}
                </button>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); open("info"); }}>
                  <Info size={16} strokeWidth={1.5} />
                  {t.roomInfo}
                </button>
                <button type="button" role="menuitem" className="menu-item hidden sm:flex" onClick={() => { close(); open("shortcuts"); }}>
                  <Keyboard size={16} strokeWidth={1.5} />
                  {t.shortcuts}
                </button>
                <div className="menu-sep" />
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); onLeave(); }}>
                  <LogOut size={16} strokeWidth={1.5} />
                  {t.leave}
                </button>
              </>
            )}
          </Menu>
        </div>
      </header>

      {!connected && (
        <div className="flex items-center justify-center gap-2 bg-raised px-4 py-2 text-sm text-fg-2" role="status">
          <WifiOff size={14} strokeWidth={1.5} />
          {t.reconnecting}
        </div>
      )}

      <main className="room-main">
        <section id="auditorium" className="auditorium room-stage" aria-label={media?.title ?? t.emptyScreenTitle}>
          <Stage />
          <Row />
          <ReactionLayer />
          <FullscreenIdle />
        </section>

        <aside className="room-side" aria-label={t.tabChat}>
          <div
            role="tablist"
            aria-label={name}
            className="room-tabs"
            style={{ "--i": Math.max(0, tabs.findIndex((x) => x.id === tab)), "--n": tabs.length } as React.CSSProperties}
          >
            {tabs.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                id={`tab-${x.id}`}
                aria-selected={tab === x.id}
                aria-controls={`panel-${x.id}`}
                className="tab flex-1"
                onClick={() => setTab(x.id)}
              >
                <x.icon size={16} strokeWidth={1.5} className="sm:hidden" />
                <span className="hidden sm:inline">{x.label}</span>
                {x.count !== undefined && <span className={`count ${x.fresh && tab !== x.id ? "count-new" : ""}`}>{x.count}</span>}
              </button>
            ))}
            <span className="tab-ink" aria-hidden="true" />
          </div>
          <div className="room-panel">
            <div role="tabpanel" id="panel-chat" aria-labelledby="tab-chat" hidden={tab !== "chat"} className="h-full">
              <Chat />
            </div>
            {tab === "queue" && (
              <div role="tabpanel" id="panel-queue" aria-labelledby="tab-queue" className="h-full">
                <Queue />
              </div>
            )}
            {tab === "polls" && (
              <div role="tabpanel" id="panel-polls" aria-labelledby="tab-polls" className="h-full">
                <Polls />
              </div>
            )}
            {tab === "people" && (
              <div role="tabpanel" id="panel-people" aria-labelledby="tab-people" className="h-full">
                <People />
              </div>
            )}
          </div>
        </aside>
      </main>

      <RemoteAudio />
      <InviteDialog />
      <SettingsDialog />
      <ProfileDialog />
      <ShortcutsDialog />
      <RoomInfoDialog />
    </div>
  );
}

/* ── keyboard ─────────────────────────────────────────────────────────────── */

function useShortcuts() {
  const t = useT();
  const canPlayback = useCan("playback");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector("dialog[open]")) return;
      const k = e.key;
      const prefs = useProfile.getState().prefs;
      const setPrefs = useProfile.getState().setPrefs;
      const ui = useUi.getState();
      const handled = () => e.preventDefault();
      if (k === " " || k === "k" || k === "K") {
        if (el?.tagName === "BUTTON" && k === " ") return;
        handled();
        stage.togglePlay();
      } else if (k === "j" || k === "J") {
        handled();
        stage.seekBy(-10);
      } else if (k === "l" || k === "L") {
        handled();
        stage.seekBy(10);
      } else if (k === "ArrowLeft" || k === "ArrowRight") {
        if (el?.getAttribute("role") === "slider") return;
        handled();
        stage.seekBy(k === "ArrowLeft" ? -5 : 5);
      } else if (k === "ArrowUp" || k === "ArrowDown") {
        handled();
        const v = Math.round(Math.min(1, Math.max(0, prefs.volume + (k === "ArrowUp" ? 0.05 : -0.05))) * 100) / 100;
        setPrefs({ volume: v, muted: v === 0 });
        toast(`${t.volume}: ${Math.round(v * 100)}%`);
      } else if (k === "m" || k === "M") {
        setPrefs({ muted: !prefs.muted });
      } else if (k === "f" || k === "F") {
        stage.toggleFullscreen();
      } else if (k === "t" || k === "T") {
        setPrefs({ theater: !prefs.theater });
      } else if (k === "c" || k === "C") {
        handled();
        ui.focusComposer();
      } else if (k === "d" || k === "D") {
        setPrefs({ danmaku: !prefs.danmaku });
        toast(`${t.danmaku}: ${!prefs.danmaku ? t.on : t.off}`);
      } else if (k === "s" || k === "S") {
        setPrefs({ subs: !prefs.subs });
        toast(`${t.subtitles}: ${!prefs.subs ? t.on : t.off}`);
      } else if ((k === "n" || k === "N") && canPlayback) {
        void playback.next();
      } else if (k === "b" || k === "B") {
        const m = useRoom.getState().playback?.media;
        if (m && !m.live && m.kind !== "screen") {
          const at = stage.time();
          void act<{ moment: { t: number } }>("moment:add", { note: "", t: at }).then((r) => r && toast(`${t.momentSaved}: ${fmtTime(r.moment.t)}`));
        }
      } else if (/^[1-8]$/.test(k)) {
        if (useRoom.getState().settings?.reactions) sendReaction(REACTIONS[Number(k) - 1]);
      } else if (k === "?") {
        ui.open("shortcuts");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [t, canPlayback]);
}

/** In fullscreen the film fills the screen; the seats and buttons float over it and rest while the pointer is still. */
function FullscreenIdle() {
  useEffect(() => {
    const el = document.getElementById("auditorium");
    if (!el) return;
    let timer = 0;
    const wake = () => {
      el.dataset.idle = "false";
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.fullscreenElement === el) el.dataset.idle = "true";
      }, 2600);
    };
    const onFs = () => (document.fullscreenElement === el ? wake() : (el.dataset.idle = "false"));
    el.addEventListener("pointermove", wake);
    el.addEventListener("pointerdown", wake);
    el.addEventListener("keydown", wake);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointermove", wake);
      el.removeEventListener("pointerdown", wake);
      el.removeEventListener("keydown", wake);
      document.removeEventListener("fullscreenchange", onFs);
      delete el.dataset.idle;
    };
  }, []);
  return null;
}
