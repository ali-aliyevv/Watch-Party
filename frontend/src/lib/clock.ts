import { request } from "./socket";

/* NTP-style estimate of the server clock: the sample with the shortest round trip wins. */
let offset = 0;
let rtt = 0;

export const serverNow = () => Date.now() + offset;
export const clockRtt = () => rtt;

/** Seeds the offset from a snapshot before the first ping comes back. */
export function seedClock(serverTime: number) {
  if (rtt === 0) offset = serverTime - Date.now();
}

export async function syncClock(samples = 6) {
  const results: { rtt: number; offset: number }[] = [];
  for (let i = 0; i < samples; i++) {
    const t0 = Date.now();
    try {
      const server = await request<number>("time:sync", t0, 4000);
      const t1 = Date.now();
      results.push({ rtt: t1 - t0, offset: server - (t0 + t1) / 2 });
    } catch {
      /* a lost ping is just skipped */
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  if (!results.length) return;
  results.sort((a, b) => a.rtt - b.rtt);
  const best = results.slice(0, Math.min(3, results.length));
  offset = best.reduce((s, r) => s + r.offset, 0) / best.length;
  rtt = best[0].rtt;
}
