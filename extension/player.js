/*
 * The film's own tab (Netflix, or any site the person connects). Finds the video on the page, plays,
 * pauses and jumps when the room says so, reports where it is, and tells the room when the person
 * pauses or jumps here themselves. In the top frame it also draws a small overlay with the room's
 * status, messages and reactions, which stays visible in fullscreen.
 */
(() => {
  if (window.__wpPlayer) return;
  window.__wpPlayer = true;

  const NETFLIX = /(^|\.)netflix\.com$/.test(location.hostname);
  const TOP = window === window.top;
  const now = () => performance.now();
  const msg = (key) => {
    try {
      return chrome.i18n.getMessage(key) || "";
    } catch {
      return "";
    }
  };
  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };

  let port = null;
  let retry = 0;
  let linked = false;
  let everLinked = false;
  let video = null;
  let area = 0;
  /** User actions before this moment are the page settling (a resume point, a first frame), not the person. */
  let armedAt = 0;
  let seeking = false;
  let wantPlayAt = 0;
  let blocked = false;
  let title = "";
  let titleRef = "";
  let lastReport = 0;
  const expect = { play: 0, pause: 0, seek: 0 };
  const lastUser = { play: 0, pause: 0, seek: 0 };

  /* ── Netflix's own player API, through netflix-main.js (answers synchronously) ── */
  let seq = 0;
  let answer = null;
  if (NETFLIX) {
    document.addEventListener("wp:nf:a", (e) => {
      try {
        answer = JSON.parse(e.detail);
      } catch {
        answer = null;
      }
    });
  }
  function nf(cmd, value) {
    if (!NETFLIX) return null;
    const id = ++seq;
    answer = null;
    document.dispatchEvent(new CustomEvent("wp:nf:q", { detail: JSON.stringify({ id, cmd, value }) }));
    return answer && answer.id === id && answer.ok ? answer : null;
  }

  /** Time and state in one scale: on Netflix the API's, so jumps land where the clock says. */
  function read() {
    const v = video;
    if (!v) return { time: 0, duration: 0, paused: true, api: false };
    const a = nf("state");
    if (a) return { time: a.time / 1000, duration: (a.duration || 0) / 1000, paused: !!a.paused, api: true };
    return { time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0, paused: v.paused, api: false };
  }

  function refNow() {
    if (NETFLIX) return location.pathname.match(/\/watch\/(\d+)/)?.[1] ?? "";
    return location.href.split("#")[0];
  }

  function readTitle(ref) {
    if (ref !== titleRef) {
      title = "";
      titleRef = ref;
    }
    if (NETFLIX) {
      // shown with the player's controls: "Show · E3 · Episode name"
      const el = document.querySelector('[data-uia="video-title"]');
      if (el) {
        const parts = [...el.querySelectorAll("h4, span")].map((x) => x.textContent.trim()).filter(Boolean);
        const text = (parts.length ? parts.join(" · ") : el.textContent).replace(/\s+/g, " ").trim();
        if (text) title = text.slice(0, 200);
      }
      return title;
    }
    return TOP ? document.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  }

  /* ── the video ─────────────────────────────────────────────────────────── */

  const EVENTS = ["play", "pause", "seeking", "seeked", "waiting", "playing", "ratechange", "durationchange", "ended", "loadedmetadata"];

  function scan() {
    let best = null;
    let bestArea = 0;
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      const a = r.width * r.height;
      if (a > bestArea && r.width >= 160 && r.height >= 90) {
        best = v;
        bestArea = a;
      }
    }
    area = Math.round(bestArea);
    if (best !== video) bind(best);
  }

  function bind(v) {
    if (video) for (const ev of EVENTS) video.removeEventListener(ev, onVideoEvent);
    video = v;
    seeking = false;
    armedAt = now() + 4000;
    if (v) for (const ev of EVENTS) v.addEventListener(ev, onVideoEvent);
    if (v && !port) connect();
    report(true);
  }

  function onVideoEvent(e) {
    const t = now();
    if (e.type === "seeking") seeking = true;
    else if (e.type === "seeked") seeking = false;
    else if (e.type === "playing") {
      blocked = false;
      wantPlayAt = 0;
    }
    if (linked && t > armedAt && video) {
      if (e.type === "play" && t > expect.play) user("play");
      else if (e.type === "pause" && t > expect.pause && !video.ended && !seeking) user("pause");
      else if (e.type === "seeking" && t > expect.seek) user("seek");
    }
    report(true);
  }

  function user(action) {
    const t = now();
    if (t - lastUser[action] < 400) return;
    lastUser[action] = t;
    send({ type: "user", action, time: read().time });
  }

  function command(cmd, value) {
    const v = video;
    if (!v) return;
    const t = now();
    if (cmd === "play") {
      expect.play = t + 1500;
      if (!wantPlayAt) wantPlayAt = t;
      if (!nf("play")) {
        v.play().catch((err) => {
          if (err && err.name === "NotAllowedError") {
            blocked = true;
            report(true);
          }
        });
      }
    } else if (cmd === "pause") {
      expect.pause = t + 1500;
      wantPlayAt = 0;
      if (!nf("pause")) v.pause();
    } else if (cmd === "seek" && Number.isFinite(value)) {
      expect.seek = expect.play = expect.pause = t + 2500;
      // never currentTime on Netflix: its player stops with an error
      if (NETFLIX) nf("seek", Math.max(0, value) * 1000);
      else v.currentTime = Math.max(0, value);
    } else if (cmd === "rate" && Number.isFinite(value)) {
      v.playbackRate = Math.min(4, Math.max(0.25, value));
    }
  }

  function status() {
    const v = video;
    const s = read();
    let ahead = 0;
    if (v) {
      const ct = v.currentTime;
      for (let i = 0; i < v.buffered.length; i++) {
        if (v.buffered.start(i) <= ct + 0.5 && v.buffered.end(i) >= ct) {
          ahead = v.buffered.end(i) - ct;
          break;
        }
      }
      if (wantPlayAt && v.paused && now() - wantPlayAt > 3500) blocked = true;
    }
    const ref = refNow();
    return {
      at: Date.now(),
      time: s.time,
      duration: s.duration,
      paused: s.paused,
      buffering: !!v && !s.paused && (seeking || v.readyState < 3),
      ended: !!v && v.ended,
      rate: v ? v.playbackRate : 1,
      ahead,
      hasVideo: !!v,
      area,
      // without its API Netflix cannot jump safely: the room then only plays and pauses it
      canSeek: !NETFLIX || s.api,
      blocked,
      site: NETFLIX ? "netflix" : "web",
      ref,
      title: readTitle(ref),
    };
  }

  function report(force) {
    if (!port) return;
    const t = now();
    if (force ? t - lastReport < 80 : false) return;
    lastReport = t;
    send({ type: "status", status: status() });
  }

  /* ── talking to the extension ──────────────────────────────────────────── */

  function send(m) {
    try {
      port?.postMessage(m);
    } catch {
      /* reconnects on its own */
    }
  }

  function connect() {
    if (port || !alive()) return;
    try {
      port = chrome.runtime.connect({ name: "player" });
    } catch {
      port = null;
      return;
    }
    port.onMessage.addListener((m) => {
      retry = 0;
      if (!m || typeof m.type !== "string") return;
      if (m.type === "linked") {
        if (!linked) armedAt = Math.max(armedAt, now() + 2500);
        linked = true;
        everLinked = true;
        hud.room(m.room);
      } else if (m.type === "unlinked") {
        linked = false;
        hud.room(null);
      } else if (m.type === "cmd") command(m.cmd, m.value);
      else if (m.type === "hud") hud.status(String(m.text ?? ""), String(m.tone ?? "ok"));
      else if (m.type === "chat") hud.chat(m);
      else if (m.type === "react") hud.react(m);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      void chrome.runtime.lastError;
      if (linked) hud.room(null);
      linked = false;
      if (alive()) setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
    });
    report(true);
  }

  /* ── the overlay ───────────────────────────────────────────────────────── */

  const ICONS = {
    heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z"/>',
    laugh: '<circle cx="12" cy="12" r="8.5"/><path d="M8 10.5 9.5 9l1.5 1.5M13 10.5 14.5 9l1.5 1.5"/><path d="M7.75 13.5h8.5a4.25 4.25 0 0 1-8.5 0Z"/>',
    wow: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="12" cy="15.25" r="2"/>',
    sad: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none"/><path d="M8.75 16.75a4 4 0 0 1 6.5 0"/><path d="M15.75 12.25c-.6.9-1 1.55-1 2.1a1 1 0 0 0 2 0c0-.55-.4-1.2-1-2.1Z"/>',
    fire: '<path d="M12 21a6 6 0 0 1-6-6c0-2.5 1.5-4.4 3-6 .3 1.6 1.1 2.7 2.2 3.3-.4-2.9.9-5.6 3.3-7.8.2 2.8 1.5 4.6 2.7 6.2A7.3 7.3 0 0 1 18 15a6 6 0 0 1-6 6Z"/><path d="M12 21a2.5 2.5 0 0 1-2.5-2.5c0-1.5 1.2-2.4 2.5-3.8 1.3 1.4 2.5 2.3 2.5 3.8A2.5 2.5 0 0 1 12 21Z"/>',
    clap: '<rect x="6.25" y="8" width="5.5" height="12" rx="2.75" transform="rotate(-16 9 14)"/><rect x="12.25" y="8" width="5.5" height="12" rx="2.75" transform="rotate(16 15 14)"/><path d="M12 2.75v2.5M8.25 3.75l1.1 2M15.75 3.75l-1.1 2"/>',
    popcorn: '<path d="M5.5 10.5h13l-1.6 9.7a1 1 0 0 1-1 .8H8.1a1 1 0 0 1-1-.8Z"/><path d="M10 10.5l.4 10.5M14 10.5l-.4 10.5"/><path d="M6.6 10.5a2.4 2.4 0 0 1 1.9-3.9 3 3 0 0 1 5.3-1.3 2.5 2.5 0 0 1 3.9 2.1 2 2 0 0 1-.3 3.1"/>',
    scared: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="9.75" r="1.35"/><circle cx="15" cy="9.75" r="1.35"/><path d="M8.25 16c.62-.7 1.25-.7 1.87 0s1.25.7 1.88 0 1.25-.7 1.87 0 1.25.7 1.88 0"/>',
  };

  const hud = (() => {
    const noop = { room() {}, status() {}, chat() {}, react() {} };
    if (!TOP) return noop;
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrap { position: fixed; inset: 0; font: 500 14px/1.35 "Onest", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #efe9de; }
      .pill { position: absolute; top: 18px; right: 18px; display: flex; align-items: center; gap: 8px; max-width: min(420px, calc(100vw - 36px));
        padding: 8px 14px 8px 10px; border-radius: 999px; background: rgb(22 21 19 / 0.86); box-shadow: 0 0 0 1px rgb(239 233 222 / 0.12), 0 12px 32px -12px rgb(0 0 0 / 0.8);
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); opacity: 0; transform: translateY(-6px); transition: opacity 240ms cubic-bezier(.22,1,.36,1), transform 240ms cubic-bezier(.22,1,.36,1); }
      .pill.on { opacity: 1; transform: none; }
      .mark { width: 18px; height: 18px; flex: none; color: #f2b24a; }
      .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: #4cc38a; box-shadow: 0 0 0 3px rgb(76 195 138 / 0.18); }
      .dot.wait { background: #f2b24a; box-shadow: 0 0 0 3px rgb(242 178 74 / 0.2); }
      .dot.warn, .dot.off { background: #ef6f6c; box-shadow: 0 0 0 3px rgb(239 111 108 / 0.2); }
      .dot.idle { background: #948e84; box-shadow: none; }
      .text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
      .room { color: #aaa398; font-weight: 400; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 160px; }
      .room:empty { display: none; }
      .feed { position: absolute; left: 24px; bottom: 120px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; max-width: min(440px, calc(100vw - 48px)); }
      .item { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; background: rgb(22 21 19 / 0.84); box-shadow: 0 0 0 1px rgb(239 233 222 / 0.1);
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: in 260ms cubic-bezier(.22,1,.36,1) both; overflow-wrap: anywhere; }
      .item.out { animation: out 400ms ease forwards; }
      .name { font-weight: 600; flex: none; }
      .body { font-weight: 400; }
      .react svg { width: 22px; height: 22px; color: #f2b24a; flex: none; }
      @keyframes in { from { opacity: 0; transform: translateY(8px); } }
      @keyframes out { to { opacity: 0; transform: translateY(-4px); } }
      @media (prefers-reduced-motion: reduce) { .pill, .item { transition: none; animation: none; } }
    </style>
    <div class="wrap">
      <div class="pill" role="status">
        <svg class="mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="2.5" y="3" width="19" height="11.5" rx="2.25"/><path d="M4.5 21v-1.9a2 2 0 0 1 4 0V21Zm5.5 0v-1.9a2 2 0 0 1 4 0V21Zm5.5 0v-1.9a2 2 0 0 1 4 0V21Z"/></svg>
        <span class="dot idle"></span><span class="text"></span><span class="room"></span>
      </div>
      <div class="feed" aria-live="polite"></div>
    </div>`;
    const pill = root.querySelector(".pill");
    const dot = root.querySelector(".dot");
    const text = root.querySelector(".text");
    const roomEl = root.querySelector(".room");
    const feed = root.querySelector(".feed");
    let hideTimer = 0;
    let statusText = "";
    let tone = "idle";

    function mount() {
      const fs = document.fullscreenElement;
      const parent = fs && fs.tagName !== "VIDEO" ? fs : document.documentElement;
      if (host.parentNode !== parent) parent.appendChild(host);
    }
    document.addEventListener("fullscreenchange", mount);

    function show(ms = 4500) {
      if (!everLinked) return;
      mount();
      pill.classList.add("on");
      clearTimeout(hideTimer);
      // a room that needs attention keeps its note on screen
      if (tone === "ok" || tone === "idle") hideTimer = setTimeout(() => pill.classList.remove("on"), ms);
    }
    function paint() {
      dot.className = `dot ${tone}`;
      text.textContent = statusText;
    }
    let lastMove = 0;
    addEventListener(
      "mousemove",
      () => {
        const t = now();
        if (t - lastMove < 500) return;
        lastMove = t;
        if (everLinked) show(2500);
      },
      { passive: true },
    );

    function push(node) {
      mount();
      feed.appendChild(node);
      while (feed.children.length > 4) feed.firstElementChild.remove();
      setTimeout(() => {
        node.classList.add("out");
        setTimeout(() => node.remove(), 420);
      }, 7000);
    }
    function nameEl(name, hue) {
      const b = document.createElement("span");
      b.className = "name";
      b.textContent = String(name ?? "").slice(0, 40);
      const h = Number.isFinite(Number(hue)) ? Number(hue) : 40;
      b.style.color = `oklch(0.82 0.085 ${h})`;
      return b;
    }

    return {
      room(name) {
        roomEl.textContent = name ? String(name) : "";
        if (name === null) {
          tone = "off";
          statusText = msg("hudLost") || "Not connected to the room";
        } else if (!statusText || tone === "off") {
          tone = "ok";
          statusText = msg("hudLinked") || "Connected to the room";
        }
        paint();
        show();
      },
      status(t, nextTone) {
        if (t === statusText && nextTone === tone) return;
        statusText = t;
        tone = ["ok", "wait", "warn", "off", "idle"].includes(nextTone) ? nextTone : "ok";
        paint();
        show();
      },
      chat(m) {
        const row = document.createElement("div");
        row.className = "item";
        const body = document.createElement("span");
        body.className = "body";
        body.textContent = String(m.text ?? "").slice(0, 280);
        row.append(nameEl(m.name, m.hue), body);
        push(row);
      },
      react(m) {
        const icon = ICONS[m.r];
        if (!icon) return;
        const row = document.createElement("div");
        row.className = "item react";
        // the icon markup is our own constant, the name goes in as text
        row.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`;
        row.append(nameEl(m.name, m.hue));
        push(row);
      },
    };
  })();

  /* ── the loop: find the video, report on a steady beat ─────────────────── */

  let lastHref = location.href;
  setInterval(() => {
    scan();
    if (location.href !== lastHref) {
      lastHref = location.href;
      armedAt = Math.max(armedAt, now() + 3000);
      report(true);
    }
    // the top frame always reports (it names the page); a frame inside it only once it holds a video
    if (!port && (TOP || video)) connect();
    const playing = video && !video.paused;
    if (port && (playing || now() - lastReport > 2000)) report(false);
  }, 500);
  scan();
  if (TOP) connect();
})();
