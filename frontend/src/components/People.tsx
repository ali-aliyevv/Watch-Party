import { Ellipsis, LoaderCircle, Mic, ScreenShare, UserRoundPlus, Video } from "lucide-react";
import { useMemo } from "react";
import { useT } from "../i18n";
import { seatStyle } from "../lib/format";
import type { Member } from "../lib/types";
import { useRoom } from "../store/room";
import { useRtc } from "../store/rtc";
import { useUi } from "../store/ui";
import Menu from "./Menu";
import PersonMenu, { roleText, syncText } from "./PersonMenu";
import Seat from "./Seat";

const rank = (m: Member) => (m.role === "host" ? 2 : m.role === "cohost" ? 1 : 0);

export default function People() {
  const t = useT();
  const members = useRoom((s) => s.members);
  const me = useRoom((s) => s.me);
  const speaking = useRtc((s) => s.speaking);
  const open = useUi((s) => s.open);
  const people = useMemo(
    () => Object.values(members).filter((m) => m.online).sort((a, b) => rank(b) - rank(a) || a.joinedAt - b.joinedAt),
    [members],
  );

  return (
    <div className="scroll-thin h-full overflow-y-auto py-2">
      <div className="flex items-center px-4 py-2">
        <h3 className="flex-1 text-sm text-fg-2">{t.online(people.length)}</h3>
        <button type="button" className="btn btn-ghost btn-sm -mr-2" onClick={() => open("invite")}>
          <UserRoundPlus size={14} strokeWidth={1.5} />
          {t.invite}
        </button>
      </div>
      <ul>
        {people.map((m) => {
          const isMe = m.id === me;
          const role = roleText(t, m);
          const busy = m.sync.state === "buffering" || m.sync.state === "stalled";
          const lagging = m.sync.state === "ok" && Math.abs(m.sync.drift) >= 0.6;
          return (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2">
              <Seat name={m.name} hue={m.hue} size={32} className={speaking[isMe ? "me" : m.id] ? "speaking" : ""} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className="name-tint truncate font-medium" style={seatStyle(m.hue)}>{m.name}</span>
                  {isMe && <span className="text-xs text-fg-3">{t.you}</span>}
                  {role && <span className="shrink-0 text-xs text-fg-2">{role}</span>}
                </p>
                <p className={`flex items-center gap-1.5 text-xs ${busy || lagging || m.sync.state === "error" ? "text-fg-2" : "text-fg-3"}`}>
                  {busy && <LoaderCircle size={12} strokeWidth={1.75} className="spin" />}
                  {syncText(t, m)}
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-1.5 text-fg-3">
                {m.rtc.mic && <Mic size={14} strokeWidth={1.5} aria-hidden="true" />}
                {m.rtc.cam && <Video size={14} strokeWidth={1.5} aria-hidden="true" />}
                {m.rtc.screen && <ScreenShare size={14} strokeWidth={1.5} aria-hidden="true" />}
              </span>
              <Menu
                label={m.name}
                trigger={(p) => (
                  <button type="button" {...p} className="btn btn-ghost btn-icon btn-sm -mr-2 shrink-0" aria-label={`${t.more}: ${m.name}`}>
                    <Ellipsis size={16} strokeWidth={1.5} />
                  </button>
                )}
              >
                {(close) => <PersonMenu member={m} close={close} />}
              </Menu>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
