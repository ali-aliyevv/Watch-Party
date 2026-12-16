import { serverNow } from "../lib/clock";
import { clamp } from "../lib/format";
import type { Playback, SyncState } from "../lib/types";
import type { Adapter } from "./types";

/** Off by more than this, a player that only plays at set speeds gets one more jump. Kept under the 0.6 s that People shows as behind. */
const SOFT = 0.5;

export interface EngineStatus {
  state: SyncState;
  drift: number;
  time: number;
  duration: number;
  playing: boolean;
  stalled: boolean;
}

/**
 * Keeps one local player on the room's clock.
 * The room state is the only truth: the engine never reports local changes, it corrects them.
 * Small drift is absorbed by nudging the speed (where the player allows any speed), large drift by a jump.
 */
export class SyncEngine {
  adapter: Adapter | null = null;
  mediaId: string | null = null;
  pb: Playback | null = null;
  /** Seconds to run ahead, for headphones that lag behind. */
  audioDelay = 0;

  /* play and pause are rate-limited apart, so a pause just before a scheduled start cannot hold the start back */
  private lastPlay = 0;
  private lastPause = 0;
  private lastSeek = 0;
  private nudging = false;
  private appliedRate = 1;
  private lastLocal = -1;
  private progressAt = 0;
  private shouldPlaySince = 0;
  private forceSeek = false;
  /** How far ahead a jump must aim on this connection, learned from where the last jumps landed. */
  private learnedLead = 0;
  private leadLearned = false;
  /** A jump made during playback, until we see where it landed: the lead it aimed with and the room state it answered. */
  private seekPending = false;
  private jumpLead = 0;
  private jumpPb = 0;
  private playingSince = 0;
  /** A player that only plays at set speeds: since when it has stayed off the room's time, and its small jumps in a row. */
  private offSince = 0;
  private softTries = 0;

  attach(adapter: Adapter, mediaId: string) {
    this.adapter = adapter;
    this.mediaId = mediaId;
    this.lastPlay = this.lastPause = this.lastSeek = 0;
    this.nudging = false;
    this.appliedRate = 1;
    this.lastLocal = -1;
    this.progressAt = performance.now();
    this.shouldPlaySince = 0;
    this.learnedLead = 0;
    this.leadLearned = false;
    this.seekPending = false;
    this.playingSince = 0;
    this.offSince = 0;
    this.softTries = 0;
  }

  detach() {
    this.adapter = null;
    this.mediaId = null;
  }

  update(pb: Playback | null) {
    this.pb = pb;
  }

  /** A jump to the room's time on the next tick, whatever the drift. */
  requestSeek() {
    this.forceSeek = true;
  }

  target(now = serverNow()): number {
    const p = this.pb;
    if (!p?.media) return 0;
    if (!p.playing || now < p.updatedAt) return p.position;
    const t = p.position + ((now - p.updatedAt) / 1000) * p.rate;
    return p.media.duration ? Math.min(t, p.media.duration) : t;
  }

  /** Remaining time of a scheduled start, in ms (countdown or a short lead). */
  startsIn(now = serverNow()) {
    const p = this.pb;
    return p?.playing && now < p.updatedAt ? p.updatedAt - now : 0;
  }

  private applyRate(r: number) {
    this.adapter?.setRate(r);
    this.appliedRate = r;
  }

