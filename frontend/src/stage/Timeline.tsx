import { memo, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { clamp, fmtTime } from "../lib/format";
import type { Mark, Moment } from "../lib/types";

interface Props {
  time: number;
  duration: number;
  canSeek: boolean;
  onSeek: (t: number) => void;
  marks: Mark[];
  moments: Moment[];
}

const BINS = 120;

/** Where the room reacted, as a soft ridge above the track. */
function heatPath(marks: Mark[], duration: number): string | null {
  if (duration <= 0 || marks.length < 3) return null;
  const bins = new Array<number>(BINS).fill(0);
  for (const m of marks) bins[clamp(Math.floor((m.t / duration) * BINS), 0, BINS - 1)] += 1;
  const k = [1, 3, 5, 3, 1];
  const smooth = bins.map((_, i) => k.reduce((s, w, j) => s + w * (bins[i + j - 2] ?? 0), 0));
  const max = Math.max(...smooth);
  if (max === 0) return null;
  const step = 1000 / (BINS - 1);
  const pts = smooth.map((v, i) => `${(i * step).toFixed(1)},${(100 - (v / max) * 96).toFixed(1)}`);
  return `M0,100 L${pts.join(" L")} L1000,100 Z`;
}

function Timeline({ time, duration, canSeek, onSeek, marks, moments }: Props) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const heat = useMemo(() => heatPath(marks, duration), [marks, duration]);
  const frac = duration > 0 ? clamp(drag ?? time / duration, 0, 1) : 0;

  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return clamp((clientX - r.left) / r.width, 0, 1);
  };
  // a click close to a moment lands exactly on it
  const snap = (f: number) => {
    const near = moments.find((m) => Math.abs(m.t / duration - f) < 0.008);
    return near ? near.t / duration : f;
  };
  const hoverMoment = hover !== null ? moments.find((m) => Math.abs(m.t / duration - hover) < 0.008) : undefined;

  return (
    <div
      ref={ref}
      className="timeline"
      role="slider"
      tabIndex={canSeek ? 0 : -1}
      aria-label={t.sc_seek5}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={`${fmtTime(time)} / ${fmtTime(duration)}`}
      aria-disabled={!canSeek}
      onPointerMove={(e) => {
        const f = at(e.clientX);
        setHover(f);
        if (drag !== null) setDrag(f);
      }}
      onPointerLeave={() => setHover(null)}
      onPointerDown={(e) => {
        if (!canSeek || duration <= 0) return;
        ref.current!.setPointerCapture(e.pointerId);
        setDrag(at(e.clientX));
      }}
      onPointerUp={(e) => {
        if (drag === null) return;
        setDrag(null);
        onSeek(snap(at(e.clientX)) * duration);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (!canSeek) return;
        const map: Record<string, number> = { ArrowLeft: time - 5, ArrowRight: time + 5, PageDown: time - 30, PageUp: time + 30, Home: 0, End: duration - 1 };
        if (e.key in map) {
          e.preventDefault();
          e.stopPropagation();
          onSeek(clamp(map[e.key], 0, duration));
        }
      }}
    >
      {heat && (
        <svg className="timeline-heat" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={heat} fill="currentColor" />
        </svg>
      )}
      <div className="timeline-track">
        <div className="timeline-fill" style={{ width: `${frac * 100}%` }} />
      </div>
      {duration > 0 &&
        moments.map((m) => <span key={m.id} className="timeline-moment" style={{ left: `${(m.t / duration) * 100}%` }} aria-hidden="true" />)}
      <div className="timeline-thumb" style={{ left: `${frac * 100}%` }} />
      {hover !== null && duration > 0 && (
        <div className="timeline-tip" style={{ left: `${clamp(hover, 0.04, 0.96) * 100}%` }}>
          <span className="tnum">{fmtTime(hoverMoment ? hoverMoment.t : hover * duration)}</span>
          {hoverMoment && (
            <span className="block max-w-56 truncate text-fg-2">
              {hoverMoment.name}
              {hoverMoment.note ? `: ${hoverMoment.note}` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(Timeline);
