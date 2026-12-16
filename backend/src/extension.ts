import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import zlib from "node:zlib";
import type { Express, Request } from "express";

/*
 * The companion extension, packed on request. Its manifest names the address it was downloaded from,
 * so the extension talks to this WatchParty and to no other page (a custom domain works the same way).
 */

/** The repository's extension folder, next to backend/. */
const DIR = resolve(process.env.EXTENSION_DIR ?? "../extension");
const BRIDGE = "bridge.js";

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function listFiles(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listFiles(path, out);
    else out.push(path);
  }
  return out;
}

// a fixed date keeps the file the same from one download to the next: 2026-01-01 00:00
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** A plain ZIP (deflate), without a top folder: "Extract all" makes the folder, the manifest sits inside it. */
function zip(entries: { name: string; data: Buffer }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const fileName = Buffer.from(name, "utf8");
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    locals.push(local, fileName, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, fileName);
    offset += local.length + fileName.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

interface Packed {
  version: string;
  zip: Buffer;
}
const cache = new Map<string, Packed>();

/** The host part of the address the page was loaded from, if it is a plain host name. */
function hostOf(req: Request): string | null {
  const host = (req.hostname ?? "").toLowerCase();
  return /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

function pack(host: string | null): Packed {
  const files = listFiles(DIR);
  // a changed file makes a new package, so an edited extension needs no server restart
  const stamp = files.reduce((t, f) => Math.max(t, statSync(f).mtimeMs), 0);
  const key = `${host ?? ""}|${stamp}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const manifest = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8")) as {
    version: string;
    content_scripts?: { matches: string[]; js?: string[] }[];
  };
  const bridge = manifest.content_scripts?.find((c) => c.js?.includes(BRIDGE));
  if (bridge && host) bridge.matches = [...new Set([...bridge.matches, `*://${host}/*`])];

  const entries = files.map((f) => {
    const name = relative(DIR, f).split(sep).join("/");
    return { name, data: name === "manifest.json" ? Buffer.from(JSON.stringify(manifest, null, 2) + "\n") : readFileSync(f) };
  });
  const packed = { version: manifest.version, zip: zip(entries) };
  if (cache.size >= 16) cache.delete(cache.keys().next().value as string);
  cache.set(key, packed);
  return packed;
}

export function registerExtension(app: Express) {
  app.get("/watchparty-extension.zip", (req, res) => {
    try {
      const { zip: body } = pack(hostOf(req));
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="watchparty-extension.zip"');
      res.setHeader("Cache-Control", "no-cache");
      res.send(body);
    } catch (err) {
      console.warn("extension package failed:", (err as Error).message);
      res.status(404).json({ error: "not-found" });
    }
  });

  /** What the download holds, so the page can tell an older installed copy. */
  app.get("/watchparty-extension.json", (req, res) => {
    try {
      const { version, zip: body } = pack(hostOf(req));
      res.setHeader("Cache-Control", "no-cache");
      res.json({ version, size: body.length });
    } catch {
      res.status(404).json({ error: "not-found" });
    }
  });
}
