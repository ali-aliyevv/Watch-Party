import {
  Bookmark, Crown, FaceSlightlySmilingPlus, HeadphoneOff, Headphones, LoaderCircle, Mic, MicOff, Plus, ScreenShare,
  ScreenShareOff, Video, VideoOff,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { getT, useT } from "../i18n";
import { act } from "../lib/actions";
import { fmtTime, seatStyle } from "../lib/format";
import type { FloatingReaction, Member, ReactionId } from "../lib/types";
import { useCan, useRoom } from "../store/room";
import { localUserStream, setCam, setDeafened, setMic, startScreen, stopScreen, useRtc } from "../store/rtc";
import { toast, useUi } from "../store/ui";
import { stage } from "../stage/control";
import { REACTIONS, ReactionIcon } from "./Icon";
import Menu from "./Menu";
import PersonMenu from "./PersonMenu";
import Seat from "./Seat";

const rank = (m: Member) => (m.role === "host" ? 2 : m.role === "cohost" ? 1 : 0);
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

let lastReaction = 0;
export function sendReaction(r: ReactionId) {
  const now = Date.now();
  if (now - lastReaction < 250) return;
  lastReaction = now;
  void act("reaction", { r });
}

export function addMoment(note = "") {
  void act<{ moment: { t: number } }>("moment:add", { note }).then((res) => {
    if (res) toast(`${getT().momentSaved}: ${fmtTime(res.moment.t)}`);
  });
}

/** The row in front of the screen: everyone in the room, seated. */
export default function Row() {
  const t = useT();
  const members = useRoom((s) => s.members);
  const me = useRoom((s) => s.me);
  const remote = useRtc((s) => s.remote);
  const speaking = useRtc((s) => s.speaking);
  const camOn = useRtc((s) => s.cam);
  useRtc((s) => s.version);
  const open = useUi((s) => s.open);

  const people = useMemo(
    () => Object.values(members).filter((m) => m.online).sort((a, b) => rank(b) - rank(a) || a.joinedAt - b.joinedAt),
    [members],
  );
  const empty = people.length >= 12 ? 1 : Math.max(1, Math.min(3, 6 - people.length));
  const total = people.length + empty;
  // the row curves toward the screen, like seats in a real hall
  const lift = (i: number) => {
    const half = (total - 1) / 2 || 1;
    const c = (i - half) / half;
    return Math.round(-c * c * 10);
  };

  return (
    <div className="row">
      <ul className="row-seats scroll-thin" aria-label={t.online(people.length)}>
        {people.map((m, i) => {
          const isMe = m.id === me;
          const camStream = isMe
            ? camOn
              ? localUserStream()
              : null
            : m.rtc.cam && m.rtc.userStream
              ? (remote[m.id]?.[m.rtc.userStream] ?? null)
              : null;
          const hasVideo = !!camStream && camStream.getVideoTracks().some((tr) => tr.readyState === "live");
          const talking = speaking[isMe ? "me" : m.id];
          const busy = m.sync.state === "buffering" || m.sync.state === "stalled";
          return (
            <li key={m.id} data-seat={m.id} className="row-seat" style={{ transform: `translateY(${lift(i)}px)` }}>
              <Menu
                label={m.name}
                placement="top"
                align="center"
                trigger={(p) => (
                  <button
                    type="button"
                    {...p}
                    className="seat-btn"
                    aria-label={isMe ? `${m.name} (${t.you})` : m.name}
                    title={isMe ? `${m.name} (${t.you})` : m.name}
                  >
                    <Seat
                      name={m.name}
                      hue={m.hue}
                      size={48}
                      stream={hasVideo ? camStream : null}
                      mirror={isMe}
                      className={talking ? "speaking" : ""}
                    />
                    {m.role === "host" && (
                      <span className="seat-mark seat-mark-top" title={t.host}>
                        <Crown size={11} strokeWidth={2} />
                      </span>
                    )}
                    {m.rtc.mic && (
                      <span className="seat-mark seat-mark-bottom">
                        <Mic size={11} strokeWidth={2} />
                      </span>
                    )}
                    {busy && (
                      <span className="seat-busy" title={t.sync_buffering}>
                        <LoaderCircle size={16} strokeWidth={1.75} className="spin" />
                      </span>
                    )}
                  </button>
                )}
              >
                {(close) => <PersonMenu member={m} close={close} />}
              </Menu>
              <span className={`seat-name ${isMe ? "text-fg" : "name-tint"}`} style={seatStyle(m.hue)}>
                {isMe ? t.youSeat : m.name}
              </span>
            </li>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <li key={`empty-${i}`} className="row-seat row-seat-empty" style={{ transform: `translateY(${lift(people.length + i)}px)` }}>
            <button type="button" className="seat-btn" onClick={() => open("invite")} aria-label={t.emptySeat} title={t.emptySeat}>
              <span className="seat seat-empty" style={{ "--size": "48px" } as React.CSSProperties}>
                <Plus size={16} strokeWidth={1.5} />
              </span>
            </button>
            <span className="seat-name text-fg-3">{t.freeSeat}</span>
          </li>
        ))}
      </ul>
      <ActionBar />
    </div>
  );
}

/** Reactions rise from the seat of whoever sent them, over the screen. */
export function ReactionLayer() {
  const floating = useRoom((s) => s.floating);
  return (
    <div className="pointer-events-none absolute inset-0 z-[8] overflow-hidden" aria-hidden="true">
      {floating.map((f) => (
        <Float key={f.id} f={f} />
      ))}
    </div>
  );
}

function Float({ f }: { f: FloatingReaction }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ x: number; bottom: number; rise: number } | null>(null);
  useLayoutEffect(() => {
    const layer = ref.current?.parentElement;
    if (!layer) return;
    const box = layer.getBoundingClientRect();
    const seat = document.querySelector<HTMLElement>(`[data-seat="${CSS.escape(f.by)}"] .seat`);
    const r = seat?.getBoundingClientRect();
    const visible = r && r.right > box.left && r.left < box.right && r.width > 0;
    // in fullscreen the seats sit along the top edge: the reaction rises from the foot of the screen, under the sender's seat
    const fullscreen = !!document.fullscreenElement?.contains(layer);
    const x = visible ? r.left + r.width / 2 - box.left : box.width / 2 + ((hash(f.id) % 80) - 40);
    const bottom = fullscreen ? 96 : visible ? box.bottom - r.top : 24;
    setPos({ x, bottom, rise: -Math.min(320, Math.max(140, box.height - bottom - 40)) });
  }, [f.by, f.id]);
  const dx = (hash(f.id) % 48) - 24;
  return (
    <span
      ref={ref}
      className="reaction-float"
      style={
        pos
          ? ({ left: pos.x - 22, bottom: pos.bottom, "--dx": `${dx}px`, "--rise": `${pos.rise}px` } as React.CSSProperties)
          : { visibility: "hidden" }
      }
    >
      <span className="reaction-chip">
        <ReactionIcon r={f.r} size={22} />
      </span>
    </span>
  );
}

function ActionBar() {
  const t = useT();
  const mic = useRtc((s) => s.mic);
  const cam = useRtc((s) => s.cam);
  const screen = useRtc((s) => s.screen);
  const deafened = useRtc((s) => s.deafened);
  const ready = useRtc((s) => s.ready);
  const reactionsOn = useRoom((s) => s.settings?.reactions ?? true);
  const media = useRoom((s) => s.playback?.media ?? null);
  const canPlayback = useCan("playback");
  const timed = !!media && !media.live && media.kind !== "screen";
  const ic = { size: 18, strokeWidth: 1.5 } as const;
  const secure = window.isSecureContext && !!navigator.mediaDevices;

  return (
    <div className="action-bar">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-raised btn-icon"
          aria-pressed={mic}
          disabled={!ready}
          onClick={() => void setMic(!mic)}
          aria-label={mic ? t.micOff : t.micOn}
          title={secure ? (mic ? t.micOff : t.micOn) : t.secureNeeded}
        >
          {mic ? <Mic {...ic} /> : <MicOff {...ic} />}
        </button>
        <button
          type="button"
          className="btn btn-raised btn-icon"
          aria-pressed={cam}
          disabled={!ready}
          onClick={() => void setCam(!cam)}
          aria-label={cam ? t.camOff : t.camOn}
          title={secure ? (cam ? t.camOff : t.camOn) : t.secureNeeded}
        >
          {cam ? <Video {...ic} /> : <VideoOff {...ic} />}
        </button>
        {canPlayback && !!navigator.mediaDevices?.getDisplayMedia && (
          <button
            type="button"
            className="btn btn-raised btn-icon hidden sm:inline-flex"
            aria-pressed={screen}
            disabled={!ready}
            onClick={() => void (screen ? stopScreen() : startScreen().catch(() => {}))}
            aria-label={screen ? t.stopSharing : t.shareScreen}
            title={screen ? t.stopSharing : t.shareScreen}
          >
            {screen ? <ScreenShareOff {...ic} /> : <ScreenShare {...ic} />}
          </button>
        )}
        <button
          type="button"
          className="btn btn-raised btn-icon"
          aria-pressed={deafened}
          onClick={() => setDeafened(!deafened)}
          aria-label={deafened ? t.undeafen : t.deafen}
          title={deafened ? t.undeafen : t.deafen}
        >
          {deafened ? <HeadphoneOff {...ic} /> : <Headphones {...ic} />}
        </button>
      </div>

      {(reactionsOn || timed) && <span className="mx-1 hidden h-6 w-px bg-line-2 sm:block" aria-hidden="true" />}

      {reactionsOn && (
        <>
          <div className="reactions-inline hidden items-center gap-0.5 md:flex" role="group" aria-label={t.react}>
            {REACTIONS.map((r, i) => (
              <button
                key={r}
                type="button"
                className="btn btn-ghost btn-icon reaction-btn"
                onClick={() => sendReaction(r)}
                aria-label={t[`r_${r}`]}
                title={`${t[`r_${r}`]} (${i + 1})`}
              >
                <ReactionIcon r={r} size={20} />
              </button>
            ))}
          </div>
          <div className="reactions-menu md:hidden">
            <Menu
              label={t.react}
              placement="top"
              align="center"
              trigger={(p) => (
                <button type="button" {...p} className="btn btn-raised btn-icon" aria-label={t.react} title={t.react}>
                  <FaceSlightlySmilingPlus {...ic} />
                </button>
              )}
            >
              {() => (
                <div className="grid grid-cols-4 gap-1">
                  {REACTIONS.map((r) => (
                    <button key={r} type="button" role="menuitem" className="btn btn-ghost btn-icon reaction-btn" onClick={() => sendReaction(r)} aria-label={t[`r_${r}`]}>
                      <ReactionIcon r={r} size={22} />
                    </button>
                  ))}
                </div>
              )}
            </Menu>
          </div>
        </>
      )}

      {timed && <MomentButton />}
    </div>
  );
}

function MomentButton() {
  const t = useT();
  const [note, setNote] = useState("");
  const [at, setAt] = useState(0);
  return (
    <Menu
      label={t.addMoment}
      placement="top"
      align="end"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          className="btn btn-raised btn-icon"
          aria-label={t.addMoment}
          title={`${t.addMoment} (b)`}
          onClick={() => {
            setAt(stage.time());
            setNote("");
          }}
        >
          <Bookmark size={18} strokeWidth={1.5} />
        </button>
      )}
    >
      {(close) => (
        <form
          className="w-72 p-2"
          onSubmit={async (e) => {
            e.preventDefault();
            close();
            const res = await act<{ moment: { t: number } }>("moment:add", { note: note.trim(), t: at });
            if (res) toast(`${t.momentSaved}: ${fmtTime(res.moment.t)}`);
          }}
        >
          <p className="text-sm text-fg-2">{t.momentAt(fmtTime(at))}</p>
          <input
            className="field mt-2"
            value={note}
            maxLength={120}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.momentNote}
            aria-label={t.momentNote}
          />
          <div className="mt-3 flex justify-end">
            <button type="submit" className="btn btn-sm btn-light">{t.save}</button>
          </div>
        </form>
      )}
    </Menu>
  );
}
