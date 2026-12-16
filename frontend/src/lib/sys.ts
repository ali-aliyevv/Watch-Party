import type { Dict } from "../i18n/az";
import { fmtTime } from "./format";
import type { ChatMessage } from "./types";

/** A system line of the chat, in the reader's language. */
export function sysText(t: Dict, m: ChatMessage): string {
  const s = m.sys;
  if (!s) return m.text;
  const p = s.p ?? {};
  const name = String(p.name ?? "");
  const str = (k: string) => String(p[k] ?? "");
  switch (s.key) {
    case "join": return t.sys_join({ name });
    case "leave": return t.sys_leave({ name });
    case "host": return t.sys_host({ name });
    case "kick": return t.sys_kick({ name });
    case "ban": return t.sys_ban({ name });
    case "added": return p.many ? t.sys_addedMany({ name, title: str("title") }) : t.sys_added({ name, title: str("title") });
    case "now": return t.sys_now({ title: str("title") });
    case "poll": return t.sys_poll({ name, question: str("question") });
    case "moment": return t.sys_moment({ name, time: fmtTime(Number(p.t ?? 0)), note: str("note") });
    case "roll": return t.sys_roll({ name, value: Number(p.value ?? 0), max: Number(p.max ?? 100) });
    case "countdown": return t.sys_countdown({ name, seconds: Number(p.seconds ?? 0) });
    case "share": return t.sys_share({ name });
    case "unshare": return t.sys_unshare();
    case "subtitles": return t.sys_subtitles({ name, file: str("file") });
    case "pin": return t.sys_pin({ name });
    default: return m.text;
  }
}
