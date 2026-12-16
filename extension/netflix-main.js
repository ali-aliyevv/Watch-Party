/*
 * Runs inside Netflix's own page. Netflix's player breaks when a script sets video.currentTime,
 * so time is read and jumps are made through the player's own API. The extension's script asks
 * over a DOM event (answered synchronously) and never touches anything else here.
 */
(() => {
  if (window.__wpNetflix) return;
  window.__wpNetflix = true;

  function player() {
    try {
      const vp = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
      if (!vp) return null;
      const ids = vp.getAllPlayerSessionIds?.() ?? [];
      const id = ids.find((s) => String(s).startsWith("watch")) ?? ids[ids.length - 1];
      return id ? vp.getVideoPlayerBySessionId(id) : null;
    } catch {
      return null;
    }
  }

  document.addEventListener("wp:nf:q", (e) => {
    let req;
    try {
      req = JSON.parse(e.detail);
    } catch {
      return;
    }
    const res = { id: req.id, ok: false };
    const p = player();
    try {
      if (p) {
        if (req.cmd === "state") {
          res.time = p.getCurrentTime();
          res.duration = p.getDuration();
          res.paused = p.isPaused();
          res.movie = typeof p.getMovieId === "function" ? String(p.getMovieId()) : null;
          res.ok = Number.isFinite(res.time);
        } else if (req.cmd === "seek") {
          p.seek(Math.max(0, Math.round(req.value)));
          res.ok = true;
        } else if (req.cmd === "play") {
          p.play();
          res.ok = true;
        } else if (req.cmd === "pause") {
          p.pause();
          res.ok = true;
        }
      }
    } catch {
      res.ok = false;
    }
    document.dispatchEvent(new CustomEvent("wp:nf:a", { detail: JSON.stringify(res) }));
  });
})();
