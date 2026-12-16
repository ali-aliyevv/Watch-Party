import {
  ArrowDown, ArrowUp, ChevronDown, Clapperboard, Ellipsis, Globe, GripVertical, ListMusic, ListPlus, LoaderCircle, Monitor, MonitorPlay, Play,
  RotateCcwClock, Search, Shuffle, Trash, Tv, Upload, X,
} from "lucide-react";
import { useRef, useState } from "react";
import { errorText, useT } from "../i18n";
import { act } from "../lib/actions";
import { useConfig } from "../lib/config";
import { fmtTime } from "../lib/format";
import { thumbOf } from "../lib/media";
import { probeDuration, readPlaylist } from "../lib/playlist";
import { api, request, RequestError } from "../lib/socket";
import type { Media, MediaKind, QueueItem } from "../lib/types";
import { useCan, useIsMod, useRoom } from "../store/room";
import { toast } from "../store/ui";
import Menu from "./Menu";

interface SearchResult { kind: MediaKind; src: string; title: string; thumb: string | null; channel: string }

const KIND_ICON: Record<MediaKind, typeof Clapperboard> = {
  youtube: Clapperboard, vimeo: Clapperboard, twitch: Tv, soundcloud: ListMusic, file: Clapperboard, local: Upload, screen: Monitor,
  netflix: MonitorPlay, web: Globe,
};

export function Thumb({ media, className = "w-16" }: { media: Pick<Media, "kind" | "src" | "thumb">; className?: string }) {
  const src = thumbOf(media);
  const Icon = KIND_ICON[media.kind];
  return src ? (
    <img src={src} alt="" loading="lazy" className={`aspect-video shrink-0 rounded-sm bg-raised object-cover ${className}`} />
  ) : (
    <span className={`grid aspect-video shrink-0 place-items-center rounded-sm bg-raised text-fg-3 ${className}`}>
      <Icon size={16} strokeWidth={1.5} />
    </span>
  );
}

