import { Check, Lock, Plus, X } from "lucide-react";
import { useState } from "react";
import { useT } from "../i18n";
import { act } from "../lib/actions";
import type { Poll } from "../lib/types";
import { useCan, useIsMod, useRoom } from "../store/room";

export default function Polls() {
  const t = useT();
  const polls = useRoom((s) => s.polls);
  const canChat = useCan("chat");
  const [creating, setCreating] = useState(false);
  const sorted = [...polls].sort((a, b) => Number(a.closed) - Number(b.closed) || b.createdAt - a.createdAt);

  return (
    <div className="scroll-thin h-full overflow-y-auto p-3">
      {canChat && !creating && (
        <button type="button" className="btn btn-raised w-full" onClick={() => setCreating(true)}>
          <Plus size={16} strokeWidth={1.5} />
          {t.newPoll}
        </button>
      )}
      {creating && <NewPoll onDone={() => setCreating(false)} />}
      {sorted.length === 0 && !creating && <p className="px-2 py-8 text-center text-sm text-fg-3">{t.noPolls}</p>}
      <ul className="mt-3 flex flex-col gap-3">
        {sorted.map((p) => (
          <PollCard key={p.id} poll={p} />
        ))}
      </ul>
    </div>
  );
}

function NewPoll({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  return (
    <form
      className="card p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!question.trim() || filled.length < 2) return;
        setBusy(true);
        const ok = await act("poll:create", { question: question.trim(), options: filled, multi });
        setBusy(false);
        if (ok) onDone();
      }}
    >
      <label className="label" htmlFor="poll-q">{t.question}</label>
      <input id="poll-q" className="field" value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} placeholder={t.questionPlaceholder} autoFocus />
      <div className="mt-3 flex flex-col gap-2">
        {options.map((o, i) => (
          <div key={i} className="flex gap-2">
            <input
              className="field"
              value={o}
              maxLength={100}
              aria-label={t.option(i + 1)}
              placeholder={t.option(i + 1)}
              onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {options.length > 2 && (
              <button type="button" className="btn btn-ghost btn-icon" aria-label={t.remove} onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                <X size={16} strokeWidth={1.5} />
              </button>
            )}
          </div>
        ))}
      </div>
      {options.length < 8 && (
        <button type="button" className="btn btn-ghost btn-sm mt-2 -ml-2" onClick={() => setOptions([...options, ""])}>
          <Plus size={14} strokeWidth={1.5} />
          {t.addOption}
        </button>
      )}
      <label className="mt-3 flex items-center gap-3 text-sm">
        <input type="checkbox" className="switch" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
        {t.multiChoice}
      </label>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>{t.cancel}</button>
        <button type="submit" className="btn btn-light btn-sm" disabled={busy || !question.trim() || filled.length < 2}>{t.createPoll}</button>
      </div>
    </form>
  );
}

function PollCard({ poll }: { poll: Poll }) {
  const t = useT();
  const me = useRoom((s) => s.me);
  const isMod = useIsMod();
  const total = poll.options.reduce((s, o) => s + o.votes.length, 0);
  const mine = poll.options.filter((o) => o.votes.includes(me)).map((o) => o.id);
  const top = Math.max(0, ...poll.options.map((o) => o.votes.length));

  const vote = (id: string) => {
    if (poll.closed) return;
    const next = poll.multi ? (mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id]) : mine[0] === id ? [] : [id];
    void act("poll:vote", { id: poll.id, options: next });
  };

  return (
    <li className="card p-4">
      <p className="text-xs text-fg-3">{t.pollBy(poll.createdByName)}</p>
      <h3 className="mt-1 text-md font-medium">{poll.question}</h3>
      <div className="mt-3 flex flex-col gap-1.5" role={poll.multi ? "group" : "radiogroup"} aria-label={poll.question}>
        {poll.options.map((o) => {
          const n = o.votes.length;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const chosen = mine.includes(o.id);
          const lead = poll.closed && n === top && n > 0;
          return (
            <button
              key={o.id}
              type="button"
              role={poll.multi ? "checkbox" : "radio"}
              aria-checked={chosen}
              disabled={poll.closed}
              onClick={() => vote(o.id)}
              className={`poll-option ${chosen ? "poll-option-chosen" : ""}`}
            >
              <span className="poll-bar" style={{ "--p": pct / 100, opacity: lead || chosen ? 1 : 0.55 } as React.CSSProperties} aria-hidden="true" />
              <span className="relative flex min-w-0 flex-1 items-center gap-2">
                {chosen && <Check size={14} strokeWidth={2} className="shrink-0 text-accent" />}
                <span className="truncate">{o.text}</span>
              </span>
              <span className="tnum relative shrink-0 text-sm text-fg-2">{pct}%</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-fg-3">
        <span className="tnum">{t.votes(total)}</span>
        {poll.multi && <span>{t.multiChoice}</span>}
        {poll.closed ? (
          <span className="ml-auto flex items-center gap-1">
            <Lock size={12} strokeWidth={1.5} />
            {t.pollClosed}
          </span>
        ) : (
          (poll.createdBy === me || isMod) && (
            <button type="button" className="btn btn-ghost btn-sm -my-1 -mr-2 ml-auto" onClick={() => void act("poll:close", { id: poll.id })}>
              {t.closePoll}
            </button>
          )
        )}
      </div>
    </li>
  );
}
