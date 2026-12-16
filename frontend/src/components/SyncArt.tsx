import { Link2, Play } from "lucide-react";
import { useT } from "../i18n";
import { useProfile } from "../store/profile";
import Seat from "./Seat";

const css = (v: Record<string, string | number>) => v as React.CSSProperties;

/** One screen, one row of seats: the film plays in the room's own player. */
export function HereArt() {
  const name = useProfile((s) => s.name);
  const hue = useProfile((s) => s.hue);
  const hues = [205, 145, hue, 330, 70];
  return (
    <div className="flex w-full max-w-[280px] flex-col items-center gap-5" aria-hidden="true">
      <div className="mini-screen lit-screen w-full">
        <span className="mini-play">
          <Play size={11} strokeWidth={0} fill="currentColor" className="translate-x-px" />
        </span>
        <span className="mini-bar" style={css({ "--p": "38%" })} />
      </div>
      <div className="flex items-end gap-3">
        {hues.map((h, i) => (
          <span key={i} style={{ transform: `translateY(${-Math.round(((i - 2) / 2) ** 2 * 6)}px)` }}>
            {i === 2 ? <Seat name={name || "?"} hue={h} size={26} /> : <span className="seat" style={css({ "--size": "26px", "--h": h })} />}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Two homes, two screens, the same second: what the extension does. */
export function SyncArt({ large = false }: { large?: boolean }) {
  const t = useT();
  const name = useProfile((s) => s.name);
  const hue = useProfile((s) => s.hue);
  const screen = (
    <div className="mini-screen w-full">
      <div className="mini-frame" />
      <span className="mini-time">1:12:40</span>
      <span className="mini-bar" style={css({ "--p": "62%" })} />
    </div>
  );
  const who = (label: string, seatName: string, h: number) => (
    <p className="flex items-center justify-center gap-2 text-xs text-fg-2">
      <Seat name={seatName} hue={h} size={20} />
      {label}
    </p>
  );
  return (
    <div
      className={`grid w-full items-center gap-y-3 ${large ? "max-w-[540px] grid-cols-[minmax(0,1fr)_76px_minmax(0,1fr)]" : "max-w-[420px] grid-cols-[minmax(0,1fr)_60px_minmax(0,1fr)]"}`}
      aria-hidden="true"
    >
      {screen}
      <div className="flex items-center">
        <span className="sync-wire" />
        <span className="sync-link">
          <Link2 size={15} strokeWidth={1.75} />
        </span>
        <span className="sync-wire" />
      </div>
      {screen}
      {who(t.wayYou, name || "?", hue)}
      <span />
      {who(t.wayFriend, "D", (hue + 150) % 360)}
    </div>
  );
}
