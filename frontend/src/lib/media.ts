import { api } from "./socket";
import type { MediaKind } from "./types";

export const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/gi;

export interface Resolved { kind: MediaKind; src: string; title: string; thumb: string | null; live: boolean; duration: number | null }

const cache = new Map<string, Promise<Resolved | null>>();

/** Asks the server whether a link is something the room can play. */
export function resolveLink(url: string): Promise<Resolved | null> {
  let p = cache.get(url);
  if (!p) {
    p = api<Resolved | { playlist: string }>(`/api/resolve?input=${encodeURIComponent(url)}`)
      .then((r) => ("kind" in r ? r : null))
      .catch(() => null);
    cache.set(url, p);
  }
  return p;
}

/** A cheap first look before asking the server, so not every link in chat costs a request. */
export function looksPlayable(url: string) {
  return (
    /(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|soundcloud\.com)\//i.test(url) ||
    /netflix\.com\/(?:[a-z-]+\/)?(?:watch|title)\/\d/i.test(url) ||
    /\.(mp4|m4v|webm|ogv|mov|mkv|mp3|m4a|wav|flac|m3u8)(\?|#|$)/i.test(url)
  );
}

/** Films that play on their own site in each person's browser, kept in step by the extension. */
export const isRemote = (kind: MediaKind) => kind === "netflix" || kind === "web";

/** Where a remote film opens. */
export const remoteUrl = (m: { kind: MediaKind; src: string }) => (m.kind === "netflix" ? `https://www.netflix.com/watch/${m.src}` : m.src);

/** "https://www.disneyplus.com/..." → "disneyplus.com". */
export function siteOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const isAudioUrl = (src: string) => /\.(mp3|m4a|aac|wav|flac|opus|ogg)(\?|#|$)/i.test(src);
export const isHls = (src: string) => /\.m3u8(\?|#|$)/i.test(src);

/** A 16:9 picture for a film, if the source has one. */
export function thumbOf(m: { kind: MediaKind; src: string; thumb: string | null }) {
  if (m.thumb) return m.thumb;
  if (m.kind === "youtube") return `https://i.ytimg.com/vi/${m.src}/hqdefault.jpg`;
  return null;
}
