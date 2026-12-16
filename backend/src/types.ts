export type Role = "host" | "cohost" | "member";
export type Level = "everyone" | "cohosts" | "host";
/** netflix and web play on their own site in each person's browser; the WatchParty extension keeps them in step. */
export type MediaKind = "youtube" | "vimeo" | "twitch" | "soundcloud" | "file" | "local" | "screen" | "netflix" | "web";

export const REACTIONS = ["heart", "laugh", "wow", "sad", "fire", "clap", "popcorn", "scared"] as const;
export type ReactionId = (typeof REACTIONS)[number];

/** What a member's player reports about itself. */
/** noext: the film needs the browser extension, which is missing · notab: the extension has no tab with the film yet. */
export type SyncState = "ok" | "buffering" | "stalled" | "idle" | "nofile" | "error" | "noext" | "notab";

export interface RtcState {
  mic: boolean;
  cam: boolean;
  screen: boolean;
  userStream: string | null;
  screenStream: string | null;
}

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

export interface MediaRef {
  kind: MediaKind;
  /** youtube: video id · vimeo: id or id:hash · twitch: v<id> or c<channel> · soundcloud/file/web: url · local: name|size · screen: member id · netflix: video id */
  src: string;
  title: string;
  thumb: string | null;
  duration: number | null;
  live: boolean;
}

export interface Media extends MediaRef {
  id: string;
  addedBy: string;
  addedByName: string;
  addedAt: number;
}

export interface QueueItem extends Media { votes: string[] }
export interface HistoryItem extends Media { playedAt: number }

export interface Playback {
  media: Media | null;
  playing: boolean;
  /** Seconds into the media at `updatedAt`. */
  position: number;
  rate: number;
  /** Server time in ms. May lie in the future: a scheduled start. */
  updatedAt: number;
  /** Paused by the server because someone is buffering. */
  systemPaused: boolean;
  waiting: string[];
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
  /** Where the film was when the message was sent. */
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
}

export interface Room {
  id: string;
  createdAt: number;
  lastActiveAt: number;
  ownerId: string;
  hostId: string;
  settings: Settings;
  passwordHash: string | null;
  members: Record<string, Member>;
  bans: string[];
  playback: Playback;
  queue: QueueItem[];
  history: HistoryItem[];
  chat: ChatMessage[];
  pinnedId: string | null;
  polls: Poll[];
  moments: Moment[];
  marks: Record<string, Mark[]>;
  subtitles: Subtitles | null;
  stats: Stats;
  beforeShare: Playback | null;
}
