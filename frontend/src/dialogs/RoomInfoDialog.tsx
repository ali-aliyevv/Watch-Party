import { useEffect, useMemo, useState } from "react";
import Dialog from "../components/Dialog";
import { ReactionIcon } from "../components/Icon";
import { useLang, useT } from "../i18n";
import { fmtDate, fmtDuration, fmtNumber, fmtTime } from "../lib/format";
import { request } from "../lib/socket";
import type { ReactionId, Stats } from "../lib/types";
import { useCan, useRoom } from "../store/room";
import { useUi } from "../store/ui";
import { playback } from "../stage/control";

export default function RoomInfoDialog() {
  const t = useT();
  const lang = useLang();
  const open = useUi((s) => s.dialog === "info");
  const close = () => useUi.getState().open(null);
  const settings = useRoom((s) => s.settings);
  const createdAt = useRoom((s) => s.createdAt);
  const marks = useRoom((s) => s.marks);
  const media = useRoom((s) => s.playback?.media ?? null);
  const canPlayback = useCan("playback");
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (!open) return;
    setStats(useRoom.getState().stats);
    void request<{ stats: Stats }>("room:info")
      .then((r) => setStats(r.stats))
      .catch(() => {});
  }, [open]);

  /* the ten seconds of this film that got the most reactions, wherever they start */
  const top = useMemo(() => {
    if (marks.length < 3) return null;
    const sorted = [...marks].sort((a, b) => a.t - b.t);
    let from = 0;
    let to = 0;
    for (let i = 0, j = 0; i < sorted.length; i++) {
      while (j < sorted.length && sorted[j].t - sorted[i].t <= 10) j++;
      if (j - i > to - from) [from, to] = [i, j];
    }
    const by: Partial<Record<ReactionId, number>> = {};
    for (const m of sorted.slice(from, to)) by[m.r] = (by[m.r] ?? 0) + 1;
    const r = (Object.entries(by) as [ReactionId, number][]).sort((a, c) => c[1] - a[1])[0][0];
    return { t: Math.floor(sorted[from].t), n: to - from, r };
  }, [marks]);

  const cells: [string, string][] = stats
    ? [
        [t.watchedTogether, fmtDuration(stats.watchedSeconds, lang)],
        [t.videosPlayed, fmtNumber(stats.played, lang)],
        [t.messagesSent, fmtNumber(stats.messages, lang)],
        [t.reactionsSent, fmtNumber(stats.reactions, lang)],
        [t.peakViewers, fmtNumber(stats.peak, lang)],
        [t.createdAt, fmtDate(createdAt, lang, true)],
      ]
    : [];

  return (
    <Dialog open={open} title={settings?.name || t.untitledRoom} onClose={close}>
      {settings?.description && <p className="mb-5 text-fg-2">{settings.description}</p>}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line">
        {cells.map(([label, value]) => (
          <div key={label} className="bg-panel p-4">
            <dt className="text-sm text-fg-3">{label}</dt>
            <dd className="tnum m-0 mt-1 text-xl">{value}</dd>
          </div>
        ))}
      </dl>
      {top && media && (
        <div className="mt-5 flex items-center gap-4 rounded-lg border border-line p-4">
          <span className="reaction-chip shrink-0">
            <ReactionIcon r={top.r} size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-fg-3">{t.topMoment}</p>
            <p className="mt-0.5">
              <span className="tnum">{fmtTime(top.t)}</span>
              <span className="ml-2 text-fg-2">{t.reactionsAt(top.n)}</span>
            </p>
          </div>
          {canPlayback && !media.live && (
            <button
              type="button"
              className="btn btn-sm btn-raised"
              onClick={() => {
                // a few seconds early, so the jump lands on what made the room react
                void playback.seek(Math.max(0, top.t - 3));
                close();
              }}
            >
              {t.jumpTo(fmtTime(top.t))}
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}
