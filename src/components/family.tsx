"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ActionInput } from "@/server/actions";
import { nextEvent, openEvents } from "@/lib/people";
import type { FamilyEvent, Item, RoomKind, State } from "@/lib/types";
import { Dialog } from "./bits";

export interface RoomRef {
  kind: RoomKind;
  ids: string[];
}

interface Family {
  s: State;
  /** Saves a change. Resolves false (after showing why) if it didn't take. */
  act: (a: ActionInput) => Promise<boolean>;
  busy: boolean;
  say: (text: string, undo?: () => void) => void;
  /** The room beside the page, if any. */
  dock: { room: RoomRef; item: Item | null } | null;
  dockOpen: boolean;
  openRoom: (room: RoomRef, item?: Item | null) => void;
  closeRoom: () => void;
  /** Pages about a person keep their room pinned alongside. */
  pinRoom: (room: RoomRef | null) => void;
  pinned: RoomRef | null;
  /** The event they're looking at. Null: all of them, or there aren't any. */
  event: FamilyEvent | null;
  /** An event's id, or "all". */
  lookAt: (event: string) => void;
}

const Ctx = createContext<Family | null>(null);
export function useFamily(): Family {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFamily outside FamilyProvider");
  return v;
}

// Who this tab is showing, sent along so the server can tell when that's out of date.
let viewer = "";

export async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, body === undefined ? { cache: "no-store", headers: { "X-Viewer": viewer } } : { method: "POST", headers: { "Content-Type": body instanceof Blob ? body.type : "application/json", "X-Viewer": viewer }, body: body instanceof Blob ? body : JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Can't reach the site. Check your connection and try again."), { offline: true });
  }
  const data = await res.json().catch(() => ({ error: "Something went wrong. Try again in a moment." }));
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status, code: data.code });
  return data as T;
}

export function FamilyProvider({ initial, children }: { initial: State; children: React.ReactNode }) {
  if (typeof window !== "undefined") viewer = initial.me;
  const [s, setS] = useState(initial);
  const [switched, setSwitched] = useState("");
  const [pending, setPending] = useState(0);
  const [toast, setToast] = useState<{ text: string; undo?: () => void; n: number } | null>(null);
  const [dock, setDock] = useState<Family["dock"]>(null);
  const [dockOpen, setDockOpen] = useState(false);
  const [pinned, setPinned] = useState<RoomRef | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  useEffect(() => setLooking(localStorage.getItem("fw-event")), []);
  const lookAt = useCallback((e: string) => { localStorage.setItem("fw-event", e); setLooking(e); }, []);
  const event = useMemo(() => {
    const open = openEvents(s);
    if (looking === "all" && open.length > 1) return null;
    // Your own birthday isn't something you can shop for.
    return open.find((e) => e.id === looking) ?? nextEvent(open.filter((e) => e.everyone || e.memberIds.some((m) => m !== s.me))) ?? null;
  }, [s, looking]);
  const rev = useRef(initial.rev);
  const lastTouch = useRef(0);
  const pathname = usePathname();

  // Replies can arrive out of order; never go back in time.
  const accept = useCallback((next: State) => {
    if (next.rev < rev.current) return;
    rev.current = next.rev;
    setS(next);
  }, []);

  const say = useCallback((text: string, undo?: () => void) => setToast((was) => ({ text, undo, n: (was?.n ?? 0) + 1 })), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 12_000 : 5_000);
    return () => clearTimeout(t);
  }, [toast]);

  const act = useCallback(async (a: ActionInput) => {
    const silent = a.type === "markRead";
    if (!silent) setPending((n) => n + 1);
    try {
      accept(await call<State>("/api/act", a));
      return true;
    } catch (e) {
      if ((e as { status?: number }).status === 401) window.location.href = "/";
      if ((e as { code?: string }).code === "switched") setSwitched((e as Error).message);
      else if (!silent) say((e as Error).message);
      return false;
    } finally {
      if (!silent) setPending((n) => n - 1);
    }
  }, [accept, say]);

  // Quick while you're using it, lazy when you're not, silent in a hidden tab.
  useEffect(() => {
    lastTouch.current = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") {
        try {
          const next = await call<State | { unchanged: true }>(`/api/state?rev=${rev.current}`);
          if (!("unchanged" in next)) accept(next);
        } catch (e) {
          if ((e as { status?: number }).status === 401) window.location.href = "/";
          if ((e as { code?: string }).code === "switched") setSwitched((e as Error).message);
        }
      }
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(poll, Date.now() - lastTouch.current < 120_000 ? 4_000 : 30_000);
    };
    const touch = () => {
      const wasIdle = Date.now() - lastTouch.current > 120_000;
      lastTouch.current = Date.now();
      if (wasIdle) poll();
    };
    const show = () => {
      if (document.visibilityState !== "visible") return;
      lastTouch.current = Date.now();
      poll();
    };
    timer = setTimeout(poll, 4_000);
    document.addEventListener("visibilitychange", show);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", show);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [accept]);

  const unread = s.rooms.reduce((n, r) => n + r.unread, 0);
  useEffect(() => {
    if ("setAppBadge" in navigator) navigator.setAppBadge(unread).catch(() => {});
  }, [unread]);

  const pinRoom = useCallback((room: RoomRef | null) => {
    setPinned(room);
    setDock(room ? { room, item: null } : null);
  }, []);
  const openRoom = useCallback((room: RoomRef, item: Item | null = null) => {
    setDock({ room, item });
    setDockOpen(true);
  }, []);
  const closeRoom = useCallback(() => {
    setDockOpen(false);
    setDock(pinned ? { room: pinned, item: null } : null);
  }, [pinned]);
  useEffect(() => setDockOpen(false), [pathname]);

  const value = useMemo<Family>(
    () => ({ s, act, busy: pending > 0, say, dock, dockOpen, openRoom, closeRoom, pinRoom, pinned, event, lookAt }),
    [s, act, pending, say, dock, dockOpen, openRoom, closeRoom, pinRoom, pinned, event, lookAt],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {switched && (
        <Dialog title={switched} onClose={() => location.reload()} closeLabel={null}>
          <p>Someone switched in another tab, and all tabs share one sign-in. This one was still showing {s.members.find((m) => m.id === s.me)?.name}, so nothing more was saved from it.</p>
          <p className="small muted">To be two people at once, open the family link in a private window or a different browser.</p>
          <div><button className="btn primary" autoFocus onClick={() => location.reload()}>Continue</button></div>
        </Dialog>
      )}
      <div role="status" aria-live="polite">{toast && <div key={toast.n} className="toast" popover="manual" ref={(el) => { el?.showPopover?.(); }}>{toast.text}{toast.undo && <button onClick={() => { setToast(null); toast.undo!(); }}>Undo</button>}</div>}</div>
    </Ctx.Provider>
  );
}
