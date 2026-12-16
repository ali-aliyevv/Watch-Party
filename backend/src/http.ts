import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express, { type Express } from "express";
import { nanoid } from "nanoid";
import { z } from "zod";
import { config } from "./config.js";
import { registerExtension } from "./extension.js";
import { hashPassword, memberIdFromSecret, now, preview, setMedia } from "./logic.js";
import { MediaError, parseInput, resolveMedia, searchYouTube } from "./media.js";
import * as store from "./store.js";

/** At most `max` calls per `windowMs` from one address. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip ?? "?";
    const t = Date.now();
    const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= max) {
      res.status(429).json({ error: "rate" });
      return;
    }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value!);
    next();
  };
}

const online = (id: string) => store.peekRuntime(id)?.sockets.size ?? 0;

export function registerHttp(app: Express) {
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, rooms: [...store.all()].length });
  });

  app.get("/api/config", (_req, res) => {
    res.json({ iceServers: config.iceServers, search: !!config.youtubeApiKey });
  });

  app.get("/api/rooms", (req, res) => {
    const q = String(req.query.q ?? "").trim().toLowerCase();
    const list = [...store.all()]
      .filter((r) => r.settings.visibility === "public" && online(r.id) > 0)
      .map((r) => preview(r, online(r.id)))
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.playing?.title.toLowerCase().includes(q))
      .sort((a, b) => b.online - a.online)
      .slice(0, 60);
    res.json(list);
  });

  app.post("/api/rooms", limiter(12, 10 * 60_000), async (req, res) => {
    const body = z.object({
      name: z.string().trim().max(60).default(""),
      visibility: z.enum(["public", "unlisted"]).default("public"),
      password: z.string().max(128).optional(),
      secret: z.string().min(16).max(200),
      ownerName: z.string().trim().max(32).default(""),
      input: z.string().trim().max(2000).optional(),
    }).safeParse(req.body ?? {});
    if (!body.success) {
      res.status(400).json({ error: "invalid" });
      return;
    }
    const d = body.data;
    const ownerId = memberIdFromSecret(d.secret);
    let media = null;
    if (d.input) {
      const parsed = parseInput(d.input);
      if (!parsed || parsed.type !== "media") {
        res.status(400).json({ error: parsed?.type === "playlist" ? "playlist" : "unsupported" });
        return;
      }
      try {
        const ref = await resolveMedia(parsed);
        media = { ...ref, id: nanoid(10), addedBy: ownerId, addedByName: d.ownerName, addedAt: now() };
      } catch (err) {
        if (err instanceof MediaError) {
          res.status(400).json({ error: err.code });
          return;
        }
        throw err;
      }
    }
    const room = store.create({
      name: d.name,
      visibility: d.visibility,
      ownerId,
      passwordHash: d.password ? hashPassword(d.password) : null,
    });
    if (media) setMedia(room, media, { play: true, lead: 4000 });
    store.touch(room);
    res.status(201).json({ id: room.id });
  });

  app.get("/api/rooms/:id", (req, res) => {
    const room = store.get(String(req.params.id).toLowerCase());
    if (!room) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    const n = online(room.id);
    res.json({ ...preview(room, n), full: n >= room.settings.maxMembers });
  });

  app.get("/api/resolve", limiter(60, 60_000), async (req, res) => {
    const parsed = parseInput(String(req.query.input ?? ""));
    if (!parsed) {
      res.status(400).json({ error: "unsupported" });
      return;
    }
    if (parsed.type === "playlist") {
      res.json({ playlist: parsed.list });
      return;
    }
    try {
      res.json(await resolveMedia(parsed));
    } catch (err) {
      res.status(400).json({ error: err instanceof MediaError ? err.code : "unsupported" });
    }
  });

  app.get("/api/search", limiter(30, 60_000), async (req, res) => {
    const q = String(req.query.q ?? "").trim().slice(0, 120);
    if (!config.youtubeApiKey) {
      res.status(501).json({ error: "search-off" });
      return;
    }
    if (!q) {
      res.json([]);
      return;
    }
    try {
      res.json(await searchYouTube(q, config.youtubeApiKey));
    } catch (err) {
      console.warn("search failed:", (err as Error).message);
      res.status(502).json({ error: "search-failed" });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not-found" });
  });

  // the companion extension for Netflix and other sites, made for the address it is downloaded from
  registerExtension(app);

  // One port for everything: serve the built frontend when STATIC_DIR points at it.
  if (config.staticDir) {
    const dir = resolve(config.staticDir);
    if (existsSync(dir)) {
      app.use(express.static(dir, { index: false, maxAge: "1h" }));
      app.get("/{*path}", (_req, res) => res.sendFile(resolve(dir, "index.html")));
      console.log(`Serving the frontend from ${dir}`);
    } else {
      console.warn(`STATIC_DIR ${dir} does not exist`);
    }
  }
}