export default function Queue() {
  const t = useT();
  const queue = useRoom((s) => s.queue);
  const history = useRoom((s) => s.history);
  const media = useRoom((s) => s.playback?.media ?? null);
  const me = useRoom((s) => s.me);
  const voteSort = useRoom((s) => s.settings?.voteSort ?? false);
  const canQueue = useCan("queue");
  const canPlayback = useCan("playback");
  const isMod = useIsMod();
  const config = useConfig();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [playlist, setPlaylist] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const searchOn = !!config?.search;

  const isLink = (v: string) => /^https?:\/\//i.test(v) || /^(www\.)?(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|soundcloud\.com|netflix\.com)\//i.test(v);

  async function add(value: string, playNow = false) {
    const v = value.trim();
    if (!v) return;
    setBusy(true);
    try {
      await request("queue:add", { input: v, playNow });
      setInput("");
      setPlaylist(null);
      setResults(null);
    } catch (err) {
      const e = err instanceof RequestError ? err : new RequestError("server");
      if (e.code === "playlist" && typeof e.data.list === "string") setPlaylist(e.data.list);
      else toast(errorText(t, e.code), "error");
    } finally {
      setBusy(false);
    }
  }

  async function search(q: string) {
    setBusy(true);
    try {
      setResults(await api<SearchResult[]>(`/api/search?q=${encodeURIComponent(q)}`));
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.code : "search-failed"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function importList(list: string) {
    setImporting(true);
    try {
      const ids = await readPlaylist(list);
      const res = await request<{ count: number }>("queue:addMany", { inputs: ids.slice(0, 50).map((id) => `https://youtu.be/${id}`) });
      toast(t.playlistAdded(res.count));
      setPlaylist(null);
      setInput("");
    } catch (err) {
      toast(err instanceof RequestError ? errorText(t, err.code) : t.playlistFailed, "error");
    } finally {
      setImporting(false);
    }
  }

  async function addLocal(file: File) {
    const key = `${file.name}|${file.size}`;
    const url = URL.createObjectURL(file);
    useRoom.getState().setLocalFile(key, url);
    const duration = await probeDuration(url);
    await act("queue:add", { local: { name: file.name.slice(0, 255), size: file.size, ...(duration ? { duration } : {}) } });
  }

  const drop = (to: number) => {
    if (dragId) void act("queue:move", { id: dragId, to });
    setDragId(null);
    setOverIdx(null);
  };

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      {canQueue && (
        <div className="border-b border-line p-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = input.trim();
              if (!v || busy) return;
              if (searchOn && !isLink(v)) void search(v);
              else void add(v);
            }}
          >
            <label className="visually-hidden" htmlFor="queue-input">{t.addLabel}</label>
            <div className="relative min-w-0 flex-1">
              {searchOn && <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-3" />}
              <input
                id="queue-input"
                className={`field ${searchOn ? "pl-9" : ""}`}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setPlaylist(null);
                  if (!e.target.value) setResults(null);
                }}
                placeholder={searchOn ? t.searchPlaceholder : t.addPlaceholder}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <button type="submit" className="btn btn-light btn-icon" disabled={busy || !input.trim()} aria-label={t.add} title={t.add}>
              {busy ? <LoaderCircle size={16} strokeWidth={1.5} className="spin" /> : searchOn && input && !isLink(input) ? <Search size={16} strokeWidth={1.5} /> : <ListPlus size={16} strokeWidth={1.5} />}
            </button>
          </form>
          <div className="mt-2 flex items-center gap-2">
            <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={() => fileInput.current?.click()}>
              <Upload size={14} strokeWidth={1.5} />
              {t.addLocal}
            </button>
            <input ref={fileInput} type="file" accept="video/*,audio/*,.mkv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addLocal(f); }} />
          </div>
          {playlist && (
            <div className="mt-2 flex items-center gap-3 rounded-md bg-panel p-3">
              <ListMusic size={18} strokeWidth={1.5} className="shrink-0 text-fg-2" />
              <p className="min-w-0 flex-1 text-sm">{importing ? t.playlistImporting : t.playlistFound}</p>
              <button type="button" className="btn btn-sm btn-light" disabled={importing} onClick={() => void importList(playlist)}>
                {importing ? <LoaderCircle size={14} strokeWidth={1.5} className="spin" /> : null}
                {t.playlistImport}
              </button>
            </div>
          )}
        </div>
      )}

      {results && (
        <section className="border-b border-line py-2" aria-label={t.searchResults}>
          <div className="flex items-center px-4 py-1">
            <h3 className="flex-1 text-sm text-fg-2">{t.searchResults}</h3>
            <button type="button" className="btn btn-ghost btn-icon btn-sm -mr-2" aria-label={t.close} onClick={() => setResults(null)}>
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
          <ul>
            {results.map((r) => (
              <li key={r.src} className="flex items-center gap-3 px-4 py-2">
                <Thumb media={r} className="w-20" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm">{r.title}</p>
                  <p className="truncate text-xs text-fg-3">{r.channel}</p>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button type="button" className="btn btn-sm btn-raised btn-icon" aria-label={t.addToQueue} title={t.addToQueue} onClick={() => void add(`https://youtu.be/${r.src}`)}>
                    <ListPlus size={14} strokeWidth={1.5} />
                  </button>
                  {canPlayback && (
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" aria-label={t.playNow} title={t.playNow} onClick={() => void add(`https://youtu.be/${r.src}`, true)}>
                      <Play size={14} strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {media && (
        <section className="px-4 pt-4" aria-label={t.onScreen}>
          <h3 className="text-sm text-fg-2">{t.onScreen}</h3>
          <div className="mt-2 flex items-center gap-3">
            <Thumb media={media} className="w-24" />
            <div className="min-w-0">
              <p className="line-clamp-2">{media.title}</p>
              <p className="mt-0.5 truncate text-xs text-fg-3">{t.addedBy(media.addedByName)}</p>
            </div>
          </div>
        </section>
      )}

      <section className="pt-4" aria-label={t.upNext}>
        <div className="flex items-center gap-2 px-4">
          <h3 className="text-sm text-fg-2">
            {t.upNext}
            {queue.length > 0 && <span className="tnum ml-2 text-fg-3">{queue.length}</span>}
          </h3>
          {voteSort && queue.length > 1 && <span className="text-xs text-fg-3">{t.sortedByVotes}</span>}
          {isMod && queue.length > 1 && (
            <div className="ml-auto flex gap-1">
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t.shuffle} title={t.shuffle} onClick={() => void act("queue:shuffle")}>
                <Shuffle size={14} strokeWidth={1.5} />
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t.clearQueue} title={t.clearQueue} onClick={() => void act("queue:clear")}>
                <Trash size={14} strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>
        {queue.length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-3">{t.emptyQueue}</p>
        ) : (
          <ol className="mt-1 pb-2" onDragOver={(e) => dragId && e.preventDefault()}>
            {queue.map((item, i) => (
              <QueueRow
                key={item.id}
                item={item}
                index={i}
                last={queue.length - 1}
                me={me}
                isMod={isMod}
                canPlayback={canPlayback}
                dragging={dragId === item.id}
                over={overIdx === i && dragId !== item.id}
                onDragStart={() => setDragId(item.id)}
                onDragEnd={() => {
                  setDragId(null);
                  setOverIdx(null);
                }}
                onDragOver={() => setOverIdx(i)}
                onDrop={() => drop(i)}
              />
            ))}
          </ol>
        )}
      </section>

      {history.length > 0 && (
        <section className="border-t border-line py-2">
          <button type="button" className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-fg-2 hover:text-fg" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            <RotateCcwClock size={14} strokeWidth={1.5} />
            <span className="flex-1">{t.history}</span>
            <span className="tnum text-fg-3">{history.length}</span>
            <ChevronDown size={14} strokeWidth={1.5} className={`transition-transform ${showHistory ? "rotate-180" : ""}`} />
          </button>
          {showHistory && (
            <ul>
              {[...history].reverse().map((h) => (
                <li key={`${h.id}-${h.playedAt}`} className="flex items-center gap-3 px-4 py-2">
                  <Thumb media={h} />
                  <p className="line-clamp-2 min-w-0 flex-1 text-sm text-fg-2">{h.title}</p>
                  {canQueue && (
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t.replay} title={t.replay} onClick={() => void act("history:replay", { id: h.id })}>
                      <ListPlus size={14} strokeWidth={1.5} />
                    </button>
                  )}
                  {canPlayback && (
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t.playNow} title={t.playNow} onClick={() => void act("history:replay", { id: h.id, now: true })}>
                      <Play size={14} strokeWidth={1.5} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

interface RowProps {
  item: QueueItem;
  index: number;
  last: number;
  me: string;
  isMod: boolean;
  canPlayback: boolean;
  dragging: boolean;
  over: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: () => void;
  onDrop: () => void;
}

function QueueRow({ item, index, last, me, isMod, canPlayback, dragging, over, onDragStart, onDragEnd, onDragOver, onDrop }: RowProps) {
  const t = useT();
  const voted = item.votes.includes(me);
  const canRemove = isMod || item.addedBy === me;
  return (
    <li
      className={`group relative flex items-center gap-3 px-4 py-2 ${dragging ? "opacity-40" : ""} ${over ? "queue-over" : ""}`}
      draggable={isMod}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        if (!isMod) return;
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      {isMod && <GripVertical size={14} strokeWidth={1.5} className="-ml-2 shrink-0 cursor-grab text-fg-3" aria-hidden="true" />}
      <Thumb media={item} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm">{item.title}</p>
        <p className="mt-0.5 flex gap-2 text-xs text-fg-3">
          <span className="truncate">{t.addedBy(item.addedByName)}</span>
          {item.duration ? <span className="tnum shrink-0">{fmtTime(item.duration)}</span> : item.live ? <span className="shrink-0">{t.live}</span> : null}
        </p>
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-sm tnum shrink-0 px-2"
        aria-pressed={voted}
        aria-label={`${t.vote}: ${item.votes.length}`}
        title={t.vote}
        onClick={() => void act("queue:vote", { id: item.id })}
      >
        <ArrowUp size={14} strokeWidth={1.5} />
        {item.votes.length}
      </button>
      {(canPlayback || isMod || canRemove) && (
        <Menu
          label={item.title}
          trigger={(p) => (
            <button type="button" {...p} className="btn btn-ghost btn-icon btn-sm shrink-0" aria-label={t.more} title={t.more}>
              <Ellipsis size={16} strokeWidth={1.5} />
            </button>
          )}
        >
          {(close) => (
            <>
              {canPlayback && (
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); void act("queue:play", { id: item.id }); }}>
                  <Play size={16} strokeWidth={1.5} />
                  {t.playNow}
                </button>
              )}
              {isMod && index > 0 && (
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); void act("queue:move", { id: item.id, to: index - 1 }); }}>
                  <ArrowUp size={16} strokeWidth={1.5} />
                  {t.moveUp}
                </button>
              )}
              {isMod && index < last && (
                <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); void act("queue:move", { id: item.id, to: index + 1 }); }}>
                  <ArrowDown size={16} strokeWidth={1.5} />
                  {t.moveDown}
                </button>
              )}
              {canRemove && (
                <button type="button" role="menuitem" className="menu-item text-danger" onClick={() => { close(); void act("queue:remove", { id: item.id }); }}>
                  <Trash size={16} strokeWidth={1.5} />
                  {t.removeItem}
                </button>
              )}
            </>
          )}
        </Menu>
      )}
    </li>
  );
}
