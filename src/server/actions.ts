import { z } from "zod";
import { db, UserError, type Tx } from "./db";
import { hashPin, insertMember, newInviteCode, WRAPS } from "./identity";
import { loadState, RESTORE_DAYS, type Me } from "./state";
import { checkUploads } from "./uploads";
import { canEnterRoom, canRestore, canSeeItem, isRecipient, type Viewer, type VisItem } from "./visibility";
import type { Notice } from "./push";
import { isFirm, isTaken, listNames } from "@/lib/people";
import type { Option, State } from "@/lib/types";

const id = z.uuid();
const ids = z.array(id).max(60).transform((a) => [...new Set(a)]);
const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters.`);
const name = text(40).min(1, "A name is needed.");
const title = text(200).min(1, "Give it a name.");
const url = text(2000)
  .refine((u) => u === "" || /^https?:\/\/[^\s]+$/i.test(u), "Links need to start with http:// or https://")
  .transform((u) => u || null)
  .nullable();
const image = text(2000).regex(/^(https:\/\/[^\s"'<>]+|\/api\/picture\/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12})$/i, "A picture's address needs to start with https://").nullable().optional();
const price = z.number().min(0).max(1_000_000).nullable();
const status = z.enum(["thinking", "committed", "purchased", "given"]);
const delivery = z.enum(["wrap", "ship", "printout"]);
const isCard = z.boolean();
const pick = z.enum(["one", "any"]);
const options = z.array(z.object({ id: id.optional(), title, url: url.default(null), price: price.default(null), image })).max(20, "That's a lot of options. Keep it to 20.");
const optionIds = ids;
const amount = price;
const pin = z.string().regex(/^\d{4,8}$/, "A PIN is 4 to 8 digits.");

export const Action = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("addItems"),
    recipients: ids.refine((r) => r.length > 0, "Pick who it's for."),
    kind: z.enum(["wish", "idea"]),
    audience: z.enum(["family", "unit", "me"]).default("family"),
    items: z.array(z.object({ title, url: url.default(null), price: price.default(null), image, notes: text(1000).default(""), favorite: z.boolean().default(false), isCard: isCard.default(false), options: options.default([]), pick: pick.default("one") })).min(1).max(200),
    claim: z.object({ status, delivery: delivery.default("wrap"), withUnit: z.boolean() }).nullable().default(null),
  }),
  z.object({ type: z.literal("editItem"), itemId: id, title, url, price, image, notes: text(1000), favorite: z.boolean(), isCard: isCard.optional(), options: options.optional(), pick: pick.optional(), audience: z.enum(["family", "unit", "me"]).optional(), recipients: ids.optional() }),
  z.object({ type: z.literal("removeItem"), itemId: id }),
  z.object({ type: z.literal("restoreItem"), itemId: id }),

  z.object({ type: z.literal("claim"), itemId: id, status, delivery: delivery.default("wrap"), withUnit: z.boolean(), alongside: z.boolean().default(false), optionIds: optionIds.default([]), amount: amount.default(null) }),
  z.object({ type: z.literal("editClaim"), claimId: id, status: status.optional(), delivery: delivery.optional(), openToJoin: z.boolean().optional(), inStore: z.boolean().optional(), boughtBy: id.optional(), settled: z.boolean().optional(), note: text(500).optional(), optionIds: optionIds.optional(), amount: amount.optional() }),
  z.object({ type: z.literal("invite"), claimId: id, memberId: id }),
  z.object({ type: z.literal("uninvite"), claimId: id, memberId: id }),
  z.object({ type: z.literal("answerInvite"), claimId: id, yes: z.boolean() }),
  z.object({ type: z.literal("joinClaim"), claimId: id, withUnit: z.boolean() }),
  z.object({ type: z.literal("leaveClaim"), claimId: id, withUnit: z.boolean() }),
  z.object({ type: z.literal("takeFromStore"), claimId: id, withUnit: z.boolean() }),

  z.object({ type: z.literal("say"), kind: z.enum(["sans", "dm"]), memberIds: ids, body: text(4000).min(1), itemId: id.nullable().default(null) }),
  z.object({ type: z.literal("markRead"), kind: z.enum(["sans", "dm"]), memberIds: ids, lastId: z.number().int() }),

  z.object({ type: z.literal("addMember"), name }),
  z.object({ type: z.literal("editMember"), memberId: id, name, address: text(500), homeFrom: z.iso.date().nullable(), about: text(2000), wrap: z.number().int().min(0).max(WRAPS - 1) }),
  z.object({ type: z.literal("editNotes"), memberId: id, about: text(2000) }),
  z.object({ type: z.literal("removeMember"), memberId: id }),
  z.object({ type: z.literal("setPin"), pin: pin.nullable() }),
  z.object({ type: z.literal("clearPin"), memberId: id }),
  z.object({ type: z.literal("saveUnit"), unitId: id.nullable(), name: text(60).min(1, "A name is needed."), memberIds: ids.refine((m) => m.length > 1, "A unit needs at least two people.") }),
  z.object({ type: z.literal("removeUnit"), unitId: id }),
  z.object({ type: z.literal("renameFamily"), name: text(60).min(1, "A name is needed.") }),
  z.object({ type: z.literal("newInvite") }),
]);
export type Action = z.infer<typeof Action>;
export type ActionInput = z.input<typeof Action>;

interface Person extends Viewer {
  name: string;
  isOrganizer: boolean;
}

interface Ctx {
  tx: Tx;
  me: Person;
  familyId: string;
  people: Map<string, Person>; // current members only
  notices: Notice[];
}

/** Runs one change and returns the fresh state. Changes in a family run one at a time. */
export async function act(who: Me, action: Action, onNotices?: (n: Notice[]) => void): Promise<State> {
  const notices: Notice[] = [];
  const state = (await db().begin(async (tx) => {
    // This row lock is what stops two people claiming the same thing at once.
    // Reading isn't a change, so it doesn't wake up everyone else's screen.
    if (action.type === "markRead") await tx`select 1 from wishlist.families where id = ${who.familyId} for update`;
    else await tx`update wishlist.families set rev = rev + 1 where id = ${who.familyId}`;

    const rows = await tx`select id, name, unit_id, is_organizer from wishlist.members
      where family_id = ${who.familyId} and archived_at is null`;
    const people = new Map<string, Person>(
      rows.map((r) => [r.id, { id: r.id, name: r.name, unitId: r.unit_id, isOrganizer: r.is_organizer }]),
    );
    const me = people.get(who.id);
    if (!me) throw new UserError("You're no longer in this family.", 401);
    await run({ tx, me, familyId: who.familyId, people, notices }, action);
    return loadState(tx, who);
  })) as State;
  // Only once it's really saved.
  if (notices.length) onNotices?.(notices);
  return state;
}

/** Queues a notification. No gift names, no message text: lock screens are public. */
function tell(ctx: Ctx, to: string[], title: string, body: string, url: string) {
  const others = [...new Set(to)].filter((m) => m !== ctx.me.id && ctx.people.has(m));
  if (others.length) ctx.notices.push({ to: others, title, body, url });
}
const names = (ctx: Ctx, list: string[]) => listNames(list.map((m) => ctx.people.get(m)?.name).filter((n): n is string => !!n));
const pageFor = (recipients: string[]) => `/for/${[...recipients].sort().join(".")}`;

/* ---------- lookups that respect visibility ---------- */

const NOT_FOUND = () => new UserError("That's not here any more. Someone may have just removed it.", 404);

function checkPeople(ctx: Ctx, list: string[]) {
  if (list.some((m) => !ctx.people.has(m))) throw new UserError("Someone on that list isn't in the family.");
}

async function findItem(ctx: Ctx, itemId: string): Promise<VisItem & { id: string; tooLate: boolean }> {
  const [i] = await ctx.tx`
    select i.id, i.kind, i.audience, i.added_by, i.removed_by,
      case when i.withdrawn_at > now() - make_interval(days => ${RESTORE_DAYS}) then 'recently' when i.withdrawn_at is not null then 'long ago' end as withdrawn,
      (select coalesce(array_agg(member_id::text), '{}') from wishlist.item_recipients where item_id = i.id) as recipients,
      (select coalesce(array_agg(g.member_id::text), '{}') from wishlist.claim_givers g
        join wishlist.claims c on c.id = g.claim_id where c.item_id = i.id) as participants
    from wishlist.items i where i.id = ${itemId} and i.family_id = ${ctx.familyId}`;
  if (!i) throw NOT_FOUND();
  return {
    id: i.id, kind: i.kind, audience: i.audience, addedBy: i.added_by,
    withdrawn: i.withdrawn !== null, removedBy: i.removed_by, tooLate: i.withdrawn === "long ago", recipients: i.recipients, participants: i.participants,
  };
}

async function getItem(ctx: Ctx, itemId: string) {
  const item = await findItem(ctx, itemId);
  if (!canSeeItem(ctx.me, item, (m) => ctx.people.get(m)?.unitId ?? null)) throw NOT_FOUND();
  return item;
}

async function getClaim(ctx: Ctx, claimId: string) {
  const [c] = await ctx.tx`select c.* from wishlist.claims c join wishlist.items i on i.id = c.item_id
    where c.id = ${claimId} and i.family_id = ${ctx.familyId}`;
  if (!c) throw NOT_FOUND();
  const item = await getItem(ctx, c.item_id);
  // Same answer as "doesn't exist", so probing ids tells a recipient nothing.
  if (isRecipient(ctx.me, item)) throw NOT_FOUND();
  const givers = await ctx.tx`select member_id, state from wishlist.claim_givers where claim_id = ${claimId}`;
  const stateOf = (m: string): "in" | "invited" | undefined => givers.find((g) => g.member_id === m)?.state;
  return { claim: c, item, givers, stateOf };
}

function mustBeIn(state: string | undefined) {
  if (state !== "in") throw new UserError("Only the people getting this can change it.", 403);
}

/** Me, plus the rest of my unit if asked, minus anyone the gift is for. */
function giversFor(ctx: Ctx, withUnit: boolean, recipients: string[]): string[] {
  const unit = withUnit && ctx.me.unitId ? [...ctx.people.values()].filter((p) => p.unitId === ctx.me.unitId).map((p) => p.id) : [];
  return [...new Set([ctx.me.id, ...unit])].filter((m) => !recipients.includes(m));
}

async function putIn(ctx: Ctx, claimId: string, members: string[]) {
  for (const m of members)
    await ctx.tx`insert into wishlist.claim_givers (claim_id, member_id, state) values (${claimId}, ${m}, 'in')
      on conflict (claim_id, member_id) do update set state = 'in'`;
}

async function makeClaim(ctx: Ctx, item: { id: string; recipients: string[] }, c: { status: string; delivery: string; withUnit: boolean; optionIds?: string[]; amount?: number | null }) {
  const boughtBy = c.status === "purchased" ? ctx.me.id : null;
  const [row] = await ctx.tx`insert into wishlist.claims (item_id, status, delivery, bought_by, option_ids, amount)
    values (${item.id}, ${c.status}, ${c.delivery}, ${boughtBy}, ${c.optionIds ?? []}, ${c.amount ?? null}) returning id`;
  await putIn(ctx, row.id, giversFor(ctx, c.withUnit, item.recipients));
}

/** What's on offer here, and which of it other people have. */
async function getOffer(ctx: Ctx, itemId: string, exceptClaim: string | null = null) {
  const [i] = await ctx.tx`select is_card, pick from wishlist.items where id = ${itemId}`;
  const options = await ctx.tx`select id, title, withdrawn_at from wishlist.item_options where item_id = ${itemId} order by sort`;
  const claims = await ctx.tx`select c.id, c.status, c.option_ids,
      (select g.member_id from wishlist.claim_givers g where g.claim_id = c.id and g.state = 'in' limit 1) as by
    from wishlist.claims c where c.item_id = ${itemId} and c.id is distinct from ${exceptClaim}`;
  return {
    isCard: i.is_card as boolean,
    pick: i.pick as "one" | "any",
    options: options.map((o): Option => ({ id: o.id, title: o.title, url: null, image: null, price: null, withdrawn: o.withdrawn_at !== null })),
    claims: claims.map((c) => ({ status: c.status, optionIds: c.option_ids as string[], by: c.by as string })),
  };
}
type Offer = Awaited<ReturnType<typeof getOffer>>;

function checkPicked(offer: Offer, picked: string[], had: string[] = []) {
  if (picked.some((p) => !had.includes(p) && !offer.options.some((o) => o.id === p && !o.withdrawn))) throw new UserError("That option isn't on the list any more.", 409);
  if (offer.pick === "one" && picked.length > 1) throw new UserError("They'd like just one of these.");
}
/** Two people buying the same thing is what all of this is meant to prevent. */
function checkFree(ctx: Ctx, offer: Offer, picked: string[]) {
  const firm = offer.claims.filter(isFirm);
  const who = (c?: { by: string }) => ctx.people.get(c?.by ?? "")?.name ?? "Someone";
  for (const p of picked) {
    const got = firm.find((c) => c.optionIds.includes(p));
    if (got) throw new UserError(`${who(got)} already has ${offer.options.find((o) => o.id === p)?.title ?? "that one"}.`, 409, "taken");
  }
  if (isTaken(offer)) throw new UserError(`${who(firm[0])} already has this one.`, 409, "taken");
}

/** Brings the options in line with what was typed. Never says who's getting what. */
async function saveOptions({ tx }: Ctx, itemId: string, list: z.infer<typeof options>) {
  const old = await tx`select id from wishlist.item_options where item_id = ${itemId} and withdrawn_at is null`;
  const kept = new Set<string>();
  for (const [sort, o] of list.entries()) {
    if (o.id && !kept.has(o.id) && old.some((x) => x.id === o.id)) {
      kept.add(o.id);
      const sameLink = tx`url is not distinct from ${o.url}`;
      await tx`update wishlist.item_options set sort = ${sort}, title = ${o.title}, price = ${o.price}, url = ${o.url},
        image = ${o.image !== undefined ? o.image : tx`case when ${sameLink} then image end`},
        looked_at = ${o.image !== undefined ? tx`now()` : tx`case when ${sameLink} then looked_at end`} where id = ${o.id}`;
    } else {
      await tx`insert into wishlist.item_options (item_id, sort, title, url, price, image, looked_at)
        values (${itemId}, ${sort}, ${o.title}, ${o.url}, ${o.price}, ${o.image ?? null}, ${lookedAt(o.image)})`;
    }
  }
  for (const { id } of old.filter((x) => !kept.has(x.id))) {
    const [used] = await tx`select 1 from wishlist.claims where item_id = ${itemId} and ${id}::uuid = any(option_ids) limit 1`;
    if (used) await tx`update wishlist.item_options set withdrawn_at = now() where id = ${id}`;
    else await tx`delete from wishlist.item_options where id = ${id}`;
  }
}

export const roomKey = (kind: string, memberIds: string[]) => `${kind}:${[...memberIds].sort().join(",")}`;

function checkRoom(ctx: Ctx, kind: "sans" | "dm", memberIds: string[]) {
  checkPeople(ctx, memberIds);
  if (!canEnterRoom(ctx.me.id, kind, memberIds)) throw new UserError("That conversation isn't for you.", 403);
  if (kind === "dm" && memberIds.length < 2) throw new UserError("Pick someone to message.");
}

/** Someone already found, or chose to leave out, the picture. Otherwise it gets looked up later. */
const lookedAt = (image: string | null | undefined) => (image === undefined ? null : new Date());

/* ---------- the changes themselves ---------- */

async function run(ctx: Ctx, a: Action): Promise<void> {
  const { tx, me, familyId } = ctx;
  switch (a.type) {
    case "addItems": {
      checkPeople(ctx, a.recipients);
      if (a.recipients.includes(me.id) && (a.kind === "idea" || a.claim)) throw new UserError("You can only add wishes for yourself, not surprises.");
      await checkUploads(tx, familyId, a.items.flatMap((i) => [i.image, ...i.options.map((o) => o.image)]));
      const audience = a.kind === "wish" ? "family" : a.audience;
      for (const i of a.items) {
        const [row] = await tx`insert into wishlist.items (family_id, kind, audience, title, url, price, image, looked_at, notes, favorite, added_by, is_card, pick)
          values (${familyId}, ${a.kind}, ${audience}, ${i.title}, ${i.url}, ${i.price}, ${i.image ?? null}, ${lookedAt(i.image)}, ${i.notes}, ${i.favorite}, ${me.id}, ${i.isCard}, ${i.pick}) returning id`;
        if (!i.isCard) await saveOptions(ctx, row.id, i.options);
        for (const r of a.recipients) await tx`insert into wishlist.item_recipients (item_id, member_id) values (${row.id}, ${r})`;
        // Counting my partner in would show it to them.
        if (a.claim) await makeClaim(ctx, { id: row.id, recipients: a.recipients }, { ...a.claim, withUnit: a.claim.withUnit && audience !== "me" });
      }
      return;
    }
    case "editItem": {
      const item = await getItem(ctx, a.itemId);
      const mine = isRecipient(me, item);
      await checkUploads(tx, familyId, [a.image, ...(a.options ?? []).map((o) => o.image)]);
      // No word on the picture: keep it, unless the link now points somewhere else.
      const sameLink = tx`url is not distinct from ${a.url}`;
      await tx`update wishlist.items set
        image = ${a.image !== undefined ? a.image : tx`case when ${sameLink} then image end`},
        looked_at = ${a.image !== undefined ? tx`now()` : tx`case when ${sameLink} then looked_at end`},
        title = ${a.title}, url = ${a.url}, price = ${a.price}, notes = ${a.notes},
        favorite = ${a.favorite}, is_card = ${a.isCard ?? tx`is_card`}, pick = ${a.pick ?? tx`pick`}, owner_edited_at = ${mine ? tx`now()` : tx`owner_edited_at`} where id = ${item.id}`;
      const list = a.isCard ? [] : a.options;
      if (list) await saveOptions(ctx, item.id, list);
      // Recipients can't change who it's for: any refusal we'd have to give
      // ("Dad is already getting this") would spoil the surprise.
      if (mine) {
        tell(ctx, item.participants, `${me.name} edited their wishlist`, "They changed something you're getting.", pageFor(item.recipients));
        return;
      }
      if (a.audience === "me" && item.audience !== "me" && item.addedBy !== me.id) throw new UserError(`Only ${ctx.people.get(item.addedBy)?.name ?? "whoever added it"} can make this one private.`);
      if (a.audience && item.kind === "idea") await tx`update wishlist.items set audience = ${a.audience} where id = ${item.id}`;
      if (a.recipients) {
        checkPeople(ctx, a.recipients);
        if (a.recipients.length === 0) throw new UserError("Pick who it's for.");
        if (a.recipients.includes(me.id)) throw new UserError("You can't make this one for yourself.");
        const clash = a.recipients.find((r) => item.participants.includes(r));
        if (clash) throw new UserError(`${ctx.people.get(clash)!.name} is in on giving this, so it can't be for them.`);
        await tx`delete from wishlist.item_recipients where item_id = ${item.id}`;
        for (const r of a.recipients) await tx`insert into wishlist.item_recipients (item_id, member_id) values (${item.id}, ${r})`;
      }
      return;
    }
    case "removeItem": {
      const item = await getItem(ctx, a.itemId);
      const mine = isRecipient(me, item);
      const sameUnit = (m: string) => m === me.id || (me.unitId !== null && ctx.people.get(m)?.unitId === me.unitId);
      if (!mine && !sameUnit(item.addedBy)) throw new UserError("Only whoever added this can remove it.", 403);
      if (item.withdrawn) return;
      if (item.kind === "idea" && item.participants.some((p) => !sameUnit(p))) throw new UserError("Someone else is in on this one. Leave it instead, and it stays theirs.");
      await tx`update wishlist.items set withdrawn_at = now(), removed_by = ${me.id} where id = ${item.id}`;
      // If someone is already getting it, they need to hear it came off the
      // list. The owner sees it vanish either way.
      if (item.kind === "wish") tell(ctx, item.participants, "Taken off a wishlist", `Something you're getting for ${names(ctx, item.recipients)} isn't on the list any more.`, pageFor(item.recipients));
      // Once it's too late to undo, there's no reason to hang on to it.
      await tx`delete from wishlist.items i where family_id = ${familyId} and withdrawn_at < now() - make_interval(days => ${RESTORE_DAYS})
        and (kind = 'idea' or not exists (select 1 from wishlist.claims where item_id = i.id))`;
      return;
    }
    case "restoreItem": {
      const item = await findItem(ctx, a.itemId);
      if (!canRestore(me, item)) {
        // Someone else may have beaten them to it.
        if (!item.withdrawn && canSeeItem(me, item, (m) => ctx.people.get(m)?.unitId ?? null)) return;
        throw NOT_FOUND();
      }
      if (item.tooLate) throw NOT_FOUND();
      await tx`update wishlist.items set withdrawn_at = null, removed_by = null where id = ${item.id}`;
      if (item.kind === "wish") tell(ctx, item.participants, "Back on a wishlist", `Something you're getting for ${names(ctx, item.recipients)} is on the list again.`, pageFor(item.recipients));
      return;
    }

    case "claim": {
      const item = await getItem(ctx, a.itemId);
      if (isRecipient(me, item)) throw new UserError("This one's for you. Someone else has to get it.", 403);
      const existing = await tx`select g.member_id, g.state from wishlist.claims c
        join wishlist.claim_givers g on g.claim_id = c.id where c.item_id = ${item.id}`;
      if (existing.some((g) => g.member_id === me.id && g.state === "in")) throw new UserError("You're already down for this one.");
      const offer = await getOffer(ctx, item.id);
      checkPicked(offer, a.optionIds);
      if (a.status !== "thinking" && !a.alongside) checkFree(ctx, offer, a.optionIds);
      await makeClaim(ctx, item, { ...a, amount: offer.isCard ? a.amount : null });
      return;
    }
    case "editClaim": {
      const { claim, item, stateOf } = await getClaim(ctx, a.claimId);
      const mineToSettle = claim.bought_by !== null && ctx.people.has(claim.bought_by) &&
        (claim.bought_by === me.id || (me.unitId !== null && ctx.people.get(claim.bought_by)!.unitId === me.unitId));
      // Whoever paid can tick "paid back" even after the gift is someone else's.
      const onlySettling = Object.entries(a).every(([k, v]) => v === undefined || ["type", "claimId", "settled"].includes(k));
      if (!(onlySettling && mineToSettle)) mustBeIn(stateOf(me.id));

      const next = {
        status: a.status ?? claim.status,
        delivery: a.delivery ?? claim.delivery,
        open: a.openToJoin ?? claim.open_to_join,
        store: a.inStore ?? claim.in_store,
        boughtBy: a.boughtBy ?? claim.bought_by,
        settled: a.settled ?? claim.settled,
        note: a.note ?? claim.note,
        optionIds: a.optionIds ?? (claim.option_ids as string[]),
        amount: a.amount === undefined ? claim.amount : a.amount,
      };
      if (a.optionIds) {
        const offer = await getOffer(ctx, item.id, claim.id);
        checkPicked(offer, a.optionIds, claim.option_ids);
        const added = a.optionIds.filter((o) => !claim.option_ids.includes(o));
        if (added.length && isFirm(next)) for (const c of offer.claims.filter(isFirm)) {
          const clash = added.find((o) => c.optionIds.includes(o));
          if (clash) throw new UserError(`${ctx.people.get(c.by)?.name ?? "Someone"} already has ${offer.options.find((o) => o.id === clash)?.title ?? "that one"}.`, 409, "taken");
        }
      }
      if (a.boughtBy) {
        checkPeople(ctx, [a.boughtBy]);
        if (item.recipients.includes(a.boughtBy)) throw new UserError("They can't have bought their own gift.");
      }
      if (next.boughtBy !== claim.bought_by) next.settled = false;
      if (a.inStore && next.status !== "purchased") next.status = "purchased"; // the store only stocks real things
      if (a.inStore) next.open = false;
      if (next.status === "purchased" || next.status === "given") next.boughtBy ??= me.id;
      else Object.assign(next, { boughtBy: null, settled: false, store: false });
      if (next.status === "given") next.store = false;
      await tx`update wishlist.claims set status = ${next.status}, delivery = ${next.delivery}, open_to_join = ${next.open},
        in_store = ${next.store}, bought_by = ${next.boughtBy}, settled = ${next.settled}, note = ${next.note},
        option_ids = ${next.optionIds}, amount = ${next.amount} where id = ${claim.id}`;
      if (next.store && !claim.in_store) {
        const shoppers = [...ctx.people.keys()].filter((p) => !item.recipients.includes(p) && stateOf(p) !== "in");
        // A private idea in the store is still only for those who can see it.
        const inOnIt = shoppers.filter((p) => canSeeItem(ctx.people.get(p)!, item, (m) => ctx.people.get(m)?.unitId ?? null));
        tell(ctx, inOnIt, "New in the store", `${me.name} put out a gift for ${names(ctx, item.recipients)}.`, "/store");
      }
      return;
    }
    case "invite": {
      const { claim, item, stateOf } = await getClaim(ctx, a.claimId);
      mustBeIn(stateOf(me.id));
      checkPeople(ctx, [a.memberId]);
      const them = ctx.people.get(a.memberId)!;
      if (item.recipients.includes(them.id)) throw new UserError(`This is for ${them.name}!`);
      // Your own unit doesn't need asking.
      const state = me.unitId !== null && them.unitId === me.unitId ? "in" : "invited";
      await tx`insert into wishlist.claim_givers (claim_id, member_id, state, invited_by)
        values (${claim.id}, ${them.id}, ${state}, ${me.id}) on conflict do nothing`;
      if (state === "invited" && !stateOf(them.id)) tell(ctx, [them.id], "Go in together?", `${me.name} asked if you'd go in on a gift for ${names(ctx, item.recipients)}.`, "/");
      return;
    }
    case "uninvite": {
      const { claim, stateOf } = await getClaim(ctx, a.claimId);
      mustBeIn(stateOf(me.id));
      await tx`delete from wishlist.claim_givers where claim_id = ${claim.id} and member_id = ${a.memberId} and state = 'invited'`;
      return;
    }
    case "answerInvite": {
      const { claim, item, givers, stateOf } = await getClaim(ctx, a.claimId);
      if (stateOf(me.id) !== "invited") return;
      if (a.yes) await putIn(ctx, claim.id, [me.id]);
      else await tx`delete from wishlist.claim_givers where claim_id = ${claim.id} and member_id = ${me.id}`;
      tell(ctx, givers.filter((g) => g.state === "in").map((g) => g.member_id), a.yes ? `${me.name} is in` : `${me.name} said not this one`, `About your gift for ${names(ctx, item.recipients)}.`, pageFor(item.recipients));
      return;
    }
    case "joinClaim": {
      const { claim, item, givers } = await getClaim(ctx, a.claimId);
      if (!claim.open_to_join) throw new UserError("They're not looking for anyone else right now. Send them a message?");
      await putIn(ctx, claim.id, giversFor(ctx, a.withUnit, item.recipients));
      tell(ctx, givers.filter((g) => g.state === "in").map((g) => g.member_id), `${me.name} is in`, `About your gift for ${names(ctx, item.recipients)}.`, pageFor(item.recipients));
      return;
    }
    case "leaveClaim": {
      const { claim, item, givers, stateOf } = await getClaim(ctx, a.claimId);
      mustBeIn(stateOf(me.id));
      const leaving = giversFor(ctx, a.withUnit, item.recipients);
      const staying = givers.filter((g) => g.state === "in" && !leaving.includes(g.member_id));
      if (staying.length === 0) {
        await tx`delete from wishlist.claims where id = ${claim.id}`;
        return;
      }
      for (const m of leaving) await tx`delete from wishlist.claim_givers where claim_id = ${claim.id} and member_id = ${m}`;
      return;
    }
    case "takeFromStore": {
      const { claim, item, givers } = await getClaim(ctx, a.claimId);
      if (!claim.in_store) throw new UserError("Too late, that's no longer in the store.", 409);
      await tx`delete from wishlist.claim_givers where claim_id = ${claim.id}`;
      await putIn(ctx, claim.id, giversFor(ctx, a.withUnit, item.recipients));
      await tx`update wishlist.claims set in_store = false, settled = false, open_to_join = false where id = ${claim.id}`;
      tell(ctx, givers.map((g) => g.member_id), "Sold!", `${me.name} took your gift for ${names(ctx, item.recipients)} from the store.`, "/store");
      return;
    }

    case "say": {
      checkRoom(ctx, a.kind, a.memberIds);
      if (a.itemId) {
        const item = await getItem(ctx, a.itemId);
        const spoiled = item.recipients.find((r) => ctx.people.has(r) && canEnterRoom(r, a.kind, a.memberIds));
        if (spoiled) throw new UserError(`${ctx.people.get(spoiled)!.name} can read this conversation, and that gift is for them.`);
      }
      const key = roomKey(a.kind, a.memberIds);
      let [room] = await tx`select id from wishlist.conversations where family_id = ${familyId} and key = ${key}`;
      if (!room) {
        [room] = await tx`insert into wishlist.conversations (family_id, kind, key) values (${familyId}, ${a.kind}, ${key}) returning id`;
        for (const m of a.memberIds) await tx`insert into wishlist.conversation_members (conversation_id, member_id) values (${room.id}, ${m})`;
      }
      const [msg] = await tx`insert into wishlist.messages (conversation_id, author_id, body, item_id)
        values (${room.id}, ${me.id}, ${a.body}, ${a.itemId}) returning id`;
      await setRead(ctx, room.id, msg.id);
      const readers = [...ctx.people.keys()].filter((p) => canEnterRoom(p, a.kind, a.memberIds));
      const place = a.kind === "dm" ? "" : a.memberIds.length ? `Sans ${names(ctx, a.memberIds)}` : "Everyone";
      tell(ctx, readers, place || me.name, place ? `${me.name} wrote something.` : "Sent you a message.", `/chats?room=${key}`);
      return;
    }
    case "markRead": {
      const [room] = await tx`select id from wishlist.conversations where family_id = ${familyId} and key = ${roomKey(a.kind, a.memberIds)}`;
      if (room && canEnterRoom(me.id, a.kind, a.memberIds)) await setRead(ctx, room.id, a.lastId);
      return;
    }

    case "addMember":
      await insertMember(tx, familyId, a.name);
      return;
    case "editMember": {
      checkPeople(ctx, [a.memberId]);
      const clash = [...ctx.people.values()].find((p) => p.id !== a.memberId && p.name.toLowerCase() === a.name.toLowerCase());
      if (clash) throw new UserError(`There's already a ${clash.name} here.`);
      await tx`update wishlist.members set name = ${a.name}, address = ${a.address}, home_from = ${a.homeFrom},
        about = ${a.about}, wrap = ${a.wrap} where id = ${a.memberId}`;
      return;
    }
    case "editNotes":
      checkPeople(ctx, [a.memberId]);
      await tx`update wishlist.members set about = ${a.about} where id = ${a.memberId}`;
      return;
    case "removeMember":
      mustOrganize(me);
      checkPeople(ctx, [a.memberId]);
      if (a.memberId === me.id) throw new UserError("You're the organizer, so you can't remove yourself.");
      await tx`update wishlist.members set archived_at = now(), unit_id = null, address = '', about = '', home_from = null, pin_hash = null where id = ${a.memberId}`;
      await tx`delete from wishlist.sessions where member_id = ${a.memberId}`;
      await tidyUnits(ctx);
      return;
    case "setPin":
      await tx`update wishlist.members set pin_hash = ${a.pin === null ? null : hashPin(a.pin)}, pin_fails = 0, pin_locked_until = null where id = ${me.id}`;
      return;
    case "clearPin":
      mustOrganize(me);
      checkPeople(ctx, [a.memberId]);
      await tx`update wishlist.members set pin_hash = null, pin_fails = 0, pin_locked_until = null where id = ${a.memberId}`;
      return;
    case "saveUnit": {
      checkPeople(ctx, a.memberIds);
      // A unit shares its private ideas, so you can't just add yourself to one.
      if (!me.isOrganizer) {
        if (a.unitId ? me.unitId !== a.unitId : !a.memberIds.includes(me.id)) throw new UserError("Only the organizer can set up other people's units.", 403);
      }
      const elsewhere = a.memberIds.map((m) => ctx.people.get(m)!).find((p) => p.unitId !== null && p.unitId !== a.unitId);
      if (elsewhere) throw new UserError(`${elsewhere.name} is already in another unit.`);
      let unitId = a.unitId;
      if (unitId) {
        const done = await tx`update wishlist.units set name = ${a.name} where id = ${unitId} and family_id = ${familyId}`;
        if (done.count === 0) throw NOT_FOUND();
        await tx`update wishlist.members set unit_id = null where unit_id = ${unitId}`;
      } else {
        const [u] = await tx`insert into wishlist.units (family_id, name) values (${familyId}, ${a.name}) returning id`;
        unitId = u.id as string;
      }
      for (const m of a.memberIds) await tx`update wishlist.members set unit_id = ${unitId} where id = ${m}`;
      return;
    }
    case "removeUnit":
      if (!me.isOrganizer && me.unitId !== a.unitId) throw new UserError("Only the organizer can change other people's units.", 403);
      await tx`delete from wishlist.units where id = ${a.unitId} and family_id = ${familyId}`;
      return;
    case "renameFamily":
      mustOrganize(me);
      await tx`update wishlist.families set name = ${a.name} where id = ${familyId}`;
      return;
    case "newInvite":
      mustOrganize(me);
      await tx`update wishlist.families set invite_code = ${newInviteCode()} where id = ${familyId}`;
      return;
  }
}

function mustOrganize(me: Person) {
  if (!me.isOrganizer) throw new UserError("Only the organizer can do that.", 403);
}

async function tidyUnits(ctx: Ctx) {
  await ctx.tx`delete from wishlist.units u where family_id = ${ctx.familyId}
    and (select count(*) from wishlist.members m where m.unit_id = u.id) < 2`;
}

async function setRead(ctx: Ctx, roomId: string, lastId: number) {
  await ctx.tx`insert into wishlist.reads (conversation_id, member_id, last_message_id) values (${roomId}, ${ctx.me.id}, ${lastId})
    on conflict (conversation_id, member_id) do update set last_message_id = greatest(wishlist.reads.last_message_id, excluded.last_message_id)`;
}
