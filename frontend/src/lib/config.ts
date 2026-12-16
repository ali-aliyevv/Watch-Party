import { useEffect, useState } from "react";
import { api } from "./socket";

export interface ServerConfig { iceServers: RTCIceServer[]; search: boolean }

let cached: Promise<ServerConfig> | null = null;

export function getConfig(): Promise<ServerConfig> {
  cached ??= api<ServerConfig>("/api/config").catch(() => {
    cached = null;
    return { iceServers: [{ urls: "stun:stun.l.google.com:19302" }], search: false };
  });
  return cached;
}

export function useConfig(): ServerConfig | null {
  const [c, setC] = useState<ServerConfig | null>(null);
  useEffect(() => {
    let live = true;
    void getConfig().then((v) => live && setC(v));
    return () => {
      live = false;
    };
  }, []);
  return c;
}
