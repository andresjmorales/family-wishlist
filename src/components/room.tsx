"use client";

import { useEffect, useRef, useState } from "react";
import { byId, current, giftName, label, sameSet } from "@/lib/people";
import type { Item, Message, State } from "@/lib/types";
import { Swatch } from "./bits";
import { call, useFamily, type RoomRef } from "./family";

export function roomTitle(s: State, room: RoomRef): string {
  if (room.kind === "sans") return room.ids.length ? `Sans ${label(s, room.ids)}` : "Everyone";
  return label(s, room.ids.filter((i) => i !== s.me));
}

export const findRoom = (s: State, r: RoomRef) => s.rooms.find((x) => x.kind === r.kind && sameSet(x.memberIds, r.ids));
export const unreadIn = (s: State, r: RoomRef) => findRoom(s, r)?.unread ?? 0;

export function RoomView({ room, item = null, onClose, back, closeClass }: { room: RoomRef; item?: Item | null; onClose: () => void; back?: string; closeClass?: string }) {
  const { s, act, say } = useFamily();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [about, setAbout] = useState<Item | null>(item);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const ids = room.ids.join(",");
  const info = findRoom(s, room);
  const lastAt = info?.last?.at;
  const unread = info?.unread ?? 0;

  useEffect(() => {
    setAbout(item);
    if (item) box.current?.focus();
  }, [item]);

  useEffect(() => {
    let live = true;
    call<Message[]>(`/api/messages?kind=${room.kind}&ids=${ids}`)
      .then((m) => live && setMessages(m))
      .catch((e) => live && e.code !== "switched" && say(e.message));
    return () => { live = false; };
  }, [room.kind, ids, lastAt, say]);

  const lastId = messages?.at(-1)?.id;
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lastId]);
  useEffect(() => {
    // Only counts as read if this room is actually on screen.
    if (!lastId || !unread || !log.current?.offsetParent) return;
    act({ type: "markRead", kind: room.kind, memberIds: ids ? ids.split(",") : [], lastId });
  }, [lastId, unread, act, room.kind, ids]);

  const readers = room.kind === "sans" ? current(s).filter((m) => !room.ids.includes(m.id)).map((m) => m.id) : room.ids;

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await act({ type: "say", kind: room.kind, memberIds: room.ids, body: text, itemId: about?.id ?? null });
    setSending(false);
    if (ok) { setText(""); setAbout(null); }
    box.current?.focus();
  }

  return (
    <section className="room" aria-label={roomTitle(s, room)}>
      <header>
        <div className="grow">
          {back && (
            <button className="btn sm back" onClick={onClose}>
              <svg aria-hidden viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 8H2.5M7 3 2 8l5 5" /></svg>
              {back}
            </button>
          )}
          <h2>{roomTitle(s, room)}</h2>
          <p className="small muted">Read by {label(s, readers, { you: true }).replace(/^You/, "you")}</p>
        </div>
        {closeClass !== undefined && <button className={`btn quiet sm ${closeClass}`} onClick={onClose}>Close</button>}
      </header>
      <div className="log" ref={log}>
        {messages?.length === 0 && <p className="muted small">{room.kind === "sans" && room.ids.length ? `Nobody's said anything yet. ${label(s, room.ids)} can't see this conversation.` : "Nobody's said anything yet."}</p>}
        {messages?.map((m, i) => {
          const by = byId(s, m.authorId);
          const gift = m.itemId ? s.items.find((x) => x.id === m.itemId) : null;
          const isMe = m.authorId === s.me;
          const prev = messages[i - 1];
          const newRun = prev?.authorId !== m.authorId || Date.parse(m.at) - Date.parse(prev.at) > 3_600_000;
          return (
            <div key={m.id} className={`msg${isMe ? " me" : ""}`}>
              {newRun && (
                <div className="by">
                  {!isMe && by && <Swatch wrap={by.wrap} />}
                  {!isMe && <b>{by?.name}</b>}
                  <time dateTime={m.at} suppressHydrationWarning>{new Date(m.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                </div>
              )}
              <div className="bubble">
                {gift && <div className="about-gift">{giftName(gift)}</div>}
                {m.body}
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(); }}>
        {about && (
          <div className="about-gift">
            <span className="grow">About: {giftName(about)}</span>
            <button type="button" className="btn quiet sm" onClick={() => setAbout(null)}>Remove</button>
          </div>
        )}
        <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-end" }}>
          <textarea ref={box} rows={1} aria-label={`Message ${roomTitle(s, room)}`} placeholder="Write a message" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <button className="btn primary" disabled={!text.trim() || sending}>Send</button>
        </div>
      </form>
    </section>
  );
}
