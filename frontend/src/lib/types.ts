/* Mirrors backend/src/types.ts: what travels over the wire. */
export type Role = "host" | "cohost" | "member";
export type Level = "everyone" | "cohosts" | "host";
/** netflix and web play on their own site in each person's browser; the WatchParty extension keeps them in step. */
export type MediaKind = "youtube" | "vimeo" | "twitch" | "soundcloud" | "file" | "local" | "screen" | "netflix" | "web";
export type ReactionId = "heart" | "laugh" | "wow" | "sad" | "fire" | "clap" | "popcorn" | "scared";
export type SyncState = "ok" | "buffering" | "stalled" | "idle" | "nofile" | "error" | "noext" | "notab";

export interface RtcState { mic: boolean; cam: boolean; screen: boolean; userStream: string | null; screenStream: string | null }
export interface SyncReport { state: SyncState; drift: number; at: number }

export interface Member {
  id: string;
  name: string;
  hue: number;
  role: Role;
  online: boolean;
  joinedAt: number;
  lastSeenAt: number;
  rtc: RtcState;
  sync: SyncReport;
}

export interface Media {
  id: string;
  kind: MediaKind;
  src: string;
  title: string;
  thumb: string | null;
  duration: number | null;
  live: boolean;
  addedBy: string;
  addedByName: string;
  addedAt: number;
}
export interface QueueItem extends Media { votes: string[] }
export interface HistoryItem extends Media { playedAt: number }

export interface Playback {
  media: Media | null;
  playing: boolean;
  position: number;
  rate: number;
  updatedAt: number;
  systemPaused: boolean;
  waiting: string[];
  serverNow?: number;
  seek?: boolean;
  countdown?: number;
}

export type SysKey =
  | "join" | "leave" | "host" | "kick" | "ban" | "added" | "now" | "poll" | "moment"
  | "roll" | "countdown" | "share" | "unshare" | "subtitles" | "pin";

export interface ChatMessage {
  id: string;
  at: number;
  type: "text" | "me" | "system";
  userId: string | null;
  name: string | null;
  hue: number | null;
  text: string;
  sys: { key: SysKey; p: Record<string, string | number> } | null;
  replyTo: { id: string; name: string; text: string } | null;
  reactions: Partial<Record<ReactionId, string[]>>;
  mediaTime: number | null;
  edited: boolean;
  deleted: boolean;
}

export interface PollOption { id: string; text: string; votes: string[] }
export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  multi: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  closed: boolean;
}

export interface Moment { id: string; mediaId: string; t: number; note: string; by: string; name: string; hue: number; at: number }
export interface Mark { t: number; r: ReactionId }
export interface Cue { s: number; e: number; t: string }
export interface Subtitles { mediaId: string; name: string; cues: Cue[]; by: string }
export interface Stats { watchedSeconds: number; messages: number; reactions: number; played: number; peak: number }

export interface Settings {
  name: string;
  description: string;
  visibility: "public" | "unlisted";
  locked: boolean;
  maxMembers: number;
  perms: { playback: Level; queue: Level; chat: Level };
  waitForAll: boolean;
  autoplay: boolean;
  voteSort: boolean;
  slowMode: number;
  reactions: boolean;
  hasPassword: boolean;
}

export interface RoomSnapshot {
  id: string;
  ownerId: string;
  hostId: string;
  createdAt: number;
  settings: Settings;
  members: Member[];
  playback: Playback;
  queue: QueueItem[];
  history: HistoryItem[];
  chat: ChatMessage[];
  pinned: ChatMessage | null;
  polls: Poll[];
  moments: Moment[];
  marks: Mark[];
  subtitles: Subtitles | null;
  stats: Stats;
  serverNow: number;
}

export interface RoomPreview {
  id: string;
  name: string;
  description: string;
  online: number;
  max: number;
  locked: boolean;
  hasPassword: boolean;
  visibility: "public" | "unlisted";
  playing: { title: string; thumb: string | null; kind: MediaKind; site?: string | null; live: boolean; playing: boolean } | null;
  people: { name: string; hue: number }[];
  full?: boolean;
}

export interface FloatingReaction { id: string; by: string; r: ReactionId }
