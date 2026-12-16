import { CircleCheck, TriangleExclamationPoint } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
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
        if (!useUi.getState().toasts.length) return;
        // opening it again puts it on top of whatever entered the top layer since (a dialog, fullscreen)
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch {
        /* popover unsupported: the element stays in the page flow */
      }
    };
    show();
    document.addEventListener("fullscreenchange", show);
    return () => document.removeEventListener("fullscreenchange", show);
  }, [toasts.length]);

  // the popover closes once the last toast has finished leaving
  const hide = () => {
    try {
      const el = ref.current;
      if (el && !useUi.getState().toasts.length && el.matches(":popover-open")) el.hidePopover();
    } catch {
      /* popover unsupported */
    }
  };

  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-16 m-0 flex w-full flex-col items-center gap-2 border-0 bg-transparent p-0"
      style={{ inset: "64px 0 auto 0" }}
    >
      <AnimatePresence initial={false} onExitComplete={hide}>
        {toasts.map((t) => (
          <m.button
            key={t.id}
            type="button"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.16 } }}
            onClick={() => dismiss(t.id)}
            className="pointer-events-auto flex max-w-[min(480px,calc(100vw-24px))] items-center gap-3 rounded-lg border border-line-2 bg-raised px-4 py-3 text-left text-base shadow-pop"
          >
            {t.tone === "error" ? (
              <TriangleExclamationPoint size={18} strokeWidth={1.5} className="shrink-0 text-danger" />
            ) : (
              <CircleCheck size={18} strokeWidth={1.5} className="shrink-0 text-fg-2" />
            )}
            <span>{t.text}</span>
          </m.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
