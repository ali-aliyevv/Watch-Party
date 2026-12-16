import type { MediaKind, MediaRef } from "./types.js";

export type Parsed =
  | { type: "media"; kind: MediaKind; src: string; canonical: string; live?: boolean }
  | { type: "playlist"; list: string };

export class MediaError extends Error {
  constructor(public code: "unsupported" | "not-found" | "private" | "playlist", public data?: Record<string, string>) {
    super(code);
  }
}

const FILE_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov|mkv|mp3|m4a|aac|wav|flac|opus|m3u8)$/i;
const TWITCH_RESERVED = new Set(["directory", "videos", "settings", "p", "search", "downloads", "jobs", "turbo", "store", "subscriptions", "inventory", "wallet", "friends"]);
const validYt = (id: string) => /^[\w-]{11}$/.test(id);
const yt = (id: string): Parsed => ({ type: "media", kind: "youtube", src: id, canonical: `https://www.youtube.com/watch?v=${id}` });

/** Turns whatever a person pastes into a media reference, or null when no player can take it. */
export function parseInput(raw: string): Parsed | null {
  const s = raw.trim();
  if (validYt(s)) return yt(s);
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");

  if (host === "youtu.be") {
    const id = u.pathname.slice(1, 12);
    return validYt(id) ? yt(id) : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = u.searchParams.get("v")?.slice(0, 11);
    if (v && validYt(v)) return yt(v);
    const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
    if (m) return yt(m[1]);
    const list = u.searchParams.get("list");
    if (list && /^[\w-]{10,64}$/.test(list)) return { type: "playlist", list };
    return null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = u.pathname.match(/(?:^|\/)(\d{6,12})(?:\/([0-9a-f]{6,20}))?\/?$/);
    if (!m) return null;
    const hash = m[2] ?? u.searchParams.get("h") ?? "";
    return {
      type: "media",
      kind: "vimeo",
      src: hash ? `${m[1]}:${hash}` : m[1],
      canonical: `https://vimeo.com/${m[1]}${hash ? `/${hash}` : ""}`,
    };
  }
  if (host === "twitch.tv" || host === "player.twitch.tv") {
    const vod = u.pathname.match(/^\/videos\/(\d+)/)?.[1] ?? u.searchParams.get("video")?.replace(/^v/, "");
    if (vod && /^\d+$/.test(vod)) return { type: "media", kind: "twitch", src: `v${vod}`, canonical: `https://www.twitch.tv/videos/${vod}` };
    const channel = u.pathname.match(/^\/([a-zA-Z0-9_]{3,25})\/?$/)?.[1] ?? u.searchParams.get("channel") ?? "";
    if (/^[a-zA-Z0-9_]{3,25}$/.test(channel) && !TWITCH_RESERVED.has(channel.toLowerCase())) {
      const c = channel.toLowerCase();
      return { type: "media", kind: "twitch", src: `c${c}`, canonical: `https://www.twitch.tv/${c}`, live: true };
    }
    return null;
  }
  if (host === "soundcloud.com") {
    if (u.pathname.split("/").filter(Boolean).length < 2) return null;
    const canonical = `https://soundcloud.com${u.pathname.replace(/\/$/, "")}`;
    return { type: "media", kind: "soundcloud", src: canonical, canonical };
  }
  if (host === "netflix.com" || host.endsWith(".netflix.com")) {
    // /watch/80057281, /title/80057281, /az-en/title/80057281, /browse?jbv=80057281
    const id = u.pathname.match(/\/(?:watch|title)\/(\d{5,10})(?:\/|$)/)?.[1] ?? u.searchParams.get("jbv")?.match(/^\d{5,10}$/)?.[0];
    if (!id) return null;
    return { type: "media", kind: "netflix", src: id, canonical: `https://www.netflix.com/watch/${id}` };
  }
  if (FILE_EXT.test(u.pathname)) return { type: "media", kind: "file", src: u.toString(), canonical: u.toString() };
  // any other page: each person opens it in their own browser and the extension keeps the video on it in step
  if (u.hostname.includes(".") && !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) {
    u.hash = "";
    return { type: "media", kind: "web", src: u.toString(), canonical: u.toString() };
  }
  return null;
}

