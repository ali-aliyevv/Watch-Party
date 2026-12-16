import { Ban, Crown, DoorOpen, Mic, ShieldCheck, UserRound } from "lucide-react";
import { useState } from "react";
import type { Dict } from "../i18n/az";
import { useT } from "../i18n";
import { act } from "../lib/actions";
import { seatStyle } from "../lib/format";
import type { Member } from "../lib/types";
import { useProfile } from "../store/profile";
import { useRoom } from "../store/room";
import { useUi } from "../store/ui";
import Seat from "./Seat";

const rank = (m?: Member) => (m?.role === "host" ? 2 : m?.role === "cohost" ? 1 : 0);

/** How a person is doing with the film, in a few words. */
export function syncText(t: Dict, m: Member): string {
  const s = m.sync;
  if (s.state === "ok") {
    const d = Math.abs(s.drift);
    if (d < 0.6) return t.sync_ok;
    return s.drift < 0 ? t.sync_behind(d.toFixed(1)) : t.sync_ahead(d.toFixed(1));
  }
  return t[`sync_${s.state}`];
}

export const roleText = (t: Dict, m: Member) => (m.role === "host" ? t.host : m.role === "cohost" ? t.cohost : null);

/** A person's card: their status, their voice volume for you, and what a host may do. */
export default function PersonMenu({ member, close }: { member: Member; close: () => void }) {
  const t = useT();
  const meId = useRoom((s) => s.me);
  const me = useRoom((s) => s.members[s.me]);
  const ownerId = useRoom((s) => s.ownerId);
  const personVolume = useProfile((s) => s.prefs.personVolume);
  const setPrefs = useProfile((s) => s.setPrefs);
  const open = useUi((s) => s.open);
  const [confirm, setConfirm] = useState<"kick" | "ban" | null>(null);
  const isMe = member.id === meId;
  const iAmHost = me?.role === "host";
  const canRemove = !isMe && rank(me) > rank(member) && member.id !== ownerId;
  const role = roleText(t, member);

  if (confirm) {
    return (
      <div className="w-64 p-2">
        <p className="text-base">{confirm === "kick" ? t.kickConfirm(member.name) : t.banConfirm(member.name)}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>{t.cancel}</button>
          <button
            type="button"
            className="btn btn-sm btn-raised btn-danger"
            onClick={async () => {
              close();
              await act(confirm === "kick" ? "member:kick" : "member:ban", { id: member.id });
            }}
          >
            {confirm === "kick" ? t.kick : t.ban}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-64">
      <div className="flex items-center gap-3 px-2 pt-1 pb-2">
        <Seat name={member.name} hue={member.hue} size={36} />
        <div className="min-w-0">
          <p className="name-tint truncate font-medium" style={seatStyle(member.hue)}>
            {member.name}
            {isMe && <span className="ml-1 font-normal text-fg-3">({t.you})</span>}
          </p>
          <p className="truncate text-sm text-fg-3">
            {role && <span className="mr-2 text-fg-2">{role}</span>}
            {syncText(t, member)}
          </p>
        </div>
      </div>

      {!isMe && member.rtc.mic && (
        <div className="px-2.5 py-2">
          <label className="flex items-center gap-2 text-sm text-fg-2">
            <Mic size={14} strokeWidth={1.5} />
            <span className="flex-1">{t.personVolume}</span>
            <span className="tnum text-fg-3">{Math.round((personVolume[member.id] ?? 1) * 100)}%</span>
          </label>
          <input
            type="range"
            className="range mt-1"
            min={0}
            max={1}
            step={0.05}
            value={personVolume[member.id] ?? 1}
            aria-label={`${t.personVolume}: ${member.name}`}
            onChange={(e) => setPrefs({ personVolume: { ...personVolume, [member.id]: Number(e.target.value) } })}
          />
        </div>
      )}

      {isMe && (
        <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); open("profile"); }}>
          <UserRound size={16} strokeWidth={1.5} />
          {t.profile}
        </button>
      )}

      {iAmHost && !isMe && (
        <>
          <div className="menu-sep" />
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              void act("member:role", { id: member.id, role: member.role === "cohost" ? "member" : "cohost" });
            }}
          >
            <ShieldCheck size={16} strokeWidth={1.5} />
            {member.role === "cohost" ? t.removeCohost : t.makeCohost}
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); void act("room:transfer", { id: member.id }); }}>
            <Crown size={16} strokeWidth={1.5} />
            {t.makeHost}
          </button>
        </>
      )}
      {canRemove && (
        <>
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item" onClick={() => setConfirm("kick")}>
            <DoorOpen size={16} strokeWidth={1.5} />
            {t.kick}
          </button>
          <button type="button" role="menuitem" className="menu-item text-danger" onClick={() => setConfirm("ban")}>
            <Ban size={16} strokeWidth={1.5} />
            {t.ban}
          </button>
        </>
      )}
    </div>
  );
}
