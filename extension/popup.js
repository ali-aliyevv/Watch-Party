/* The toolbar popup: what this tab is to WatchParty, and a button to connect the video on any site. */
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;
const main = document.getElementById("main");
document.getElementById("version").textContent = t("popupVersion", chrome.runtime.getManifest().version);

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}
const card = (...children) => el("div", { className: "card" }, ...children);
const state = (tone, text) => el("div", { className: "state" }, el("span", { className: `dot ${tone}` }), el("span", { textContent: text }));
function button(text, onClick, primary = false) {
  const b = el("button", { type: "button", textContent: text, className: primary ? "primary" : "" });
  b.addEventListener("click", onClick);
  return b;
}
const ask = (m) => chrome.runtime.sendMessage(m).catch(() => null);

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** A video inside a frame from another site can be reached only with access to every site. */
function allowAll(tabId, roomTabId) {
  return card(
    el("p", { className: "small", textContent: t("popupNoVideo") }),
    el("div", { className: "row", style: "margin-top:10px" },
      button(t("popupAllowAll"), async () => {
        // asked straight from the click: the browser shows its own prompt
        const ok = await chrome.permissions.request({ origins: ["<all_urls>"] }).catch(() => false);
        if (!ok) return;
        await ask({ type: "popup:connect", tabId, roomTabId });
        setTimeout(render, 1200);
      }),
    ),
  );
}

async function render() {
  const tab = await currentTab();
  if (!tab?.id) return;
  const info = await ask({ type: "popup:info", tabId: tab.id });
  main.replaceChildren();
  if (!info) return;

  if (info.role === "room") {
    main.append(
      card(state(info.roomHasPlayer ? "ok" : "", info.roomHasPlayer ? t("popupRoomLinked") : t("popupRoomNotLinked"))),
      el("p", { className: "small", textContent: t("popupRoom") }),
    );
    return;
  }

  if (info.role === "player") {
    const room = info.rooms.find((r) => r.tabId === info.linkedRoom);
    const st = info.status;
    main.append(
      card(
        state(st?.hasVideo ? "ok" : "wait", st?.hasVideo ? t("popupPlayer") : t("popupWaitingVideo")),
        el("p", { className: "title", style: "margin-top:8px", textContent: room?.name || "WatchParty" }),
      ),
      el("div", { className: "row" },
        button(t("popupShowRoom"), async () => {
          await ask({ type: "popup:focus", tabId: info.linkedRoom });
          window.close();
        }),
        button(t("popupDisconnect"), async () => {
          await ask({ type: "popup:unlink", tabId: tab.id });
          void render();
        }),
      ),
    );
    if (st && !st.hasVideo && info.linkedRoom !== null) main.append(allowAll(tab.id, info.linkedRoom));
    return;
  }

  if (!info.rooms.length) {
    main.append(el("p", { className: "muted", textContent: t("popupNoRooms") }));
    return;
  }

  main.append(el("p", { textContent: t("popupConnectTitle") }));
  let select = null;
  if (info.rooms.length > 1) {
    select = el("select", { id: "room" }, ...info.rooms.map((r) => el("option", { value: String(r.tabId), textContent: r.name || "WatchParty" })));
    main.append(el("div", {}, el("label", { htmlFor: "room", textContent: t("popupRoomLabel") }), select));
  } else {
    main.append(card(el("p", { className: "title", textContent: info.rooms[0].name || "WatchParty" })));
  }
  const go = button(
    t("popupConnect"),
    async () => {
      go.disabled = true;
      const roomTabId = Number(select?.value ?? info.rooms[0].tabId);
      const res = await ask({ type: "popup:connect", tabId: tab.id, roomTabId });
      if (!res?.ok) {
        go.disabled = false;
        main.append(el("p", { className: "small", textContent: t("popupFailed") }));
        return;
      }
      setTimeout(render, 1200);
    },
    true,
  );
  main.append(go, el("p", { className: "small", textContent: t("popupConnectHint") }));
}

void render();
