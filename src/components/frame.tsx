"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { byId, current, forPath, label, sameSet } from "@/lib/people";
import { Swatch, Swatches } from "./bits";
import { useFamily } from "./family";
import { RoomView, roomTitle, unreadIn } from "./room";

export function Frame({ children }: { children: React.ReactNode }) {
  const { s, dock, dockOpen, openRoom, closeRoom, pinned } = useFamily();
  const path = usePathname();
  const unread = s.rooms.reduce((n, r) => n + r.unread, 0);
  const inStore = s.items.flatMap((i) => i.claims ?? []).filter((c) => c.inStore).length;
  const nav = [
    { href: "/", text: "Home", short: "Home" },
    { href: "/plans", text: "Gift plans", short: "Plans" },
    { href: "/store", text: "The store", short: "Store", count: inStore, soft: true },
    { href: "/chats", text: "Messages", short: "Messages", count: unread },
    { href: "/people", text: "Family", short: "Family" },
  ];
  const me = byId(s, s.me)!;
  const others = current(s).filter((m) => m.id !== s.me);
  const pairs = s.units.map((u) => current(s).filter((m) => m.unitId === u.id).map((m) => m.id)).filter((ids) => ids.length > 1);
  const here = (href: string) => (path === href ? "page" as const : undefined);
  const atPinned = pinned && dock && dock.room.kind === pinned.kind && sameSet(dock.room.ids, pinned.ids);

  return (
    <div className={`app${dock ? " docked" : ""}`}>
      <nav className="rail" aria-label="Main">
        <Link href="/" className="family">{s.family.name}</Link>
        <div>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="navlink" aria-current={here(n.href)}>
              {n.text}
              {!!n.count && (n.soft ? <span className="chip" style={{ marginLeft: "auto" }}>{n.count}</span> : <span className="count">{n.count}</span>)}
            </Link>
          ))}
        </div>
        <div>
          <h2>Your list</h2>
          <Link href={forPath([s.me])} className="navlink" aria-current={here(forPath([s.me]))}><Swatch wrap={me.wrap} />{me.name}</Link>
        </div>
        <div>
          <h2>Everyone else</h2>
          {others.map((m) => (
            <Link key={m.id} href={forPath([m.id])} className="navlink" aria-current={here(forPath([m.id]))}><Swatch wrap={m.wrap} />{m.name}</Link>
          ))}
        </div>
        {pairs.length > 0 && (
          <div>
            <h2>Shared gifts</h2>
            {pairs.map((ids) => (
              <Link key={ids.join()} href={forPath(ids)} className="navlink" aria-current={here(forPath(ids))}><Swatches ids={ids} />{label(s, ids)}</Link>
            ))}
          </div>
        )}
      </nav>
      <main className="main">{children}</main>
      {dock && (
        <aside className={`dock no-print${dockOpen ? "" : " closed"}`}>
          <RoomView
            key={`${dock.room.kind}:${dock.room.ids.join()}`}
            room={dock.room}
            item={dock.item}
            onClose={closeRoom}
            closeLabel={pinned && !atPinned ? `Back to ${roomTitle(s, pinned)}` : "Close"}
            closeClass={atPinned ? "closer pinned" : ""}
          />
        </aside>
      )}
      {pinned && !dockOpen && (
        <button className="btn primary fab no-print" onClick={() => openRoom(pinned)}>
          {roomTitle(s, pinned)}
          {unreadIn(s, pinned) > 0 && <span className="count" style={{ background: "var(--ribbon-ink)", color: "var(--ribbon)" }}>{unreadIn(s, pinned)}</span>}
        </button>
      )}
      <nav className="tabs" aria-label="Main">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} aria-current={here(n.href)}>{n.short}{!!n.count && !n.soft && <span className="count">{n.count}</span>}</Link>
        ))}
      </nav>
    </div>
  );
}
