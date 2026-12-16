import { CircleCheck, TriangleExclamationPoint } from "lucide-react";
import { useEffect, useRef } from "react";
import { useUi } from "../store/ui";

/** Toasts live in a manual popover, so they stay visible above a fullscreen screen. */
export default function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = () => {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        if (useUi.getState().toasts.length) el.showPopover();
      } catch {
        /* popover unsupported: the element stays in the page flow */
      }
    };
    show();
    document.addEventListener("fullscreenchange", show);
    return () => document.removeEventListener("fullscreenchange", show);
  }, [toasts.length]);

  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-16 m-0 flex w-full flex-col items-center gap-2 border-0 bg-transparent p-0"
      style={{ inset: "64px 0 auto 0" }}
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className="rise pointer-events-auto flex max-w-[min(480px,calc(100vw-24px))] items-center gap-3 rounded-lg border border-line-2 bg-raised px-4 py-3 text-left text-base shadow-pop"
        >
          {t.tone === "error" ? (
            <TriangleExclamationPoint size={18} strokeWidth={1.5} className="shrink-0 text-danger" />
          ) : (
            <CircleCheck size={18} strokeWidth={1.5} className="shrink-0 text-fg-2" />
          )}
          <span>{t.text}</span>
        </button>
      ))}
    </div>
  );
}
