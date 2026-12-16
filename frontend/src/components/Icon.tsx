import type { ReactNode } from "react";
import type { ReactionId } from "../lib/types";

/* Reactions, drawn on lucide's grid (24px, round ends) so they sit with the rest of the icons. */
const REACTION_PATHS: Record<ReactionId, ReactNode> = {
  heart: <path d="M12 20.5s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z" />,
  laugh: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8 10.5 9.5 9l1.5 1.5M13 10.5 14.5 9l1.5 1.5" />
      <path d="M7.75 13.5h8.5a4.25 4.25 0 0 1-8.5 0Z" />
    </>
  ),
  wow: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="12" cy="15.25" r="2" />
    </>
  ),
  sad: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none" />
      <path d="M8.75 16.75a4 4 0 0 1 6.5 0" />
      <path d="M15.75 12.25c-.6.9-1 1.55-1 2.1a1 1 0 0 0 2 0c0-.55-.4-1.2-1-2.1Z" />
    </>
  ),
  fire: (
    <>
      <path d="M12 21a6 6 0 0 1-6-6c0-2.5 1.5-4.4 3-6 .3 1.6 1.1 2.7 2.2 3.3-.4-2.9.9-5.6 3.3-7.8.2 2.8 1.5 4.6 2.7 6.2A7.3 7.3 0 0 1 18 15a6 6 0 0 1-6 6Z" />
      <path d="M12 21a2.5 2.5 0 0 1-2.5-2.5c0-1.5 1.2-2.4 2.5-3.8 1.3 1.4 2.5 2.3 2.5 3.8A2.5 2.5 0 0 1 12 21Z" />
    </>
  ),
  clap: (
    <>
      <rect x="6.25" y="8" width="5.5" height="12" rx="2.75" transform="rotate(-16 9 14)" />
      <rect x="12.25" y="8" width="5.5" height="12" rx="2.75" transform="rotate(16 15 14)" />
      <path d="M12 2.75v2.5M8.25 3.75l1.1 2M15.75 3.75l-1.1 2" />
    </>
  ),
  popcorn: (
    <>
      <path d="M5.5 10.5h13l-1.6 9.7a1 1 0 0 1-1 .8H8.1a1 1 0 0 1-1-.8Z" />
      <path d="M10 10.5l.4 10.5M14 10.5l-.4 10.5" />
      <path d="M6.6 10.5a2.4 2.4 0 0 1 1.9-3.9 3 3 0 0 1 5.3-1.3 2.5 2.5 0 0 1 3.9 2.1 2 2 0 0 1-.3 3.1" />
    </>
  ),
  scared: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="9.75" r="1.35" />
      <circle cx="15" cy="9.75" r="1.35" />
      <path d="M8.25 16c.62-.7 1.25-.7 1.87 0s1.25.7 1.88 0 1.25-.7 1.87 0 1.25.7 1.88 0" />
    </>
  ),
};

export const REACTIONS: ReactionId[] = ["heart", "laugh", "wow", "sad", "fire", "clap", "popcorn", "scared"];

export function ReactionIcon({ r, size = 20 }: { r: ReactionId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {REACTION_PATHS[r]}
    </svg>
  );
}

/** The mark: a screen and the row of seats in front of it. */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">
      <rect x="2.5" y="3" width="19" height="11.5" rx="2.25" />
      <path d="M4.5 21v-1.9a2 2 0 0 1 4 0V21Zm5.5 0v-1.9a2 2 0 0 1 4 0V21Zm5.5 0v-1.9a2 2 0 0 1 4 0V21Z" />
    </svg>
  );
}
