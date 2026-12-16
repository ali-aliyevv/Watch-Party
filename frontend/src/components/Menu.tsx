import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  /** Renders the button; spread `props` onto it. */
  trigger: (props: { popoverTarget: string; ref: React.Ref<HTMLButtonElement>; "aria-haspopup": "menu" }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end" | "center";
  placement?: "top" | "bottom";
  label: string;
  className?: string;
}

/**
 * A popover menu on the Popover API: light dismiss, Escape and the top layer (so it also works in fullscreen).
 * Placed next to its button by hand, flipping when there is no room.
 */
export default function Menu({ trigger, children, align = "end", placement = "bottom", label, className = "" }: Props) {
  const id = useId();
  const pop = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  const place = useCallback(() => {
    const p = pop.current;
    const b = btn.current;
    if (!p || !b) return;
    const r = b.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const gap = 8;
    let top = placement === "bottom" ? r.bottom + gap : r.top - h - gap;
    if (placement === "bottom" && top + h > innerHeight - 8) top = r.top - h - gap;
    if (placement === "top" && top < 8) top = r.bottom + gap;
    let left = align === "end" ? r.right - w : align === "start" ? r.left : r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    top = Math.max(8, Math.min(top, innerHeight - h - 8));
    p.style.top = `${top}px`;
    p.style.left = `${left}px`;
  }, [align, placement]);

  useEffect(() => {
    const p = pop.current;
    if (!p) return;
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === "open") {
        place();
        p.querySelector<HTMLElement>("[role^=menuitem]:not(:disabled), button:not(:disabled), input")?.focus();
      }
    };
    p.addEventListener("toggle", onToggle);
    return () => p.removeEventListener("toggle", onToggle);
  }, [place]);

  const close = useCallback(() => {
    try {
      pop.current?.hidePopover();
    } catch {
      /* already closed */
    }
  }, []);

  return (
    <>
      {trigger({ popoverTarget: id, ref: btn, "aria-haspopup": "menu" })}
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className={`menu ${className}`}
        style={{ position: "fixed", inset: "auto", margin: 0 }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const items = [...(pop.current?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? [])];
          const i = items.indexOf(document.activeElement as HTMLElement);
          const next = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
          next?.focus();
          e.preventDefault();
        }}
      >
        {children(close)}
      </div>
    </>
  );
}