/** "www.disneyplus.com" → "disneyplus.com": a readable name for a page until its own title is known. */
export const siteName = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Title and poster of a Netflix title from its public page. Episode ids have no page: then the room falls back to "Netflix". */
async function netflixMeta(id: string): Promise<{ title?: string; thumb?: string }> {
  const r = await fetch(`https://www.netflix.com/title/${id}`, {
    signal: AbortSignal.timeout(4500),
    headers: { accept: "text/html", "accept-language": "en", "user-agent": "Mozilla/5.0 (compatible; WatchParty/1.0)" },
  });
  if (!r.ok) return {};
  const html = (await r.text()).slice(0, 400_000);
  const meta = (prop: string) =>
    html.match(new RegExp(`<meta[^>]+property="og:${prop}"[^>]+content="([^"]*)"`, "i"))?.[1] ??
    html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+property="og:${prop}"`, "i"))?.[1];
  const raw = meta("title");
  const title = raw
    ? decodeEntities(raw).replace(/\s*[|–-]\s*Netflix.*$/i, "").replace(/^(Watch|İzlə|İzle|Смотреть)\s+/i, "").trim()
    : undefined;
  const thumb = meta("image");
  return { title: title || undefined, thumb: thumb && /^https:\/\//.test(thumb) ? decodeEntities(thumb) : undefined };
}

function fallbackTitle(p: Extract<Parsed, { type: "media" }>): string {
  switch (p.kind) {
    case "twitch":
      return p.src.startsWith("c") ? p.src.slice(1) : `Twitch ${p.src.slice(1)}`;
    case "file": {
      const last = new URL(p.src).pathname.split("/").filter(Boolean).pop() ?? p.src;
      try {
        return decodeURIComponent(last);
      } catch {
        return last;
      }
    }
    case "netflix":
      return "Netflix";
    case "web":
      return siteName(p.src);
    default:
      return p.canonical;
  }
}

const cache = new Map<string, MediaRef>();

async function oembed(url: string): Promise<Record<string, unknown> | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
  if (r.status === 400 || r.status === 404) throw new MediaError("not-found");
  if (r.status === 401 || r.status === 403) throw new MediaError("private");
  if (!r.ok) return null;
  return (await r.json()) as Record<string, unknown>;
}

/** Fetches a title and a picture for the reference. Network trouble keeps the fallback title. */
export async function resolveMedia(p: Extract<Parsed, { type: "media" }>): Promise<MediaRef> {
  const key = `${p.kind}:${p.src}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const ref: MediaRef = { kind: p.kind, src: p.src, title: fallbackTitle(p), thumb: null, duration: null, live: !!p.live };
  try {
    if (p.kind === "youtube") {
      ref.thumb = `https://i.ytimg.com/vi/${p.src}/hqdefault.jpg`;
      const j = await oembed(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(p.canonical)}`);
      if (j?.title) ref.title = String(j.title);
    } else if (p.kind === "vimeo") {
      const j = await oembed(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(p.canonical)}`);
      if (j?.title) ref.title = String(j.title);
      if (typeof j?.thumbnail_url === "string") ref.thumb = j.thumbnail_url;
      if (typeof j?.duration === "number") ref.duration = j.duration;
    } else if (p.kind === "soundcloud") {
      const j = await oembed(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(p.canonical)}`);
      if (j?.title) ref.title = String(j.title);
      if (typeof j?.thumbnail_url === "string") ref.thumb = j.thumbnail_url;
    } else if (p.kind === "netflix") {
      // best effort: a page we cannot read keeps "Netflix", and the extension names the film once it plays
      const m = await netflixMeta(p.src).catch(() => ({}) as { title?: string; thumb?: string });
      if (m.title) ref.title = m.title;
      if (m.thumb) ref.thumb = m.thumb;
    }
    // web pages are never fetched by the server: any address could point inside its network
  } catch (err) {
    if (err instanceof MediaError) throw err;
  }
  ref.title = ref.title.slice(0, 200);
  cache.set(key, ref);
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return ref;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'" };
const decodeEntities = (s: string) => s.replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (e.startsWith("#") ? String.fromCodePoint(Number(e.slice(1))) : m));

export interface SearchResult { kind: "youtube"; src: string; title: string; thumb: string | null; channel: string }

/** YouTube search through the Data API. Only available when YOUTUBE_API_KEY is set. */
export async function searchYouTube(q: string, key: string): Promise<SearchResult[]> {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({ part: "snippet", type: "video", maxResults: "12", videoEmbeddable: "true", q, key }).toString();
  const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`search ${r.status}`);
  const j = (await r.json()) as { items?: { id: { videoId: string }; snippet: { title: string; channelTitle: string; thumbnails?: { medium?: { url: string } } } }[] };
  return (j.items ?? []).map((it) => ({
    kind: "youtube" as const,
    src: it.id.videoId,
    title: decodeEntities(it.snippet.title),
    thumb: it.snippet.thumbnails?.medium?.url ?? null,
    channel: decodeEntities(it.snippet.channelTitle),
  }));
}
