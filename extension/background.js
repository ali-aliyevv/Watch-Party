/*
 * WatchParty extension: pairs a WatchParty room tab with the tab where the film plays (Netflix or any site).
 * The room page keeps the clock and decides; this worker only carries messages between the two tabs.
 *
 *   room page ⇄ bridge.js ⇄ [this worker] ⇄ player.js (+ netflix-main.js) on the film's tab
 */
const VERSION = chrome.runtime.getManifest().version;

/** roomTabId → { port, name, media: { kind, ref, url, title } | null, seen } */
const rooms = new Map();
/** playerTabId → { frames: Map<frameId, { port, status }>, page: { ref, title } | null } */
const players = new Map();
/** playerTabId → roomTabId. Kept in session storage: the worker may restart, the tabs stay. */
let links = {};
/** Film tabs the person disconnected on purpose: they are not linked again by themselves. */
let apart = new Set();

const loaded = chrome.storage.session
  .get(["links", "apart"])
  .then((v) => {
    links = v.links ?? {};
    apart = new Set(v.apart ?? []);
  })
  .catch(() => {});
const save = () => chrome.storage.session.set({ links, apart: [...apart] }).catch(() => {});

const post = (port, msg) => {
  try {
    port?.postMessage(msg);
  } catch {
    /* the other side went away */
  }
};
const postRoom = (roomTabId, msg) => post(rooms.get(roomTabId)?.port, msg);

function playerOf(roomTabId) {
  for (const [p, r] of Object.entries(links)) if (r === roomTabId) return Number(p);
  return null;
}

/** The frame that holds the film: the biggest video on the page, else the page itself. */
function chosenFrame(tabId) {
  const pl = players.get(tabId);
  if (!pl) return null;
  let best = null;
  let area = -1;
  for (const [id, f] of pl.frames) {
    const a = f.status?.hasVideo ? f.status.area : -1;
    if (a > area || (best === null && id === 0)) {
      best = id;
      area = a;
    }
  }
  return best ?? pl.frames.keys().next().value ?? null;
}

/** A frame's status, named after the page it sits in (an embedded player has its own address). */
function merged(tabId) {
  const pl = players.get(tabId);
  const id = chosenFrame(tabId);
  const st = id === null ? null : pl?.frames.get(id)?.status;
  if (!st) return null;
  if (id !== 0 && pl.page) return { ...st, ref: pl.page.ref, title: pl.page.title || st.title };
  return st;
}

function link(playerTabId, roomTabId) {
  // one film tab per room and one room per film tab
  for (const [p, r] of Object.entries(links)) if (r === roomTabId && Number(p) !== playerTabId) unlink(Number(p), false);
  apart.delete(playerTabId);
  links[playerTabId] = roomTabId;
  save();
  chrome.tabs.update(roomTabId, { autoDiscardable: false }).catch(() => {});
  const pl = players.get(playerTabId);
  if (!pl) return;
  for (const f of pl.frames.values()) post(f.port, { type: "linked", room: rooms.get(roomTabId)?.name ?? "" });
  postRoom(roomTabId, { type: "link", linked: true });
  const st = merged(playerTabId);
  if (st) postRoom(roomTabId, { type: "status", status: st });
}

function unlink(playerTabId, tellRoom = true) {
  const r = links[playerTabId];
  if (r === undefined) return;
  delete links[playerTabId];
  save();
  const pl = players.get(playerTabId);
  if (pl) for (const f of pl.frames.values()) post(f.port, { type: "unlinked" });
  if (tellRoom) postRoom(r, { type: "link", linked: false });
  if (playerOf(r) === null) chrome.tabs.update(r, { autoDiscardable: true }).catch(() => {});
  chrome.action.setBadgeText({ tabId: playerTabId, text: "" }).catch(() => {});
}

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

