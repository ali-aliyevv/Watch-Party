import { useEffect } from "react";
import { useProfile, type Lang } from "../store/profile";
import { az, type Dict } from "./az";
import { en } from "./en";
import { ru } from "./ru";
import { tr } from "./tr";

export const DICTS: Record<Lang, Dict> = { az, en, tr, ru };

export function useT(): Dict {
  const lang = useProfile((s) => s.lang);
  return DICTS[lang];
}

/** For code outside React, like toasts raised from socket events. */
export const getT = (): Dict => DICTS[useProfile.getState().lang];

export function useLang(): Lang {
  return useProfile((s) => s.lang);
}

/** Keeps <html lang> in step with the chosen language. */
export function useDocumentLang() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** An error code from the server, in words. */
export function errorText(t: Dict, code: string): string {
  const key = `err_${code}` as keyof Dict;
  const v = t[key];
  return typeof v === "string" ? v : t.err_server;
}
