import { Check, Copy, Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { encode } from "uqr";
import Dialog from "../components/Dialog";
import { useT } from "../i18n";
import { useRoom } from "../store/room";
import { useUi } from "../store/ui";

function Qr({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 0 });
    let d = "";
    qr.data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x},${y}h1v1h-1z`)));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={112} height={112} shapeRendering="crispEdges" role="img" aria-label="QR">
      <path d={path} fill="currentColor" />
    </svg>
  );
}

/** The invitation is a ticket: the room's name, its link, and a stub with the code and a QR for phones. */
export default function InviteDialog() {
  const t = useT();
  const open = useUi((s) => s.dialog === "invite");
  const close = () => useUi.getState().open(null);
  const id = useRoom((s) => s.id);
  const name = useRoom((s) => s.settings?.name) || t.untitledRoom;
  const media = useRoom((s) => s.playback?.media ?? null);
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/room/${id}`;
  const canShare = typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = Object.assign(document.createElement("textarea"), { value: url });
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Dialog open={open} title={t.inviteTitle} onClose={close}>
      <p className="text-fg-2">{t.inviteText}</p>
      <div className="ticket mt-5">
        <div className="min-w-0 p-5">
          <p className="text-xs text-light-fg/60">{t.ticket}</p>
          <p className="display mt-1 truncate text-2xl">{name}</p>
          {media && <p className="mt-1 truncate text-sm text-light-fg/70">{media.title}</p>}
          <p className="mt-4 text-xs text-light-fg/60">{t.admitsAll}</p>
          <p className="mt-1 truncate text-sm font-medium">{url.replace(/^https?:\/\//, "")}</p>
        </div>
        <div className="ticket-stub flex flex-col items-center justify-center gap-2">
          <Qr text={url} />
          <p className="tnum text-sm font-medium tracking-normal">{id}</p>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <label className="visually-hidden" htmlFor="invite-url">{t.roomCode}</label>
        <input id="invite-url" className="field" readOnly value={url} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-light" onClick={() => void copy()}>
          {copied ? <Check size={16} strokeWidth={1.5} /> : <Copy size={16} strokeWidth={1.5} />}
          {copied ? t.copied : t.copy}
        </button>
        {canShare && (
          <button
            type="button"
            className="btn btn-raised btn-icon"
            aria-label={t.share}
            title={t.share}
            onClick={() => void navigator.share({ title: name, text: t.inviteText, url }).catch(() => {})}
          >
            <Share2 size={16} strokeWidth={1.5} />
          </button>
        )}
      </div>
    </Dialog>
  );
}
