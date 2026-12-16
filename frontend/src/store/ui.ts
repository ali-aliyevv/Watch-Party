import { create } from "zustand";

export type Tab = "chat" | "queue" | "polls" | "people";
export type DialogName = "invite" | "settings" | "profile" | "shortcuts" | "info" | null;

interface Toast { id: number; text: string; tone: "info" | "error" }

interface UiState {
  toasts: Toast[];
  dialog: DialogName;
  tab: Tab;
  unread: number;
  composerFocus: number;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismiss: (id: number) => void;
  open: (d: DialogName) => void;
  setTab: (t: Tab) => void;
  setUnread: (n: number | ((n: number) => number)) => void;
  focusComposer: () => void;
}

let seq = 0;

export const useUi = create<UiState>()((set, get) => ({
  toasts: [],
  dialog: null,
  tab: "chat",
  unread: 0,
  composerFocus: 0,
  toast: (text, tone = "info") => {
    const id = ++seq;
    // the same message twice in a row is shown once
    if (get().toasts.some((t) => t.text === text)) return;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => get().dismiss(id), tone === "error" ? 5000 : 3200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  open: (dialog) => set({ dialog }),
  setTab: (tab) => set((s) => ({ tab, unread: tab === "chat" ? 0 : s.unread })),
  setUnread: (n) => set((s) => ({ unread: typeof n === "function" ? n(s.unread) : n })),
  focusComposer: () => set((s) => ({ tab: "chat", unread: 0, composerFocus: s.composerFocus + 1 })),
}));

export const toast = (text: string, tone?: Toast["tone"]) => useUi.getState().toast(text, tone);
