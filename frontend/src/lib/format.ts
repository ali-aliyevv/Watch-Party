/** 75 → "1:15", 3725 → "1:02:05". */
export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "12:34" or "1:02:03" in text → seconds. */
export function parseTime(s: string): number | null {
  const parts = s.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

export const TIME_IN_TEXT = /\b(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)\b/g;

export function clockTime(ts: number, lang: string) {
  return new Date(ts).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
}

/*
 * Chrome ships without Azerbaijani date, unit and list data, and falls back to "M12 16", "5 mins" and "A, B and C".
 * Those few pieces are written out here; every other language goes through Intl.
 */
const AZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"];
const AZ_UNITS = { second: "saniyə", minute: "dəqiqə", hour: "saat", day: "gün" } as const;

export function relativeTime(ts: number, lang: string) {
  const diff = (ts - Date.now()) / 1000;
  const abs = Math.abs(diff);
  const [n, u]: [number, keyof typeof AZ_UNITS] =
    abs < 60 ? [Math.round(diff), "second"] : abs < 3600 ? [Math.round(diff / 60), "minute"] : abs < 86400 ? [Math.round(diff / 3600), "hour"] : [Math.round(diff / 86400), "day"];
  if (lang === "az") {
    if (u === "second") return "indicə";
    if (u === "day" && Math.abs(n) === 1) return n < 0 ? "dünən" : "sabah";
    return `${Math.abs(n)} ${AZ_UNITS[u]} ${n < 0 ? "əvvəl" : "sonra"}`;
  }
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(n, u);
}

/** 4500 s → "1 h 15 min" in the reader's language. */
export function fmtDuration(sec: number, lang: string) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const unit = (n: number, u: "hour" | "minute") =>
    lang === "az" ? `${n} ${u === "hour" ? "saat" : "dəq"}` : new Intl.NumberFormat(lang, { style: "unit", unit: u, unitDisplay: "short" }).format(n);
  if (h === 0) return unit(m, "minute");
  return m ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
}

/** "16 December, 03:20": the day, the month in words and, if asked, the time. */
export function fmtDate(ts: number, lang: string, withTime = false) {
  const d = new Date(ts);
  if (lang === "az") {
    const day = `${d.getDate()} ${AZ_MONTHS[d.getMonth()]}`;
    return withTime ? `${day}, ${clockTime(ts, lang)}` : day;
  }
  return d.toLocaleDateString(lang, withTime ? { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "long" });
}

/** ["A", "B", "C"] → "A, B and C" in the reader's language. */
export function fmtList(items: string[], lang: string) {
  if (lang === "az") return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} və ${items[items.length - 1]}`;
  return new Intl.ListFormat(lang, { type: "conjunction" }).format(items);
}

/** Azerbaijani writes 12.345,6 like Turkish, whose data Chrome does ship. */
export const fmtNumber = (n: number, lang: string) => new Intl.NumberFormat(lang === "az" ? "tr" : lang).format(n);

export const fmtBytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Identity colour of a person, as CSS for a seat, its letter and a name. */
export const seatStyle = (hue: number) => ({ "--h": hue }) as React.CSSProperties;