/** A tab the person opened by hand joins the room that shows the same kind of film (when the room has no film tab yet). */
function autoLink() {
  for (const [tabId, pl] of players) {
    if (links[tabId] !== undefined || apart.has(tabId)) continue;
    const st = pl.frames.get(0)?.status ?? merged(tabId);
    if (!st) continue;
    let best = null;
    for (const [roomTabId, room] of rooms) {
      if (playerOf(roomTabId) !== null || !room.media) continue;
      // a Netflix tab joins only once it plays something (not while someone just browses the catalogue)
      const fits =
        st.site === "netflix"
          ? room.media.kind === "netflix" && !!st.ref
          : room.media.kind === "web" && originOf(room.media.url) === originOf(st.ref);
      if (fits && (!best || room.seen > best.seen)) best = { id: roomTabId, seen: room.seen };
    }
    if (best) link(tabId, best.id);
  }
}

async function focus(tabId) {
  if (tabId === null || tabId === undefined) return;
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    /* the tab is gone */
  }
}

/** Opens the film in the room's film tab, or in a new tab next to the room. */
async function open(roomTabId, url) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
  const p = playerOf(roomTabId);
  if (p !== null) {
    try {
      const tab = await chrome.tabs.update(p, { url, active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return;
    } catch {
      unlink(p, false);
    }
  }
  let place = {};
  try {
    const rt = await chrome.tabs.get(roomTabId);
    place = { index: rt.index + 1, windowId: rt.windowId, openerTabId: roomTabId };
  } catch {
    /* the room's tab is gone: open it anywhere */
  }
  const tab = await chrome.tabs.create({ url, active: true, ...place });
  if (tab.id !== undefined) link(tab.id, roomTabId);
}

/** Other sites get the player script when they load. Without access, the person grants it with one click on the icon. */
async function inject(tabId) {
  const r = links[tabId];
  if (r === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["player.js"] });
    postRoom(r, { type: "access", need: false });
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  } catch {
    postRoom(r, { type: "access", need: true });
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#f2b24a" }).catch(() => {});
    chrome.action.setBadgeText({ tabId, text: "!" }).catch(() => {});
  }
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "complete" && links[tabId] !== undefined) void loaded.then(() => inject(tabId));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void loaded.then(() => {
    if (links[tabId] !== undefined) unlink(tabId, true);
    if (apart.delete(tabId)) save();
    const p = playerOf(tabId);
    if (p !== null) unlink(p, false);
    rooms.delete(tabId);
    players.delete(tabId);
  });
});

/* ── the room page ───────────────────────────────────────────────────────── */

function onRoom(port, tabId) {
  const old = rooms.get(tabId);
  if (old && old.port !== port) old.port.disconnect();
  // a page of the site that is not in a room (the home page) stays inactive and out of the popup
  const room = { port, name: "", media: null, seen: Date.now(), active: false };
  rooms.set(tabId, room);

  port.onMessage.addListener((m) => {
    if (!m || typeof m.type !== "string") return;
    room.seen = Date.now();
    const p = playerOf(tabId);
    switch (m.type) {
      case "room":
        room.active = true;
        room.name = String(m.name ?? "").slice(0, 80);
        room.media = m.media && typeof m.media === "object" ? m.media : null;
        if (p !== null) for (const f of players.get(p)?.frames.values() ?? []) post(f.port, { type: "linked", room: room.name });
        autoLink();
        break;
      case "leave":
        room.active = false;
        room.name = "";
        room.media = null;
        if (p !== null) unlink(p, true);
        break;
      case "open":
        if (room.active) void open(tabId, m.url);
        break;
      case "focus":
        void focus(p);
        break;
      case "unlink":
        if (p !== null) {
          apart.add(p);
          unlink(p, true);
        }
        break;
      case "cmd": {
        const id = chosenFrame(p);
        if (id !== null) post(players.get(p)?.frames.get(id)?.port, { type: "cmd", cmd: m.cmd, value: m.value });
        break;
      }
      case "hud":
      case "chat":
      case "react": {
        const pl = players.get(p);
        const f = pl?.frames.get(0) ?? pl?.frames.get(chosenFrame(p));
        post(f?.port, m);
        break;
      }
    }
  });

  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    // the link stays: a reloaded room page comes back in the same tab
    if (rooms.get(tabId)?.port === port) rooms.delete(tabId);
  });

  const p = playerOf(tabId);
  const connected = p !== null && players.has(p);
  post(port, { type: "link", linked: connected });
  if (connected) {
    const st = merged(p);
    if (st) post(port, { type: "status", status: st });
  }
}

