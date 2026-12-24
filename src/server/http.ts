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
const FAMILIES = "fw_families"; // every family this device has opened, latest first
const YEAR = 60 * 60 * 24 * 365;

export async function sessionToken() {
  return (await cookies()).get(SESSION)?.value;
}
export async function rememberedFamily() {
  return (await cookies()).get(FAMILY)?.value;
}
export const me = cache(async () => whoIs(await sessionToken()));

/** Every family opened here, the latest first. */
export async function knownFamilies(): Promise<string[]> {
  const jar = await cookies();
  const list = [jar.get(FAMILY)?.value, ...(jar.get(FAMILIES)?.value ?? "").split(".")];
  return [...new Set(list.filter((c): c is string => !!c && /^[a-z0-9]{16}$/.test(c)))].slice(0, 12);
}

const opts = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR } as const;
export async function remember(token: string, code: string) {
  const all = await knownFamilies();
  const jar = await cookies();
  jar.set(SESSION, token, opts);
  jar.set(FAMILY, code, opts);
  jar.set(FAMILIES, [...new Set([code, ...all])].join("."), opts);
}
/** Signs out. To switch person, the family stays open; otherwise it's back to the home page, which still lists it. */
export async function forget(code: string | null, stay: boolean) {
  const all = await knownFamilies();
  const jar = await cookies();
  jar.delete(SESSION);
  // The link may have been replaced since they came in.
  if (code) jar.set(FAMILIES, [...new Set([code, ...all])].join("."), opts);
  if (!stay) jar.delete(FAMILY);
  else if (code) jar.set(FAMILY, code, opts);
}
export async function forgetFamily(code: string) {
  const left = (await knownFamilies()).filter((c) => c !== code);
  const jar = await cookies();
  if (jar.get(FAMILY)?.value === code) jar.delete(FAMILY);
  jar.set(FAMILIES, left.join("."), opts);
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
