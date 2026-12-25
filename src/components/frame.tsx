"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { byId, current, forPath, label, sameSet } from "@/lib/people";
import { EventPicker, Swatch, Swatches } from "./bits";
import { signOut, switchPerson } from "./device";
import type { Member, State } from "@/lib/types";
import { useFamily } from "./family";
import { MemberForm, PinForm, PinGate } from "./person-forms";
import { RoomView, roomTitle, unreadIn } from "./room";

const TITLES: Record<string, string> = { "/plans": "Gift plans", "/store": "The store", "/chats": "Messages", "/people": "Family", "/settle": "Settle up", "/settings": "Settings", "/print": "Cards to hand over" };

/** What the browser calls this page, in tabs and history. */
function pageTitle(s: State, path: string): string {
  const ids = path.startsWith("/for/") ? decodeURIComponent(path.slice(5)).split(".") : [];
  const known = ids.length > 0 && ids.every((i) => current(s).some((m) => m.id === i));
  const page = !known ? TITLES[path] : sameSet(ids, [s.me]) ? "Your wishlist" : `Gifts for ${label(s, ids)}`;
  return `${page ?? s.family.name} - Hushlist`;
}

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
  const households = s.units.filter((u) => u.household && u.memberIds.length > 1).map((u) => u.memberIds);
  const here = (href: string) => (path === href ? "page" as const : undefined);
  const atPinned = pinned && dock && dock.room.kind === pinned.kind && sameSet(dock.room.ids, pinned.ids);

  return (
    <div className={`app${dock ? " docked" : ""}${dockOpen ? " drawer" : ""}`}>
      <title>{pageTitle(s, path)}</title>
      <nav className="rail" aria-label="Main">
        <div><Link href="/" className="family">{s.family.name}</Link><EventPicker /></div>
        <div>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="navlink" aria-current={here(n.href)}>
              {n.text}
              {!!n.count && (n.soft ? <span className="chip" style={{ marginLeft: "auto" }}>{n.count}</span> : <span className="count">{n.count}</span>)}
            </Link>
          ))}
          <Link href="/settle" className="navlink" aria-current={here("/settle")}>Settle up</Link>
          {me.isOrganizer && <Link href="/settings" className="navlink" aria-current={here("/settings")}>Settings</Link>}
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
        {households.length > 0 && (
          <div>
            <h2>Gift groups</h2>
            {households.map((ids) => (
              <Link key={ids.join()} href={forPath(ids)} className="navlink" aria-current={here(forPath(ids))}><Swatches ids={ids} />{label(s, ids)}</Link>
            ))}
          </div>
        )}
      </nav>
      <header className="bar no-print">
        <div className="where"><Link href="/" className="family">{s.family.name}</Link><EventPicker /></div>
        <Badge me={me} />
      </header>
      <main className="main">{children}</main>
      {dock && (
        <aside className={`dock no-print${dockOpen ? "" : " closed"}`}>
          <RoomView
            key={`${dock.room.kind}:${dock.room.ids.join()}`}
            room={dock.room}
            item={dock.item}
            onClose={closeRoom}
            back={pinned && !atPinned ? `Back to ${roomTitle(s, pinned)}` : undefined}
            closeClass={pinned ? "closer pinned" : ""}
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
      <PinGate />
    </div>
  );
}

/** Always on screen, so nobody has to wonder whose name they're using. */
function Badge({ me }: { me: Member }) {
  const { s } = useFamily();
  const menu = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<"details" | "pin" | null>(null);
  const close = () => menu.current?.hidePopover();
  return (
    <>
      <button className="pick badge" popoverTarget="you" aria-label={`Signed in as ${me.name}`}><Swatch wrap={me.wrap} />{me.name}</button>
      <div id="you" ref={menu} popover="auto" className="you">
        <p className="small muted">Every tab in this browser is signed in as {me.name}.</p>
        <Link href={forPath([me.id])} className="navlink" onClick={close}>Your wishlist</Link>
        <button className="navlink" onClick={() => { close(); setForm("details"); }}>Your details</button>
        <button className="navlink" onClick={() => { close(); setForm("pin"); }}>Your PIN</button>
        <Link href="/settle" className="navlink" onClick={close}>Settle up</Link>
        {me.isOrganizer && <Link href="/settings" className="navlink" onClick={close}>Family settings</Link>}
        <button className="btn" onClick={switchPerson}>Not {me.name}? Switch person</button>
        <button className="navlink" onClick={signOut}>Sign out of {s.family.name}</button>
      </div>
      {form === "details" && <MemberForm m={me} onClose={() => setForm(null)} />}
      {form === "pin" && <PinForm onClose={() => setForm(null)} />}
    </>
  );
}