/* ── the film's tab ──────────────────────────────────────────────────────── */

function onPlayer(port, tabId, frameId) {
  let pl = players.get(tabId);
  if (!pl) {
    pl = { frames: new Map(), page: null };
    players.set(tabId, pl);
  }
  const old = pl.frames.get(frameId);
  if (old && old.port !== port) old.port.disconnect();
  const frame = { port, status: null };
  pl.frames.set(frameId, frame);

  port.onMessage.addListener((m) => {
    if (!m || typeof m.type !== "string") return;
    const r = links[tabId];
    if (m.type === "status" && m.status && typeof m.status === "object") {
      frame.status = m.status;
      if (frameId === 0) pl.page = { ref: String(m.status.ref ?? ""), title: String(m.status.title ?? "") };
      if (r === undefined) return autoLink();
      if (chosenFrame(tabId) === frameId || frameId === 0) {
        const st = merged(tabId);
        if (st) postRoom(r, { type: "status", status: st });
      }
    } else if (m.type === "user" && r !== undefined && chosenFrame(tabId) === frameId) {
      postRoom(r, { type: "user", action: m.action, time: m.time });
    }
  });

  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    const cur = players.get(tabId);
    if (cur?.frames.get(frameId)?.port !== port) return;
    cur.frames.delete(frameId);
    if (cur.frames.size === 0) {
      players.delete(tabId);
      const r = links[tabId];
      if (r !== undefined) postRoom(r, { type: "link", linked: false });
    }
  });

  const r = links[tabId];
  if (r !== undefined) {
    post(port, { type: "linked", room: rooms.get(r)?.name ?? "" });
    postRoom(r, { type: "link", linked: true });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  const tabId = port.sender?.tab?.id;
  if (tabId === undefined || port.sender?.id !== chrome.runtime.id) return port.disconnect();
  void loaded.then(() => {
    if (port.name === "room") onRoom(port, tabId);
    else if (port.name === "player") onPlayer(port, tabId, port.sender.frameId ?? 0);
    else port.disconnect();
  });
});

/* ── the popup ───────────────────────────────────────────────────────────── */

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  // only the popup talks here: it is an extension page, so it has no tab
  if (sender.id !== chrome.runtime.id || sender.tab || !m || typeof m.type !== "string") return;
  void (async () => {
    await loaded;
    const tabId = Number(m.tabId);
    if (m.type === "popup:info") {
      reply({
        version: VERSION,
        role: rooms.get(tabId)?.active ? "room" : links[tabId] !== undefined ? "player" : "none",
        rooms: [...rooms.entries()]
          .filter(([, r]) => r.active)
          .map(([id, r]) => ({ tabId: id, name: r.name, media: r.media, hasPlayer: playerOf(id) !== null })),
        linkedRoom: links[tabId] ?? null,
        roomHasPlayer: rooms.has(tabId) && playerOf(tabId) !== null && players.has(playerOf(tabId)),
        status: players.has(tabId) ? merged(tabId) : null,
      });
    } else if (m.type === "popup:connect") {
      const roomTabId = Number(m.roomTabId);
      if (!rooms.get(roomTabId)?.active) return reply({ ok: false });
      link(tabId, roomTabId);
      try {
        await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["player.js"] });
        postRoom(roomTabId, { type: "access", need: false });
        chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        reply({ ok: true });
      } catch (err) {
        unlink(tabId, true);
        reply({ ok: false, error: String(err?.message ?? err) });
      }
    } else if (m.type === "popup:unlink") {
      apart.add(tabId);
      unlink(tabId, true);
      reply({ ok: true });
    } else if (m.type === "popup:focus") {
      await focus(tabId);
      reply({ ok: true });
    } else reply({ ok: false });
  })();
  return true;
});