  tick(): EngineStatus | null {
    const a = this.adapter;
    const p = this.pb;
    if (!a || !p?.media || p.media.id !== this.mediaId) return null;

    const now = serverNow();
    const wall = performance.now();
    const live = p.media.live || p.media.kind === "screen";
    const shouldPlay = p.playing && now >= p.updatedAt;
    const st = a.getState();
    const running = st === "playing" || st === "buffering";

    if (shouldPlay && !this.shouldPlaySince) this.shouldPlaySince = wall;
    if (!shouldPlay) this.shouldPlaySince = 0;

    if (shouldPlay && !running && st !== "ended" && wall - this.lastPlay > 1200) {
      a.play();
      this.lastPlay = wall;
    } else if (!shouldPlay && running && wall - this.lastPause > 400) {
      a.pause();
      this.lastPause = wall;
    }

    const duration = a.getDuration() || p.media.duration || 0;
    if (live) {
      return { state: "ok", drift: 0, time: 0, duration: 0, playing: running, stalled: false };
    }

    const local = a.getTime();
    const target = this.target(now) + this.audioDelay;
    const drift = local - target;
    const sinceSeek = wall - this.lastSeek;

    const lead = Math.max(a.seekLead, this.learnedLead);
    const jump = (to: number, aim = 0) => {
      a.seek(to + aim);
      this.lastSeek = wall;
      this.seekPending = shouldPlay;
      this.jumpLead = aim;
      this.jumpPb = p.updatedAt;
      this.playingSince = 0;
    };
    // learn where a jump lands on this connection: once the player has played on for a moment, the gap left is the aim's error
    if (this.seekPending) {
      if (!shouldPlay || p.updatedAt !== this.jumpPb) this.seekPending = false;
      else if (st !== "playing") this.playingSince = 0;
      else if (!this.playingSince) this.playingSince = wall;
      else if (wall - this.playingSince >= 500) {
        const exact = clamp(this.jumpLead - drift, 0, 2.5);
        this.learnedLead = this.leadLearned ? this.learnedLead * 0.5 + exact * 0.5 : exact;
        this.leadLearned = true;
        this.seekPending = false;
        // it landed close: the next small gap may be closed quickly again
        if (Math.abs(drift) <= SOFT) this.softTries = 0;
      }
    }
    // a player that only plays at set speeds (YouTube) cannot creep back to the room's time: note how long it stays off
    const settled = shouldPlay && st === "playing" && !this.seekPending;
    if (!settled || Math.abs(drift) <= SOFT) this.offSince = 0;
    else if (!this.offSince) this.offSince = wall;

    if (a.caps.seek) {
      if (this.forceSeek) {
        if (Math.abs(drift) > 0.25) jump(target, shouldPlay ? lead : 0);
        this.forceSeek = false;
      } else if (!shouldPlay) {
        // seeking an unstarted YouTube player starts it, so a paused room only corrects a paused player
        if (st === "paused" && Math.abs(drift) > 0.3 && sinceSeek > 700) jump(target);
      } else if (st !== "buffering") {
        const hard = a.caps.fineRate ? 1.0 : 1.3;
        if (Math.abs(drift) > hard && sinceSeek > 3000) {
          jump(target, lead);
        } else if (a.caps.fineRate) {
          if (st === "playing" && sinceSeek > 1000) {
            if (Math.abs(drift) > 0.06) {
              this.applyRate(p.rate * (1 + clamp(-drift * 0.35, -0.12, 0.12)));
              this.nudging = true;
            } else if (this.nudging) {
              this.applyRate(p.rate);
              this.nudging = false;
            }
          }
        } else if (this.offSince && wall - this.offSince > 2000 && sinceSeek > 4000 * 2 ** this.softTries) {
          // so a small gap that stays gets one more jump, aimed with what the last one taught; each one in a row waits twice as long (4 s to 4 min)
          this.softTries = Math.min(this.softTries + 1, 6);
          jump(target, lead);
        }
      }
    }
    if (!this.nudging && a.caps.rate && Math.abs(this.appliedRate - p.rate) > 0.001) this.applyRate(p.rate);

    if (Math.abs(local - this.lastLocal) > 0.05) {
      this.lastLocal = local;
      this.progressAt = wall;
    }
    // supposed to play, not buffering, and the time has not moved: an ad, a gate, or a click the embed wants
    const stalled = shouldPlay && st !== "buffering" && wall - Math.max(this.progressAt, this.shouldPlaySince, this.lastSeek) > 4000;
    let state: SyncState = st === "buffering" ? "buffering" : stalled ? "stalled" : "ok";
    // while the room waits, ready means: at the room's spot, with the picture and a little of what follows loaded
    if (state === "ok" && p.systemPaused && !p.playing) {
      const nearEnd = duration > 0 && target > duration - 3;
      if (Math.abs(drift) > 0.5 || (!nearEnd && a.bufferedAhead() < (a.caps.fineRate ? 2 : 0.5))) state = "buffering";
    }

    return {
      state,
      drift,
      time: local,
      duration,
      playing: running,
      stalled,
    };
  }
}
