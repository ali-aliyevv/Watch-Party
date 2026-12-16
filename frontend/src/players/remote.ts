import { commandsHeld, ext, onExt, refMatches, useExt, type PlayerStatus } from "../lib/extension";
import type { Adapter, AdapterFactory, AdapterState } from "./types";

/*
 * Netflix and other sites, playing in another tab of this browser. The extension carries commands there
 * and reports back; the room's sync engine drives this adapter like any other player.
 */
export const remote: AdapterFactory = async ({ media, emit }) => {
  /** The film's tab shows this very film (not the catalogue, not another title). */
  const current = (): PlayerStatus | null => {
    const s = useExt.getState();
    const st = s.linked ? s.status : null;
    return st && st.hasVideo && refMatches(media, st.ref) ? st : null;
  };

  let connected = false;
  let duration = 0;
  const check = () => {
    const st = current();
    if (st && !connected) emit({ type: "ready" });
    connected = !!st;
    if (st && st.duration > 0 && Math.abs(st.duration - duration) > 1) {
      duration = st.duration;
      emit({ type: "duration", duration: st.duration });
    }
  };
  const off = onExt((m) => {
    if (m.type !== "status" && m.type !== "link") return;
    check();
    // the film's tab beats steadily even while this tab sits in the background and its timers slow down
    emit({ type: "tick" });
  });
  check();

  const send = (cmd: "play" | "pause" | "seek", value?: number) => {
    if (current() && !commandsHeld()) ext.command(cmd, value);
  };

  return {
    caps: {
      get seek() {
        return current()?.canSeek ?? true;
      },
      rate: true,
      fineRate: true,
      volume: false,
    },
    // Netflix takes a moment to play again after a jump; the engine learns the rest
    seekLead: media.kind === "netflix" ? 0.8 : 0.3,
    play: () => send("play"),
    pause: () => send("pause"),
    seek: (t) => send("seek", t),
    setRate: (r) => {
      if (current()) ext.command("rate", r);
    },
    setVolume: () => {},
    setMuted: () => {},
    getTime: () => {
      const st = current();
      if (!st) return 0;
      const moving = !st.paused && !st.buffering && !st.ended;
      return moving ? st.time + ((Date.now() - st.at) / 1000) * st.rate : st.time;
    },
    getDuration: () => current()?.duration ?? 0,
    getState: (): AdapterState => {
      const st = current();
      if (!st) return "idle";
      if (st.ended) return "ended";
      if (st.paused) return "paused";
      return st.buffering ? "buffering" : "playing";
    },
    bufferedAhead: () => current()?.ahead ?? 0,
    destroy: () => off(),
  } satisfies Adapter;
};
