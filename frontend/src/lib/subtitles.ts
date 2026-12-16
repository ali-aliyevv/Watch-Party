import type { Cue } from "./types";

const stamp = (s: string) => {
  const m = s.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
  if (!m) return NaN;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
};

/** Parses SRT or WebVTT into plain-text cues. Markup is stripped, line breaks kept. */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/\r/g, "").replace(/^﻿/, "").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->");
    const s = stamp(a);
    const e = stamp(b);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const t = lines
      .slice(i + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .trim();
    if (t) cues.push({ s: Math.round(s * 1000) / 1000, e: Math.round(e * 1000) / 1000, t: t.slice(0, 500) });
  }
  return cues.sort((x, y) => x.s - y.s).slice(0, 6000);
}

/** The cue on screen at time t (binary search over start times). */
export function cueAt(cues: Cue[], t: number): Cue | null {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].s <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  for (let i = found; i >= 0 && i > found - 4; i--) if (cues[i].e > t) return cues[i];
  return null;
}

/** Reads a subtitle file, trying UTF-8 first and the Windows codepages Azerbaijani, Turkish and Russian files often use. */
export async function readSubtitleFile(file: File): Promise<Cue[]> {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("�")) {
    for (const enc of ["windows-1254", "windows-1251", "windows-1252"]) {
      const alt = new TextDecoder(enc).decode(buf);
      if (!alt.includes("�")) {
        text = alt;
        break;
      }
    }
  }
  return parseSubtitles(text);
}
