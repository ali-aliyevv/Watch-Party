import { Clapperboard, Ellipsis, FaceSlightlySmilingPlus, ListPlus, Pencil, Pin, PinOff, Play, Reply, Send, Trash, X } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLang, useT } from "../i18n";
import type { Dict } from "../i18n/az";
import { act } from "../lib/actions";
import { clamp, clockTime, fmtList, fmtTime, parseTime, seatStyle } from "../lib/format";
import { looksPlayable, resolveLink, type Resolved } from "../lib/media";
import { socket } from "../lib/socket";
import { sysText } from "../lib/sys";
import type { ChatMessage, Member, ReactionId } from "../lib/types";
import { useProfile } from "../store/profile";
import { useCan, useIsMod, useRoom } from "../store/room";
import { toast, useUi } from "../store/ui";
import { playback } from "../stage/control";
import { REACTIONS, ReactionIcon } from "./Icon";
import Menu from "./Menu";
import Seat from "./Seat";

const TOKENS = /(https?:\/\/[^\s<>"']+)|(@[\p{L}\p{N}_.-]{2,32})|(\b(?:\d{1,2}:)?[0-5]?\d:[0-5]\d\b)/gu;

function RichText({ text, myName, canSeek }: { text: string; myName: string; canSeek: boolean }) {
  const t = useT();
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKENS)) {
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    const [whole, url, mention, time] = m;
    if (url) {
      out.push(
        <a key={i} href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-fg underline decoration-line-2 underline-offset-2 hover:decoration-fg-2">
          {url}
        </a>,
      );
    } else if (mention) {
      const me = myName && mention.slice(1).toLocaleLowerCase() === myName.split(/\s/)[0].toLocaleLowerCase();
      out.push(
        <span key={i} className={me ? "rounded-sm bg-accent/15 px-0.5 text-accent" : "text-fg"}>
          {mention}
        </span>,
      );
    } else if (time) {
      const sec = parseTime(time);
      out.push(
        canSeek && sec !== null ? (
          <button key={i} type="button" className="tnum text-fg underline decoration-dotted underline-offset-2" title={t.jumpTo(time)} onClick={() => void playback.seek(sec)}>
            {time}
          </button>
        ) : (
          <span key={i} className="tnum">{time}</span>
        ),
      );
    } else out.push(whole);
    last = i + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** A playable link in chat becomes a card you can queue in one click. */
function LinkCard({ url }: { url: string }) {
  const t = useT();
  const canQueue = useCan("queue");
  const canPlayback = useCan("playback");
  const [r, setR] = useState<Resolved | null>(null);
  useEffect(() => {
    let live = true;
    void resolveLink(url).then((v) => live && setR(v));
    return () => {
      live = false;
    };
  }, [url]);
  if (!r || (!canQueue && !canPlayback)) return null;
  return (
    <div className="mt-2 flex max-w-[340px] gap-3 rounded-md border border-line bg-ground p-2">
      {r.thumb ? (
        <img src={r.thumb} alt="" className="aspect-video w-24 shrink-0 rounded-sm object-cover" loading="lazy" />
      ) : (
        <span className="grid aspect-video w-24 shrink-0 place-items-center rounded-sm bg-raised text-fg-3">
          <Clapperboard size={18} strokeWidth={1.5} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm">{r.title}</p>
        <div className="mt-1.5 flex gap-1">
          {canQueue && (
            <button type="button" className="btn btn-sm btn-raised" onClick={async () => (await act("queue:add", { input: url })) && toast(t.addToQueue)}>
              <ListPlus size={14} strokeWidth={1.5} />
              <span className="sr-only sm:not-sr-only">{t.addToQueue}</span>
            </button>
          )}
          {canPlayback && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void act("queue:add", { input: url, playNow: true })}>
              <Play size={14} strokeWidth={1.5} />
              {t.playNow}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface ItemProps {
  m: ChatMessage;
  grouped: boolean;
  me: string;
  myName: string;
  isMod: boolean;
  canSeek: boolean;
  names: Record<string, string>;
  lang: string;
  onReply: (m: ChatMessage) => void;
  onEdit: (m: ChatMessage) => void;
  pinnedId: string | null;
}

const MessageItem = memo(function MessageItem({ m, grouped, me, myName, isMod, canSeek, names, lang, onReply, onEdit, pinnedId }: ItemProps) {
  const t = useT();
  if (m.type === "system") {
    const text = sysText(t, m);
    const momentT = m.sys?.key === "moment" ? Number(m.sys.p.t) : null;
    // the time inside "Ali marked 3:18" is itself the way back to it
    const time = momentT !== null && canSeek ? fmtTime(momentT) : "";
    const at = time ? text.indexOf(time) : -1;
    return (
      <li className="px-4 py-1.5 text-center text-sm text-fg-3">
        {at < 0 ? (
          text
        ) : (
          <>
            {text.slice(0, at)}
            <button type="button" className="tnum text-fg-2 underline decoration-dotted underline-offset-2" title={t.jumpTo(time)} onClick={() => void playback.seek(momentT!)}>
              {time}
            </button>
            {text.slice(at + time.length)}
          </>
        )}
      </li>
    );
  }
  const mine = m.userId === me;
  const mentionsMe = !mine && !!myName && new RegExp(`@${myName.split(/\s/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(m.text);
  const repliesToMe = !!m.replyTo && !mine && m.replyTo.name === myName;
  const url = m.deleted ? null : (m.text.match(/https?:\/\/[^\s<>"']+/)?.[0] ?? null);
  const reactions = Object.entries(m.reactions) as [ReactionId, string[]][];
  const hue = m.hue ?? 30;

  return (
    <li
      tabIndex={-1}
      className={`msg group relative px-4 ${grouped ? "pt-0.5" : "pt-3"} pb-0.5 ${mentionsMe || repliesToMe ? "msg-mention" : ""}`}
      aria-label={`${m.name}: ${m.deleted ? t.deletedMessage : m.text}`}
    >
      <div className="flex gap-2.5">
        <div className="w-7 shrink-0">{!grouped && <Seat name={m.name ?? "?"} hue={hue} size={28} />}</div>
        <div className="min-w-0 flex-1">
          {!grouped && (
            <div className="flex items-baseline gap-2">
              <span className="name-tint truncate text-sm font-medium" style={seatStyle(hue)}>{m.name}</span>
              <time className="tnum shrink-0 text-xs text-fg-3" dateTime={new Date(m.at).toISOString()}>{clockTime(m.at, lang)}</time>
              {m.mediaTime !== null && (
                canSeek ? (
                  <button type="button" className="film-time" title={t.jumpTo(fmtTime(m.mediaTime))} onClick={() => void playback.seek(m.mediaTime!)}>
                    <Clapperboard size={11} strokeWidth={1.75} />
                    {fmtTime(m.mediaTime)}
                  </button>
                ) : (
                  <span className="film-time" title={t.saidAt(fmtTime(m.mediaTime))}>
                    <Clapperboard size={11} strokeWidth={1.75} />
                    {fmtTime(m.mediaTime)}
                  </span>
                )
              )}
            </div>
          )}
          {m.replyTo && !m.deleted && (
            <p className="mt-1 truncate border-l-2 border-line-2 pl-2 text-sm text-fg-3">
              <span className="text-fg-2">{m.replyTo.name}</span> {m.replyTo.text}
            </p>
          )}
          {m.deleted ? (
            <p className="text-sm text-fg-3">{t.deletedMessage}</p>
          ) : (
            <p className={`whitespace-pre-wrap break-words ${m.type === "me" ? "text-fg-2" : ""}`}>
              {m.type === "me" && <span className="name-tint mr-1" style={seatStyle(hue)}>{m.name}</span>}
              <RichText text={m.text} myName={myName} canSeek={canSeek} />
              {m.edited && <span className="ml-1.5 text-xs text-fg-3">({t.edited})</span>}
            </p>
          )}
          {url && looksPlayable(url) && <LinkCard url={url} />}
          {reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {reactions.map(([r, users]) => (
                <button
                  key={r}
                  type="button"
                  className="reaction-pill"
                  aria-pressed={users.includes(me)}
                  title={users.map((u) => names[u] ?? "?").join(", ")}
                  aria-label={`${t[`r_${r}`]}: ${users.length}`}
                  onClick={() => void act("chat:react", { id: m.id, r })}
                >
                  <ReactionIcon r={r} size={14} />
                  <span className="tnum">{users.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!m.deleted && (
        <div className="msg-actions">
          <Menu
            label={t.react}
            placement="top"
            align="end"
            trigger={(p) => (
              <button type="button" {...p} className="btn btn-ghost btn-icon btn-sm" aria-label={t.react} title={t.react}>
                <FaceSlightlySmilingPlus size={16} strokeWidth={1.5} />
              </button>
            )}
          >
            {(close) => (
              <div className="grid grid-cols-4 gap-1">
                {REACTIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="menuitem"
                    className="btn btn-ghost btn-icon reaction-btn"
                    aria-label={t[`r_${r}`]}
                    onClick={() => {
                      close();
                      void act("chat:react", { id: m.id, r });
                    }}
                  >
                    <ReactionIcon r={r} size={20} />
                  </button>
                ))}
              </div>
            )}
          </Menu>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t.reply} title={t.reply} onClick={() => onReply(m)}>
            <Reply size={16} strokeWidth={1.5} />
          </button>
          {(mine || isMod) && (
            <Menu
              label={t.more}
              placement="top"
              align="end"
              trigger={(p) => (
                <button type="button" {...p} className="btn btn-ghost btn-icon btn-sm" aria-label={t.more} title={t.more}>
                  <Ellipsis size={16} strokeWidth={1.5} />
                </button>
              )}
            >
              {(close) => (
                <>
                  {mine && (
                    <button type="button" role="menuitem" className="menu-item" onClick={() => { close(); onEdit(m); }}>
                      <Pencil size={16} strokeWidth={1.5} />
                      {t.edit}
                    </button>
                  )}
                  {isMod && (
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        close();
                        void act("chat:pin", { id: pinnedId === m.id ? null : m.id });
                      }}
                    >
                      {pinnedId === m.id ? <PinOff size={16} strokeWidth={1.5} /> : <Pin size={16} strokeWidth={1.5} />}
                      {pinnedId === m.id ? t.unpin : t.pin}
                    </button>
                  )}
                  <button type="button" role="menuitem" className="menu-item text-danger" onClick={() => { close(); void act("chat:delete", { id: m.id }); }}>
                    <Trash size={16} strokeWidth={1.5} />
                    {t.deleteMessage}
                  </button>
                </>
              )}
            </Menu>
          )}
        </div>
      )}
    </li>
  );
});

export default function Chat() {
  const t = useT();
  const lang = useLang();
  const chat = useRoom((s) => s.chat);
  const pinned = useRoom((s) => s.pinned);
  const me = useRoom((s) => s.me);
  const members = useRoom((s) => s.members);
  const myName = useRoom((s) => s.members[s.me]?.name ?? "");
  const isMod = useIsMod();
  const canPlayback = useCan("playback");
  const live = useRoom((s) => !!s.playback?.media && (s.playback.media.live || s.playback.media.kind === "screen"));
  const canSeek = canPlayback && !live;
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [newCount, setNewCount] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLUListElement>(null);
  const stick = useRef(true);

  const names = useMemo(() => Object.fromEntries(Object.values(members).map((m) => [m.id, m.name])), [members]);
  const lastId = chat[chat.length - 1]?.id;

  const toBottom = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
    setNewCount(0);
  };
  useLayoutEffect(() => {
    if (stick.current) toBottom();
    else setNewCount((n) => n + 1);
  }, [lastId]);
  // late images and link cards change the height: stay at the bottom if we were there
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => stick.current && list.current && (list.current.scrollTop = list.current.scrollHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onReply = useMemo(() => (m: ChatMessage) => {
    setEditing(null);
    setReplyTo(m);
    useUi.getState().focusComposer();
  }, []);
  const onEdit = useMemo(() => (m: ChatMessage) => {
    setReplyTo(null);
    setEditing(m);
    useUi.getState().focusComposer();
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {pinned && (
        <div className="flex items-start gap-2 border-b border-line bg-panel px-4 py-2.5">
          <Pin size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="mr-1 text-fg-3">{t.pinned}</span>
            <span className="name-tint mr-1" style={seatStyle(pinned.hue ?? 30)}>{pinned.name}</span>
            <span className="line-clamp-2 break-words">{pinned.text}</span>
          </p>
          {isMod && (
            <button type="button" className="btn btn-ghost btn-icon btn-sm -my-1" aria-label={t.unpin} title={t.unpin} onClick={() => void act("chat:pin", { id: null })}>
              <X size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={list}
          className="scroll-thin absolute inset-0 overflow-y-auto pb-2"
          onScroll={() => {
            const el = list.current!;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            if (stick.current && newCount) setNewCount(0);
          }}
        >
          {chat.length === 0 ? (
            <p className="grid h-full place-items-center px-8 text-center text-fg-3">{t.chatEmpty}</p>
          ) : (
            <ul ref={inner} role="log" aria-live="polite" aria-relevant="additions" className="pt-2">
              {chat.map((m, i) => {
                const prev = chat[i - 1];
                const grouped = !!prev && prev.type === "text" && m.type === "text" && prev.userId === m.userId && m.at - prev.at < 180_000 && !m.replyTo && !prev.deleted;
                return (
                  <MessageItem
                    key={m.id}
                    m={m}
                    grouped={grouped}
                    me={me}
                    myName={myName}
                    isMod={isMod}
                    canSeek={canSeek}
                    names={names}
                    lang={lang}
                    onReply={onReply}
                    onEdit={onEdit}
                    pinnedId={pinned?.id ?? null}
                  />
                );
              })}
            </ul>
          )}
        </div>
        {newCount > 0 && (
          <button type="button" className="btn btn-sm btn-light absolute bottom-3 left-1/2 -translate-x-1/2 shadow-pop" onClick={toBottom}>
            {t.newMessages}
          </button>
        )}
      </div>
      <Composer
        replyTo={replyTo}
        editing={editing}
        onCancel={() => {
          setReplyTo(null);
          setEditing(null);
        }}
        onEditLast={() => {
          const last = [...chat].reverse().find((m) => m.userId === me && m.type !== "system" && !m.deleted);
          if (last) onEdit(last);
        }}
        members={members}
        me={me}
      />
    </div>
  );
}

const COMMANDS = (t: Dict) => [
  { cmd: "/poll ", hint: t.cmdPoll },
  { cmd: "/roll ", hint: t.cmdRoll },
  { cmd: "/me ", hint: t.cmdMe },
  { cmd: "/skip", hint: t.cmdSkip },
  { cmd: "/moment ", hint: t.cmdMoment },
  { cmd: "/countdown ", hint: t.cmdCountdown },
];

interface ComposerProps {
  replyTo: ChatMessage | null;
  editing: ChatMessage | null;
  onCancel: () => void;
  onEditLast: () => void;
  members: Record<string, Member>;
  me: string;
}

function Composer({ replyTo, editing, onCancel, onEditLast, members, me }: ComposerProps) {
  const t = useT();
  const lang = useLang();
  const canChat = useCan("chat");
  const isMod = useIsMod();
  const slowMode = useRoom((s) => s.settings?.slowMode ?? 0);
  const typing = useRoom((s) => s.typing);
  const focusNonce = useUi((s) => s.composerFocus);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const [slowUntil, setSlowUntil] = useState(0);
  const [, tick] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);

  useEffect(() => {
    if (focusNonce) box.current?.focus();
  }, [focusNonce]);
  useEffect(() => {
    if (editing) setValue(editing.text);
  }, [editing]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);
  useEffect(() => {
    if (slowUntil <= Date.now()) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [slowUntil]);
  const slowLeft = Math.max(0, Math.ceil((slowUntil - Date.now()) / 1000));

  /* suggestions: commands after "/", people after "@" */
  const caretText = value;
  const mentionMatch = caretText.match(/(^|\s)@([\p{L}\p{N}_.-]{0,32})$/u);
  const suggestions = useMemo(() => {
    if (/^\/\S*$/.test(value)) return COMMANDS(t).filter((c) => c.cmd.startsWith(value.toLowerCase())).map((c) => ({ key: c.cmd, label: c.cmd.trim(), hint: c.hint, insert: c.cmd }));
    if (mentionMatch) {
      const q = mentionMatch[2].toLocaleLowerCase(lang);
      return Object.values(members)
        .filter((m) => m.online && m.id !== me && m.name.toLocaleLowerCase(lang).startsWith(q))
        .slice(0, 6)
        .map((m) => ({ key: m.id, label: `@${m.name.split(/\s/)[0]}`, hint: m.name, insert: null as string | null, hue: m.hue }));
    }
    return [];
  }, [value, members, me, lang, t, mentionMatch]);
  useEffect(() => setActive(0), [suggestions.length]);

  const apply = (i: number) => {
    const s = suggestions[i];
    if (!s) return;
    if (s.insert) setValue(s.insert);
    else setValue(value.replace(/@([\p{L}\p{N}_.-]{0,32})$/u, `${s.label} `));
    box.current?.focus();
  };

  const clear = () => {
    setValue("");
    onCancel();
  };

  async function send() {
    const text = value.trim();
    if (!text || busy || slowLeft > 0) return;
    setBusy(true);
    try {
      if (editing) {
        if (text !== editing.text && (await act("chat:edit", { id: editing.id, text }))) clear();
        else if (text === editing.text) clear();
        return;
      }
      const cmd = text.match(/^\/(\w+)(?:\s+([\s\S]*))?$/);
      if (cmd) {
        const rest = (cmd[2] ?? "").trim();
        switch (cmd[1].toLowerCase()) {
          case "poll": {
            const parts = rest.split("|").map((s) => s.trim()).filter(Boolean);
            if (parts.length < 3) return toast(t.cmdPoll, "error");
            if (await act("poll:create", { question: parts[0].slice(0, 200), options: parts.slice(1, 9).map((o) => o.slice(0, 100)), multi: false })) {
              clear();
              useUi.getState().setTab("polls");
            }
            return;
          }
          case "skip":
          case "next":
            if (await act("queue:next")) clear();
            return;
          case "moment":
            if (await act("moment:add", { note: rest.slice(0, 120) })) {
              toast(t.momentSaved);
              clear();
            }
            return;
          case "countdown":
            if (await act("playback:countdown", { seconds: Math.round(clamp(Number(rest) || 5, 3, 10)) })) clear();
            return;
          case "help":
            setValue("/");
            return;
        }
      }
      const res = await act("chat:send", { text: text.slice(0, 1000), replyTo: replyTo?.id });
      if (res) {
        clear();
        if (slowMode > 0 && !isMod) setSlowUntil(Date.now() + slowMode * 1000);
      }
    } finally {
      setBusy(false);
    }
  }

  const typingNames = Object.entries(typing)
    .filter(([id]) => id !== me)
    .map(([, v]) => v.name);
  const typingText = typingNames.length
    ? t.typing(fmtList(typingNames.length > 3 ? [...typingNames.slice(0, 2), t.andMore(typingNames.length - 2)] : typingNames, lang))
    : "";

  if (!canChat) {
    return <p className="border-t border-line px-4 py-4 text-center text-sm text-fg-3">{t.chatRestricted}</p>;
  }

  return (
    <form
      className="border-t border-line px-3 pt-2 pb-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {(replyTo || editing) && (
        <div className="mb-2 flex items-center gap-2 rounded-md bg-panel px-3 py-1.5 text-sm">
          {editing ? <Pencil size={14} strokeWidth={1.5} className="text-fg-3" /> : <Reply size={14} strokeWidth={1.5} className="text-fg-3" />}
          <span className="min-w-0 flex-1 truncate text-fg-2">
            {editing ? t.edit : t.replyingTo(replyTo!.name ?? "")}
            {replyTo && <span className="ml-2 text-fg-3">{replyTo.text}</span>}
          </span>
          <button type="button" className="btn btn-ghost btn-icon btn-sm -my-1 -mr-2" aria-label={t.cancelReply} onClick={clear}>
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      )}
      <div className="relative">
        {suggestions.length > 0 && (
          <ul className="menu absolute right-0 bottom-full left-0 mb-2 max-w-none" role="listbox" aria-label={t.commandsTitle}>
            {suggestions.map((s, i) => (
              <li key={s.key} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  className={`menu-item ${i === active ? "bg-raised-2" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => apply(i)}
                >
                  <span className="font-medium">{s.label}</span>
                  <span className="truncate text-sm text-fg-3">{s.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="composer" className="visually-hidden">{t.messagePlaceholder}</label>
          <textarea
            id="composer"
            ref={box}
            rows={1}
            className="field scroll-thin max-h-32 min-h-10 flex-1 py-2.5 leading-5"
            placeholder={slowLeft > 0 ? t.slowWait(slowLeft) : t.messagePlaceholder}
            value={value}
            maxLength={1000}
            onChange={(e) => {
              setValue(e.target.value);
              const now = Date.now();
              if (e.target.value && now - lastTyping.current > 2500) {
                lastTyping.current = now;
                socket.emit("chat:typing", {});
              }
            }}
            onKeyDown={(e) => {
              if (suggestions.length) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
                  return;
                }
                if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && suggestions[active] && suggestions[active].label !== value.trim())) {
                  e.preventDefault();
                  apply(active);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              } else if (e.key === "Escape" && (replyTo || editing || value)) {
                e.preventDefault();
                e.stopPropagation();
                clear();
              } else if (e.key === "ArrowUp" && !value) {
                e.preventDefault();
                onEditLast();
              }
            }}
          />
          <button type="submit" className="btn btn-light btn-icon" disabled={!value.trim() || busy || slowLeft > 0} aria-label={t.send} title={t.send}>
            <Send size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
      <p className="mt-1.5 h-4 truncate text-xs text-fg-3" aria-live="polite">{typingText}</p>
    </form>
  );
}
