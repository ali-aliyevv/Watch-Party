import dotenv from "dotenv";

dotenv.config({ quiet: true });

type IceServer = { urls: string | string[]; username?: string; credential?: string };

function parseIce(raw: string | undefined): IceServer[] {
  const fallback: IceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : fallback;
  } catch {
    console.warn("ICE_SERVERS is not valid JSON, using public STUN only");
    return fallback;
  }
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  /** Comma separated. Only needed when the frontend runs on another origin. */
  clientOrigins: (process.env.CLIENT_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  dataFile: process.env.DATA_FILE ?? "data/rooms.json",
  /** Rooms with nobody inside are removed after this many hours. */
  roomTtlHours: Number(process.env.ROOM_TTL_HOURS ?? 72),
  iceServers: parseIce(process.env.ICE_SERVERS),
  youtubeApiKey: process.env.YOUTUBE_API_KEY ?? "",
  /** Path to the built frontend (frontend/dist) to serve everything from one port. */
  staticDir: process.env.STATIC_DIR ?? "",
};
