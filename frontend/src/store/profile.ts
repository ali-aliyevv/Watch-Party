import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Lang = "az" | "en" | "tr" | "ru";
export const LANGS: Lang[] = ["az", "en", "tr", "ru"];

/** Seat colours: hues picked to stay distinct on the dark auditorium. */
export const HUES = [18, 42, 70, 130, 165, 195, 225, 255, 290, 330];

export interface Prefs {
  volume: number;
  muted: boolean;
  danmaku: boolean;
  ambient: boolean;
  subs: boolean;
  subsSize: "s" | "m" | "l";
  subsDelay: number;
  audioDelay: number;
  duck: boolean;
  theater: boolean;
  notify: boolean;
  personVolume: Record<string, number>;
}

interface ProfileState {
  name: string;
  hue: number;
  lang: Lang;
  prefs: Prefs;
  setProfile: (p: Partial<Pick<ProfileState, "name" | "hue" | "lang">>) => void;
  setPrefs: (p: Partial<Prefs>) => void;
}

function detectLang(): Lang {
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = l.slice(0, 2).toLowerCase() as Lang;
    if (LANGS.includes(base)) return base;
  }
  return "az";
}

export const useProfile = create<ProfileState>()(
  persist(
    (set) => ({
      name: "",
      hue: HUES[Math.floor(Math.random() * HUES.length)],
      lang: detectLang(),
      prefs: {
        volume: 0.9,
        muted: false,
        danmaku: false,
        ambient: true,
        subs: true,
        subsSize: "m",
        subsDelay: 0,
        audioDelay: 0,
        duck: true,
        theater: false,
        notify: false,
        personVolume: {},
      },
      setProfile: (p) => set(p),
      setPrefs: (p) => set((s) => ({ prefs: { ...s.prefs, ...p } })),
    }),
    {
      name: "wp:profile",
      version: 1,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ProfileState>;
        return { ...current, ...p, prefs: { ...current.prefs, ...(p.prefs ?? {}) } };
      },
    },
  ),
);

// carry over the name from the first version of the app
const legacy = localStorage.getItem("wp:name");
if (legacy && !useProfile.getState().name) {
  useProfile.getState().setProfile({ name: legacy });
  localStorage.removeItem("wp:name");
}
