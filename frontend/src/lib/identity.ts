/* A private device secret. The server only ever shows a hash of it, so copying a member id grants nothing. */
export function deviceSecret(): string {
  let s = localStorage.getItem("wp:secret");
  if (!s || s.length < 32) {
    // getRandomValues works on plain http too, unlike crypto.randomUUID
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    s = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("wp:secret", s);
  }
  return s;
}

export interface RecentRoom { id: string; name: string; at: number; title?: string | null; thumb?: string | null }

export function recentRooms(): RecentRoom[] {
  try {
    return JSON.parse(localStorage.getItem("wp:recent") ?? "[]") as RecentRoom[];
  } catch {
    return [];
  }
}

export function rememberRoom(r: RecentRoom) {
  const list = [r, ...recentRooms().filter((x) => x.id !== r.id)].slice(0, 8);
  localStorage.setItem("wp:recent", JSON.stringify(list));
}

export function forgetRoom(id: string) {
  localStorage.setItem("wp:recent", JSON.stringify(recentRooms().filter((x) => x.id !== id)));
}
