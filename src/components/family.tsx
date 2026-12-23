"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ActionInput } from "@/server/actions";
import type { Item, RoomKind, State } from "@/lib/types";

export interface RoomRef {
  kind: RoomKind;
  ids: string[];
}

interface Family {
  s: State;
  /** Saves a change. Resolves false (after showing why) if it didn't take. */
  act: (a: ActionInput) => Promise<boolean>;
  busy: boolean;
  say: (text: string) => void;
  /** The room beside the page, if any. */
  dock: { room: RoomRef; item: Item | null } | null;
  dockOpen: boolean;
  openRoom: (room: RoomRef, item?: Item | null) => void;
  closeRoom: () => void;
  /** Pages about a person keep their room pinned alongside. */
  pinRoom: (room: RoomRef | null) => void;
  pinned: RoomRef | null;
}

const Ctx = createContext<Family | null>(null);
export function useFamily(): Family {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFamily outside FamilyProvider");
  return v;
}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Can't reach the site. Check your connection and try again."), { offline: true });
  }
  const data = await res.json().catch(() => ({ error: "Something went wrong. Try again in a moment." }));
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status, code: data.code });
  return data as T;
}

export function FamilyProvider({ initial, children }: { initial: State; children: React.ReactNode }) {
  const [s, setS] = useState(initial);
  const [pending, setPending] = useState(0);
  const [toast, setToast] = useState("");
  const [dock, setDock] = useState<Family["dock"]>(null);
  const [dockOpen, setDockOpen] = useState(false);
  const [pinned, setPinned] = useState<RoomRef | null>(null);
  const rev = useRef(initial.rev);
  const lastTouch = useRef(0);
  const pathname = usePathname();

  // Replies can arrive out of order; never go back in time.
  const accept = useCallback((next: State) => {
    if (next.rev < rev.current) return;
    rev.current = next.rev;
    setS(next);
  }, []);

  const say = useCallback((t: string) => setToast(t), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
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
      if (!silent) setToast((e as Error).message);
      return false;
    } finally {
      if (!silent) setPending((n) => n - 1);
    }
  }, [accept]);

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
    () => ({ s, act, busy: pending > 0, say, dock, dockOpen, openRoom, closeRoom, pinRoom, pinned }),
    [s, act, pending, say, dock, dockOpen, openRoom, closeRoom, pinRoom, pinned],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <div role="status" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
    </Ctx.Provider>
  );
}
