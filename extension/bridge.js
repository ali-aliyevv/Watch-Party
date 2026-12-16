/*
 * Runs on WatchParty pages. Stays silent until the page says hello, so it does nothing on the other sites
 * that share the onrender.com domain. Then it carries messages between the room page and the extension.
 */
(() => {
  if (window.__wpBridge) return;
  window.__wpBridge = true;

  const VERSION = chrome.runtime.getManifest().version;
  let port = null;
  let active = false;
  let retry = 0;

  const toPage = (msg) => window.postMessage({ wp: "ext", ...msg }, location.origin);
  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false; // the extension was reloaded: this copy of the script is orphaned
    }
  };

  function connect() {
    if (!alive()) return;
    try {
      port = chrome.runtime.connect({ name: "room" });
    } catch {
      port = null;
      return;
    }
    const again = retry > 0;
    port.onMessage.addListener((m) => {
      retry = 0;
      toPage(m);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      void chrome.runtime.lastError;
      toPage({ type: "link", linked: false });
      // the service worker restarts now and then: come back, and the page sends its state again
      if (active && alive()) setTimeout(connect, Math.min(4000, 300 * 2 ** retry++));
    });
    // after a reconnect the page repeats what it is showing
    if (again) toPage({ type: "hello", version: VERSION });
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m !== "object" || m.wp !== "page" || typeof m.type !== "string") return;
    if (m.type === "hello") {
      if (!active) {
        active = true;
        document.documentElement.dataset.wpExt = VERSION;
        connect();
      }
      toPage({ type: "hello", version: VERSION });
      return;
    }
    if (!active || !port) return;
    const { wp: _wp, ...rest } = m;
    try {
      port.postMessage(rest);
    } catch {
      /* the port closed in between: the reconnect repeats the state */
    }
  });

  toPage({ type: "ready", version: VERSION });
})();
