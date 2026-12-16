import { loadApi } from "../players/youtube";

interface PlaylistPlayer { getPlaylist?: () => string[] | null; destroy: () => void }

/** Reads the video ids of a YouTube playlist through a hidden player: no API key needed. */
export async function readPlaylist(list: string): Promise<string[]> {
  await loadApi();
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-20px;top:-20px;width:2px;height:2px;opacity:0;pointer-events:none";
  const el = document.createElement("div");
  holder.appendChild(el);
  document.body.appendChild(holder);
  try {
    return await new Promise<string[]>((resolve, reject) => {
      let tries = 0;
      const Player = window.YT!.Player as unknown as new (el: HTMLElement, o: unknown) => PlaylistPlayer;
      const player: PlaylistPlayer = new Player(el, {
        width: 2,
        height: 2,
        playerVars: { listType: "playlist", list, autoplay: 0, controls: 0 },
        events: {
          onReady: () => {
            const poll = () => {
              const ids = player.getPlaylist?.();
              if (ids?.length) {
                resolve(ids);
                player.destroy();
              } else if (++tries > 30) {
                reject(new Error("playlist"));
                player.destroy();
              } else setTimeout(poll, 300);
            };
            poll();
          },
          onError: () => reject(new Error("playlist")),
        },
      });
      setTimeout(() => reject(new Error("playlist")), 15_000);
    });
  } finally {
    holder.remove();
  }
}

/** The length of a local file, read from its metadata. */
export function probeDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (d: number | null) => {
      v.removeAttribute("src");
      v.load();
      resolve(d);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 6000);
    v.src = url;
  });
}
