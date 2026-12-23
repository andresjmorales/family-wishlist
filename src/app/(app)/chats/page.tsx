"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Dialog, PickPeople, Swatches } from "@/components/bits";
import { useFamily, type RoomRef } from "@/components/family";
import { RoomView, findRoom, roomTitle, unreadIn } from "@/components/room";
import { byId, current, sameSet } from "@/lib/people";

export default function Chats() {
  const { s } = useFamily();
  // The open conversation is in the address, so notifications can link to it,
  // and the phone's back button and the Messages tab both lead to the list.
  const wanted = useSearchParams().get("room");
  const [kind, ids = ""] = wanted?.split(":") ?? [];
  const open: RoomRef | null = kind === "sans" || kind === "dm" ? { kind, ids: ids.split(",").filter(Boolean) } : null;
  const fromList = useRef<string | null>(null);
  function setOpen(r: RoomRef) {
    const room = `${r.kind}:${r.ids.join()}`;
    if (room === wanted) return;
    fromList.current = open ? null : room;
    history.pushState(null, "", `/chats?room=${room}`);
  }
  const close = () => (fromList.current === wanted ? history.back() : history.replaceState(null, "", "/chats"));
  const [starting, setStarting] = useState<"dm" | "sans" | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const everyone: RoomRef = { kind: "sans", ids: [] };
  const sans: RoomRef[] = s.rooms.filter((r) => r.kind === "sans" && r.memberIds.length > 0).map((r) => ({ kind: "sans", ids: r.memberIds }));
  // Every person gets a room without them, whether or not anyone has used it.
  for (const m of current(s)) if (m.id !== s.me && !sans.some((r) => sameSet(r.ids, [m.id]))) sans.push({ kind: "sans", ids: [m.id] });
  const dms: RoomRef[] = s.rooms.filter((r) => r.kind === "dm").map((r) => ({ kind: "dm", ids: r.memberIds }));
  if (open?.kind === "dm" && !findRoom(s, open)) dms.unshift(open);
  if (open?.kind === "sans" && open.ids.length && !sans.some((r) => sameSet(r.ids, open.ids))) sans.unshift(open);

  const link = (r: RoomRef) => {
    const last = findRoom(s, r)?.last;
    const n = unreadIn(s, r);
    const faces = r.kind === "sans" ? r.ids : r.ids.filter((i) => i !== s.me);
    return (
      <li key={r.kind + r.ids.join()}>
        <button className="roomlink" aria-current={!!open && open.kind === r.kind && sameSet(open.ids, r.ids)} onClick={() => setOpen(r)}>
          {faces.length > 0 && <Swatches ids={faces} />}
          <span className="grow">
            <b>{roomTitle(s, r)}</b>
            <span className="small muted">{last ? `${last.authorId === s.me ? "You" : byId(s, last.authorId)?.name}: ${last.body}` : "No messages yet"}</span>
          </span>
          {n > 0 && <span className="count">{n}</span>}
        </button>
      </li>
    );
  };

  function start() {
    setOpen(starting === "dm" ? { kind: "dm", ids: [s.me, ...picked] } : { kind: "sans", ids: picked });
    setStarting(null);
    setPicked([]);
  }

  return (
    <div className={`chats${open ? " reading" : ""}`}>
      <div className="list">
        <h1>Messages</h1>
        <div className="row">
          <button className="btn sm" onClick={() => setStarting("dm")}>Message someone</button>
          <button className="btn sm" onClick={() => setStarting("sans")}>New group sans…</button>
        </div>
        <ul>{link(everyone)}</ul>
        <section><h3 style={{ padding: "0 0.6rem 0.3rem" }}>Without someone</h3><ul>{sans.map(link)}</ul></section>
        {dms.length > 0 && <section><h3 style={{ padding: "0 0.6rem 0.3rem" }}>Direct</h3><ul>{dms.map(link)}</ul></section>}
      </div>
      <div className="open">
        {open ? <RoomView key={open.kind + open.ids.join()} room={open} onClose={close} back="All messages" />
          : <div className="room" style={{ display: "grid", placeItems: "center" }}><p className="muted">Pick a conversation.</p></div>}
      </div>
      {starting && (
        <Dialog title={starting === "dm" ? "Message someone" : "Talk behind someone's back"} onClose={() => { setStarting(null); setPicked([]); }}>
          <PickPeople legend={starting === "dm" ? "Who's in it?" : "Who should be left out?"} value={picked} onChange={setPicked} without={[s.me]} hint={starting === "dm" ? "Only the people you pick can read it." : "Everyone else in the family can read it."} />
          <button className="btn primary" disabled={!picked.length} onClick={start}>Open the conversation</button>
        </Dialog>
      )}
    </div>
  );
}
