import { io } from "socket.io-client";

/** Same origin by default: Vite proxies /socket.io and /api to the backend in development. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? "";

export const socket = io(API_URL || undefined, {
  autoConnect: false,
  transports: ["websocket", "polling"],
  reconnectionDelay: 800,
  reconnectionDelayMax: 4000,
});

export class RequestError extends Error {
  constructor(public code: string, public data: Record<string, unknown> = {}) {
    super(code);
  }
}

/** Emits with an acknowledgement and resolves with the server's answer. */
export function request<T = Record<string, unknown>>(event: string, payload?: unknown, timeout = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(event, payload ?? {}, (err: Error | null, res: unknown) => {
      if (err) return reject(new RequestError("timeout"));
      const r = res as { ok?: boolean; error?: string } | undefined;
      if (r && typeof r === "object" && r.ok === false) return reject(new RequestError(r.error ?? "server", r as Record<string, unknown>));
      resolve(res as T);
    });
  });
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(API_URL + path, { headers: { "content-type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new RequestError((body as { error?: string }).error ?? `http-${res.status}`, body as Record<string, unknown>);
  return body as T;
}
