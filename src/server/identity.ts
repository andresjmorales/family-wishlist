// "Logins" without accounts: a secret family link, then "which one are you?",
// then (if that person set one) a PIN.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db, UserError, type Tx } from "./db";
import type { Me } from "./state";

const PIN_TRIES = 5;
export const WRAPS = 12;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

function pinMatches(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(scryptSync(pin, Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}

export function newInviteCode(): string {
  // 80 bits, no look-alike characters.
  const alphabet = "023456789abcdefghjkmnpqrstuvwxyz";
  return Array.from(randomBytes(16), (b) => alphabet[b % 32]).join("");
}

export async function whoIs(token: string | undefined): Promise<(Me & { name: string; family: string }) | null> {
  if (!token) return null;
  const [m] = await db()`
    select m.id, m.family_id, m.name, f.name as family from wishlist.sessions s
    join wishlist.members m on m.id = s.member_id join wishlist.families f on f.id = m.family_id
    where s.token_hash = ${hashToken(token)} and m.archived_at is null`;
  return m ? { id: m.id, familyId: m.family_id, session: hashToken(token), name: m.name, family: m.family } : null;
}

async function startSession(tx: Tx, memberId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx`insert into wishlist.sessions (token_hash, member_id) values (${hashToken(token)}, ${memberId})`;
  return token;
}

export async function endSession(token: string) {
  await db()`delete from wishlist.sessions where token_hash = ${hashToken(token)}`;
}

export async function insertMember(tx: Tx, familyId: string, name: string, organizer = false): Promise<string> {
  const [taken] = await tx`select 1 from wishlist.members
    where family_id = ${familyId} and lower(name) = lower(${name}) and archived_at is null`;
  if (taken) throw new UserError(`There's already a ${name} here.`);
  const [{ n }] = await tx`select count(*)::int as n from wishlist.members where family_id = ${familyId}`;
  if (n >= 60) throw new UserError("That's the most people one family can have.");
  const [m] = await tx`insert into wishlist.members (family_id, name, wrap, is_organizer)
    values (${familyId}, ${name}, ${n % WRAPS}, ${organizer}) returning id`;
  return m.id;
}

export async function createFamily(input: { family: string; you: string; pin: string; others: string[]; setupCode?: string }) {
  const required = process.env.SETUP_CODE;
  if (required && input.setupCode !== required) {
    throw new UserError("That setup code isn't right. Ask whoever runs this site.", 403);
  }
  return db().begin(async (tx) => {
    const code = newInviteCode();
    const [f] = await tx`insert into wishlist.families (name, invite_code) values (${input.family}, ${code}) returning id`;
    const id = await insertMember(tx, f.id, input.you, true);
    await tx`update wishlist.members set pin_hash = ${hashPin(input.pin)} where id = ${id}`;
    for (const name of input.others) await insertMember(tx, f.id, name);
    return { token: await startSession(tx, id), code };
  });
}

/** The families whose links this device has opened, leaving out any that have stopped working. */
export async function lookupFamilies(codes: string[]) {
  if (!codes.length) return [];
  const rows = await db()`select name, invite_code from wishlist.families where invite_code = any(${codes}::text[])`;
  return codes.flatMap((c) => rows.filter((r) => r.invite_code === c).map((r) => ({ code: c, name: r.name as string })));
}

export async function inviteCodeOf(familyId: string): Promise<string> {
  const [f] = await db()`select invite_code from wishlist.families where id = ${familyId}`;
  return f.invite_code;
}

/** What someone holding the invite link sees before saying who they are. */
export async function lookupInvite(code: string) {
  const [family] = await db()`select id, name from wishlist.families where invite_code = ${code}`;
  if (!family) return null;
  const people = await db()`select id, name, wrap, pin_hash is not null as has_pin from wishlist.members
    where family_id = ${family.id} and archived_at is null order by created_at, name`;
  return {
    name: family.name as string,
    people: people.map((p) => ({ id: p.id as string, name: p.name as string, wrap: p.wrap as number, hasPin: p.has_pin as boolean })),
  };
}

export async function enterAs(code: string, who: { memberId: string; pin?: string } | { newName: string }) {
  // The outcome is returned, not thrown, so a wrong PIN's counter is committed.
  const result = await db().begin(async (tx): Promise<{ token: string } | { error: UserError }> => {
    const [family] = await tx`select id from wishlist.families where invite_code = ${code} for update`;
    if (!family) return { error: new UserError("This invite link no longer works. Ask your family for the new one.", 404) };
    if ("newName" in who) {
      const id = await insertMember(tx, family.id, who.newName);
      await tx`update wishlist.families set rev = rev + 1 where id = ${family.id}`;
      return { token: await startSession(tx, id) };
    }
    const [m] = await tx`select id, name, pin_hash, pin_fails, pin_locked_until > now() as locked
      from wishlist.members where id = ${who.memberId} and family_id = ${family.id} and archived_at is null`;
    if (!m) return { error: new UserError("That person isn't in this family any more.", 404) };
    if (m.pin_hash) {
      if (m.locked) return { error: new UserError("Too many wrong PINs. Try again in 15 minutes.", 429) };
      if (!who.pin) return { error: new UserError(`${m.name} set a PIN.`, 403, "pin") };
      if (!pinMatches(who.pin, m.pin_hash)) {
        const lock = m.pin_fails + 1 >= PIN_TRIES;
        await tx`update wishlist.members set pin_fails = ${lock ? 0 : m.pin_fails + 1},
          pin_locked_until = ${lock ? tx`now() + interval '15 minutes'` : null} where id = ${m.id}`;
        return { error: new UserError("That's not the PIN.", 403, "pin") };
      }
      await tx`update wishlist.members set pin_fails = 0, pin_locked_until = null where id = ${m.id}`;
    }
    return { token: await startSession(tx, m.id) };
  });
  if ("error" in result) throw result.error;
  return result;
}
