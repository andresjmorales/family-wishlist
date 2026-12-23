import "server-only";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { cache } from "react";
import { z } from "zod";
import { UserError } from "./db";
import { whoIs } from "./identity";
import type { Me } from "./state";

const SESSION = "fw_session";
const FAMILY = "fw_family"; // remembers the invite code so switching people is one tap
const YEAR = 60 * 60 * 24 * 365;

export async function sessionToken() {
  return (await cookies()).get(SESSION)?.value;
}
export async function rememberedFamily() {
  return (await cookies()).get(FAMILY)?.value;
}
export const me = cache(async () => whoIs(await sessionToken()));

export async function remember(token: string, code: string) {
  const jar = await cookies();
  const opts = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR } as const;
  jar.set(SESSION, token, opts);
  jar.set(FAMILY, code, opts);
}
export async function forget() {
  (await cookies()).delete(SESSION);
}

/** Wraps a route so readable problems reach the person and the rest stay in the logs. */
export async function answer(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return NextResponse.json(await fn(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    if (e instanceof z.ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Something in that form isn't right." }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong on our side. Try again in a moment." }, { status: 500 });
  }
}

export async function requireMe(): Promise<Me> {
  const m = await me();
  if (!m) throw new UserError("Tell us who you are first.", 401);
  // Tabs share one sign-in. A tab still showing the last person must not read
  // or save anything as this one.
  const shown = (await headers()).get("x-viewer");
  if (shown && shown !== m.id) throw new UserError(`This browser is now signed in as ${m.name}.`, 409, "switched");
  return m;
}
