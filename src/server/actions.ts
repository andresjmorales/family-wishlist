import { z } from "zod";
import { db, UserError, type Tx } from "./db";
import { hashPin, insertMember, newInviteCode, WRAPS } from "./identity";
import { loadEvents, loadState, loadUnits, RESTORE_DAYS, type Me } from "./state";
import { checkUploads } from "./uploads";
import { canEnterRoom, canRestore, canSeeItem, groupsOf, isRecipient, type Groups, type Viewer, type VisItem } from "./visibility";
import type { Notice } from "./push";
import { covers, isFirm, isTaken, listNames } from "@/lib/people";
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
/** Everyone giving it. Just me, unless it says otherwise. */
const from = ids.optional();
const audience = z.enum(["family", "unit", "me"]);
const eventId = id.nullable();
const pin = z.string().regex(/^\d{4,8}$/, "A PIN is 4 to 8 digits.");

export const Action = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("addItems"),
    recipients: ids.refine((r) => r.length > 0, "Pick who it's for."),
    kind: z.enum(["wish", "idea"]),
    audience: audience.default("family"),
    unitId: id.nullable().default(null), // which group, when the audience is one
    items: z.array(z.object({ title, url: url.default(null), price: price.default(null), image, notes: text(1000).default(""), favorite: z.boolean().default(false), isCard: isCard.default(false), options: options.default([]), pick: pick.default("one") })).min(1).max(200),
    claim: z.object({ status, delivery: delivery.default("wrap"), from, eventId: eventId.default(null) }).nullable().default(null),
  }),
  z.object({ type: z.literal("editItem"), itemId: id, title, url, price, image, notes: text(1000), favorite: z.boolean(), isCard: isCard.optional(), options: options.optional(), pick: pick.optional(), audience: audience.optional(), unitId: id.nullable().default(null), recipients: ids.optional() }),
  z.object({ type: z.literal("removeItem"), itemId: id }),
  z.object({ type: z.literal("restoreItem"), itemId: id }),

  z.object({ type: z.literal("claim"), itemId: id, status, delivery: delivery.default("wrap"), from, eventId: eventId.default(null), alongside: z.boolean().default(false), optionIds: optionIds.default([]), amount: amount.default(null) }),
  z.object({ type: z.literal("editClaim"), claimId: id, status: status.optional(), delivery: delivery.optional(), openToJoin: z.boolean().optional(), inStore: z.boolean().optional(), boughtBy: id.optional(), paid: price.optional(), note: text(500).optional(), optionIds: optionIds.optional(), amount: amount.optional(), eventId: eventId.optional() }),
  z.object({ type: z.literal("invite"), claimId: id, memberId: id }),
  z.object({ type: z.literal("uninvite"), claimId: id, memberId: id }),
  z.object({ type: z.literal("answerInvite"), claimId: id, yes: z.boolean() }),
  z.object({ type: z.literal("joinClaim"), claimId: id, from }),
  z.object({ type: z.literal("leaveClaim"), claimId: id, memberIds: ids.optional() }),
  z.object({ type: z.literal("takeFromStore"), claimId: id, from, eventId: eventId.optional() }),
  z.object({ type: z.literal("notGiven"), claimId: id }),
  z.object({ type: z.literal("settleUp"), claimIds: z.array(id).min(1).max(500), withId: id, on: z.boolean() }),

  z.object({ type: z.literal("say"), kind: z.enum(["sans", "dm"]), memberIds: ids, body: text(4000).min(1), itemId: id.nullable().default(null) }),
  z.object({ type: z.literal("markRead"), kind: z.enum(["sans", "dm"]), memberIds: ids, lastId: z.number().int() }),

  z.object({ type: z.literal("addMember"), name }),
  z.object({ type: z.literal("editMember"), memberId: id, name, address: text(500), homeFrom: z.iso.date().nullable(), about: text(2000), wrap: z.number().int().min(0).max(WRAPS - 1) }),
  z.object({ type: z.literal("editNotes"), memberId: id, about: text(2000) }),
  z.object({ type: z.literal("removeMember"), memberId: id }),
  z.object({ type: z.literal("setPin"), pin: pin.nullable() }),
  z.object({ type: z.literal("clearPin"), memberId: id }),
  z.object({ type: z.literal("saveEvent"), eventId, name: text(60).min(1, "A name is needed."), day: z.iso.date().nullable(), everyone: z.boolean(), memberIds: ids.default([]), adopt: z.boolean().default(false) }),
  z.object({ type: z.literal("removeEvent"), eventId: id }),
  z.object({ type: z.literal("closeEvent"), eventId: id, claimed: z.enum(["given", "back"]) }), // what to do with ones never marked as bought
  z.object({ type: z.literal("reopenEvent"), eventId: id }),
  z.object({ type: z.literal("requirePins"), on: z.boolean() }),
  z.object({ type: z.literal("setOrganizer"), memberId: id, on: z.boolean() }),
  z.object({ type: z.literal("saveUnit"), unitId: id.nullable(), name: text(60).min(1, "A name is needed."), household: z.boolean(), memberIds: ids.refine((m) => m.length > 1, "A group needs at least two people.") }),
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
  session?: string;
  mustHavePin: boolean;
  familyId: string;
  people: Map<string, Person>; // current members only
  groups: Groups;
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

    const rows = await tx`select id, name, is_organizer, pin_hash is not null as has_pin from wishlist.members
      where family_id = ${who.familyId} and archived_at is null`;
    const people = new Map<string, Person>(
      rows.map((r) => [r.id, { id: r.id, name: r.name, isOrganizer: r.is_organizer }]),
    );
    const me = people.get(who.id);
    if (!me) throw new UserError("You're no longer in this family.", 401);
    const [family] = await tx`select pins_required from wishlist.families where id = ${who.familyId}`;
    const mustHavePin = me.isOrganizer || family.pins_required;
    if (mustHavePin && !rows.find((r) => r.id === me.id)!.has_pin && action.type !== "setPin" && action.type !== "markRead") throw new UserError("Set a PIN first.", 403);
    const groups = groupsOf(await loadUnits(tx, who.familyId));
    await run({ tx, me, session: who.session, mustHavePin, familyId: who.familyId, people, groups, notices }, action);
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
    select i.id, i.kind, i.audience, i.unit_id, i.added_by, i.removed_by, i.closed_event_id, i.relisted,
      case when i.withdrawn_at > now() - make_interval(days => ${RESTORE_DAYS}) then 'recently' when i.withdrawn_at is not null then 'long ago' end as withdrawn,
      (select closed_at > now() - make_interval(days => ${RESTORE_DAYS}) from wishlist.events where id = i.closed_event_id) as closed_recently,
      (select coalesce(array_agg(bought_by::text) filter (where bought_by is not null), '{}') from wishlist.claims where item_id = i.id) as payers,
      (select coalesce(array_agg(member_id::text), '{}') from wishlist.item_recipients where item_id = i.id) as recipients,
      (select coalesce(array_agg(g.member_id::text), '{}') from wishlist.claim_givers g
        join wishlist.claims c on c.id = g.claim_id where c.item_id = i.id) as participants
    from wishlist.items i where i.id = ${itemId} and i.family_id = ${ctx.familyId}`;
  if (!i) throw NOT_FOUND();
  return {
    id: i.id, kind: i.kind, audience: i.audience, unitId: i.unit_id, addedBy: i.added_by,
    withdrawn: i.withdrawn !== null, removedBy: i.removed_by, closed: i.closed_event_id !== null, payers: i.payers,
    tooLate: i.closed_event_id ? !i.closed_recently || i.relisted : i.withdrawn === "long ago", recipients: i.recipients, participants: i.participants,
  };
}

/** One given at a past event can be looked back on, but not changed, unless that's expected. */
async function getItem(ctx: Ctx, itemId: string, closedToo = false) {
  const item = await findItem(ctx, itemId);
  if (item.closed && !closedToo) throw NOT_FOUND();
  if (!canSeeItem(ctx.me, item, ctx.groups)) throw NOT_FOUND();
  return item;
}

async function getClaim(ctx: Ctx, claimId: string, closedToo = false) {
  const [c] = await ctx.tx`select c.* from wishlist.claims c join wishlist.items i on i.id = c.item_id
    where c.id = ${claimId} and i.family_id = ${ctx.familyId}`;
  if (!c) throw NOT_FOUND();
  const item = await getItem(ctx, c.item_id, closedToo);
  // Same answer as "doesn't exist", so probing ids tells a recipient nothing.
  if (isRecipient(ctx.me, item)) throw NOT_FOUND();
  const givers = await ctx.tx`select member_id, state, invited_by from wishlist.claim_givers where claim_id = ${claimId}`;
  const stateOf = (m: string): "in" | "invited" | undefined => givers.find((g) => g.member_id === m)?.state;
  const putBy = (by: string) => givers.filter((g) => g.state === "in" && g.invited_by === by).map((g) => g.member_id as string);
  /** The people giving it, or whoever put them down for it. */
  const mustRun = () => {
    if (stateOf(ctx.me.id) !== "in" && !putBy(ctx.me.id).length) throw new UserError("Only the people getting this can change it.", 403);
  };
  return { claim: c, item, givers, stateOf, putBy, mustRun };
}

/** Whoever was named, or just me. Quietly leaves out anyone the gift is for. */
function giversFor(ctx: Ctx, from: string[] | undefined, recipients: string[]): string[] {
  const givers = from ?? [ctx.me.id];
  checkPeople(ctx, givers);
  const left = givers.filter((m) => !recipients.includes(m));
  if (!left.length) throw new UserError("Pick who's giving it.");
  return left;
}

/** Puts people down for a gift, and remembers it was me who did. */
async function putIn(ctx: Ctx, claimId: string, members: string[]) {
  for (const m of members)
    await ctx.tx`insert into wishlist.claim_givers (claim_id, member_id, state, invited_by) values (${claimId}, ${m}, 'in', ${m === ctx.me.id ? null : ctx.me.id})
      on conflict (claim_id, member_id) do update set state = 'in', invited_by = excluded.invited_by where wishlist.claim_givers.state = 'invited'`;
}

/** A household sorts it out at home. Anyone else should hear that they're giving something. */
function tellPutDown(ctx: Ctx, members: string[], recipients: string[]) {
  tell(ctx, members.filter((m) => !ctx.groups.together(m, ctx.me.id)), "You're down for a gift", `${ctx.me.name} put you down for a gift for ${names(ctx, recipients)}.`, pageFor(recipients));
}

async function makeClaim(ctx: Ctx, item: { id: string; recipients: string[] }, c: { status: string; delivery: string; from?: string[]; optionIds?: string[]; amount?: number | null; eventId: string | null }) {
  await checkEvent(ctx, c.eventId, item.recipients);
  const givers = giversFor(ctx, c.from, item.recipients);
  const boughtBy = c.status === "purchased" || c.status === "given" ? payer(ctx, givers) : null;
  const [row] = await ctx.tx`insert into wishlist.claims (item_id, status, delivery, bought_by, option_ids, amount, event_id)
    values (${item.id}, ${c.status}, ${c.delivery}, ${boughtBy}, ${c.optionIds ?? []}, ${c.amount ?? null}, ${c.eventId}) returning id`;
  await putIn(ctx, row.id, givers);
  return givers;
}
async function checkEvent(ctx: Ctx, eventId: string | null, recipients: string[]) {
  if (!eventId) return;
  const e = (await loadEvents(ctx.tx, ctx.familyId)).find((x) => x.id === eventId);
  if (!e || e.closed) throw new UserError("That event is over. Pick another one.", 409);
  if (!covers(e, recipients)) throw new UserError(`${names(ctx, recipients)} ${recipients.length > 1 ? "aren't" : "isn't"} getting gifts at ${e.name}.`);
}
/** Me, unless I'm only writing it down for someone else. */
const payer = (ctx: Ctx, givers: string[]) => (givers.includes(ctx.me.id) ? ctx.me.id : givers[0]);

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
      const unitId = audience === "unit" ? a.unitId : null;
      if (audience === "unit" && !ctx.groups.inUnit(unitId, me.id)) throw new UserError("Pick one of your own groups to share it with.");
      // Counting someone in would show it to them.
      const from = audience === "family" ? a.claim?.from : a.claim?.from?.filter((m) => m === me.id || ctx.groups.inUnit(unitId, m));
      for (const i of a.items) {
        const [row] = await tx`insert into wishlist.items (family_id, kind, audience, unit_id, title, url, price, image, looked_at, notes, favorite, added_by, is_card, pick)
          values (${familyId}, ${a.kind}, ${audience}, ${unitId}, ${i.title}, ${i.url}, ${i.price}, ${i.image ?? null}, ${lookedAt(i.image)}, ${i.notes}, ${i.favorite}, ${me.id}, ${i.isCard}, ${i.pick}) returning id`;
        if (!i.isCard) await saveOptions(ctx, row.id, i.options);
        for (const r of a.recipients) await tx`insert into wishlist.item_recipients (item_id, member_id) values (${row.id}, ${r})`;
        if (a.claim) await makeClaim(ctx, { id: row.id, recipients: a.recipients }, { ...a.claim, from });
      }
      if (a.claim) tellPutDown(ctx, giversFor(ctx, from, a.recipients), a.recipients);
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
      if (a.audience && item.kind === "idea") {
        const unitId = a.audience === "unit" ? a.unitId : null;
        if (a.audience === "unit" && !(ctx.groups.inUnit(unitId, me.id) && ctx.groups.inUnit(unitId, item.addedBy))) throw new UserError(`Pick a group that ${item.addedBy === me.id ? "you're" : `you and ${ctx.people.get(item.addedBy)?.name ?? "whoever added it"} are both`} in.`);
        await tx`update wishlist.items set audience = ${a.audience}, unit_id = ${unitId} where id = ${item.id}`;
      }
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
      const ours = (m: string) => ctx.groups.together(m, me.id);
      if (!mine && !ours(item.addedBy)) throw new UserError("Only whoever added this can remove it.", 403);
      if (item.withdrawn) return;
      if (item.kind === "idea" && item.participants.some((p) => !ours(p))) throw new UserError("Someone else is in on this one. Leave it instead, and it stays theirs.");
      await tx`update wishlist.items set withdrawn_at = now(), removed_by = ${me.id} where id = ${item.id}`;
      // If someone is already getting it, they need to hear it came off the
      // list. The owner sees it vanish either way.
      if (item.kind === "wish") tell(ctx, item.participants, "Taken off a wishlist", `Something you're getting for ${names(ctx, item.recipients)} isn't on the list any more.`, pageFor(item.recipients));
      // Once it's too late to undo, there's no reason to hang on to it.
      await tx`delete from wishlist.items i where family_id = ${familyId} and closed_event_id is null and withdrawn_at < now() - make_interval(days => ${RESTORE_DAYS})
        and (kind = 'idea' or not exists (select 1 from wishlist.claims where item_id = i.id))`;
      return;
    }
    case "restoreItem": {
      const item = await findItem(ctx, a.itemId);
      if (!canRestore(me, item)) {
        // Someone else may have beaten them to it.
        if (!item.withdrawn && canSeeItem(me, item, ctx.groups)) return;
        throw NOT_FOUND();
      }
      if (item.tooLate) throw NOT_FOUND();
      // Whoever gave it keeps their record of it, so this is a fresh one.
      if (item.closed) return relist(ctx, item.id);
      await tx`update wishlist.items set withdrawn_at = null, removed_by = null where id = ${item.id}`;
      if (item.kind === "wish") tell(ctx, item.participants, "Back on a wishlist", `Something you're getting for ${names(ctx, item.recipients)} is on the list again.`, pageFor(item.recipients));
      return;
    }

    case "claim": {
      const item = await getItem(ctx, a.itemId);
      if (isRecipient(me, item)) throw new UserError("This one's for you. Someone else has to get it.", 403);
      const existing = await tx`select g.member_id, g.state from wishlist.claims c
        join wishlist.claim_givers g on g.claim_id = c.id where c.item_id = ${item.id}`;
      const givers = giversFor(ctx, a.from, item.recipients);
      const already = givers.find((m) => existing.some((g) => g.member_id === m && g.state === "in"));
      if (already) throw new UserError(`${already === me.id ? "You're" : `${ctx.people.get(already)!.name} is`} already down for this one.`);
      const offer = await getOffer(ctx, item.id);
      checkPicked(offer, a.optionIds);
      if (a.status !== "thinking" && !a.alongside) checkFree(ctx, offer, a.optionIds);
      await makeClaim(ctx, item, { ...a, amount: offer.isCard ? a.amount : null });
      tellPutDown(ctx, givers, item.recipients);
      return;
    }
    case "editClaim": {
      const { claim, item, givers, stateOf, mustRun } = await getClaim(ctx, a.claimId, true);
      const iPaid = claim.bought_by !== null && ctx.groups.together(claim.bought_by, me.id);
      // Whoever paid can say what it came to, even after the gift is someone else's.
      const onlyPrice = Object.entries(a).every(([k, v]) => v === undefined || ["type", "claimId", "paid"].includes(k));
      if (!(onlyPrice && iPaid)) mustRun();
      // After the event, all that's left is sending it and paying for it.
      if (item.closed && (Object.entries(a).some(([k, v]) => v !== undefined && !["type", "claimId", "boughtBy", "paid", "status", "note"].includes(k)) || (a.status && a.status !== "given"))) throw new UserError("That event is over.");
      if (a.eventId !== undefined) await checkEvent(ctx, a.eventId, item.recipients);

      const next = {
        status: a.status ?? claim.status,
        delivery: a.delivery ?? claim.delivery,
        open: a.openToJoin ?? claim.open_to_join,
        store: a.inStore ?? claim.in_store,
        boughtBy: a.boughtBy ?? claim.bought_by,
        paid: a.paid === undefined ? claim.paid : a.paid,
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
        if (!a.status && (claim.status === "thinking" || claim.status === "committed")) next.status = "purchased";
      }
      if (a.inStore && next.status !== "purchased") next.status = "purchased"; // the store only stocks real things
      if (a.inStore) next.open = false;
      if (next.status === "purchased" || next.status === "given") next.boughtBy ??= payer(ctx, givers.filter((g) => g.state === "in").map((g) => g.member_id));
      else Object.assign(next, { boughtBy: null, paid: null, store: false });
      if (next.status === "given") next.store = false;
      // It's owed to someone else now.
      if (next.boughtBy !== claim.bought_by) await tx`update wishlist.claim_givers set settled = false where claim_id = ${claim.id}`;
      await tx`update wishlist.claims set status = ${next.status}, delivery = ${next.delivery}, open_to_join = ${next.open},
        in_store = ${next.store}, bought_by = ${next.boughtBy}, paid = ${next.paid}, note = ${next.note},
        option_ids = ${next.optionIds}, amount = ${next.amount}, event_id = ${a.eventId === undefined ? claim.event_id : a.eventId} where id = ${claim.id}`;
      if (next.store && !claim.in_store) {
        const shoppers = [...ctx.people.keys()].filter((p) => !item.recipients.includes(p) && stateOf(p) !== "in");
        // A private idea in the store is still only for those who can see it.
        const inOnIt = shoppers.filter((p) => canSeeItem(ctx.people.get(p)!, item, ctx.groups));
        tell(ctx, inOnIt, "New in the store", `${me.name} put out a gift for ${names(ctx, item.recipients)}.`, "/store");
      }
      return;
    }
    case "invite": {
      const { claim, item, stateOf, mustRun } = await getClaim(ctx, a.claimId);
      mustRun();
      checkPeople(ctx, [a.memberId]);
      const them = ctx.people.get(a.memberId)!;
      if (item.recipients.includes(them.id)) throw new UserError(`This is for ${them.name}!`);
      // Your own household doesn't need asking.
      const state = ctx.groups.together(them.id, me.id) ? "in" : "invited";
      await tx`insert into wishlist.claim_givers (claim_id, member_id, state, invited_by)
        values (${claim.id}, ${them.id}, ${state}, ${me.id}) on conflict do nothing`;
      if (state === "invited" && !stateOf(them.id)) tell(ctx, [them.id], "Go in together?", `${me.name} asked if you'd go in on a gift for ${names(ctx, item.recipients)}.`, "/");
      return;
    }
    case "uninvite": {
      const { claim, mustRun } = await getClaim(ctx, a.claimId);
      mustRun();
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
      const joining = giversFor(ctx, a.from && [me.id, ...a.from], item.recipients);
      const were = givers.filter((g) => g.state === "in").map((g) => g.member_id as string);
      await putIn(ctx, claim.id, joining);
      tell(ctx, were, `${me.name} is in`, `About your gift for ${names(ctx, item.recipients)}.`, pageFor(item.recipients));
      tellPutDown(ctx, joining.filter((m) => !were.includes(m)), item.recipients);
      return;
    }
    case "leaveClaim": {
      const { claim, givers, stateOf, putBy, mustRun } = await getClaim(ctx, a.claimId);
      mustRun();
      const leaving = a.memberIds ?? [me.id];
      const stuck = leaving.find((m) => stateOf(m) === "in" && !ctx.groups.together(m, me.id) && !putBy(me.id).includes(m));
      if (stuck) throw new UserError(`Only ${ctx.people.get(stuck)?.name ?? "they"} can take themselves off this.`, 403);
      const staying = givers.filter((g) => g.state === "in" && !leaving.includes(g.member_id));
      if (staying.length === 0) {
        await tx`delete from wishlist.claims where id = ${claim.id}`;
        return;
      }
      for (const m of leaving) await tx`delete from wishlist.claim_givers where claim_id = ${claim.id} and member_id = ${m}`;
      // Bowing out means it's theirs to run now.
      if (leaving.includes(me.id)) await tx`update wishlist.claim_givers set invited_by = null where claim_id = ${claim.id} and state = 'in' and invited_by = ${me.id}`;
      return;
    }
    case "takeFromStore": {
      const { claim, item, givers } = await getClaim(ctx, a.claimId);
      if (!claim.in_store) throw new UserError("Too late, that's no longer in the store.", 409);
      if (a.eventId !== undefined) await checkEvent(ctx, a.eventId, item.recipients);
      const takers = giversFor(ctx, a.from && [me.id, ...a.from], item.recipients);
      await tx`delete from wishlist.claim_givers where claim_id = ${claim.id}`;
      await putIn(ctx, claim.id, takers);
      await tx`update wishlist.claims set in_store = false, open_to_join = false, event_id = ${a.eventId === undefined ? claim.event_id : a.eventId} where id = ${claim.id}`;
      tell(ctx, givers.map((g) => g.member_id), "Sold!", `${me.name} took your gift for ${names(ctx, item.recipients)} from the store.`, "/store");
      tellPutDown(ctx, takers.filter((m) => !givers.some((g) => g.member_id === m)), item.recipients);
      return;
    }

    case "settleUp": {
      // Both ways at once: what they owe us, and what we owe them. Only for gifts I can see,
      // so a surprise for me that my household went in on stays theirs to settle.
      checkPeople(ctx, [a.withId]);
      if (ctx.groups.together(a.withId, me.id)) throw new UserError("You share what you spend, so there's nothing to settle.");
      const heard = new Set<string>();
      for (const claimId of new Set(a.claimIds)) {
        const { claim, givers } = await getClaim(ctx, claimId, true);
        if (!claim.bought_by || claim.in_store) throw new UserError("Nobody's down as paying for one of those any more. Have another look.", 409);
        const owing = ctx.groups.together(claim.bought_by, me.id) ? a.withId : ctx.groups.together(claim.bought_by, a.withId) ? me.id : null;
        const side = owing ? givers.filter((g) => g.state === "in" && ctx.groups.together(g.member_id, owing)).map((g) => g.member_id as string) : [];
        if (!side.length) throw NOT_FOUND();
        await tx`update wishlist.claim_givers set settled = ${a.on} where claim_id = ${claim.id} and member_id = any(${side}::uuid[])`;
        for (const m of [...side, claim.bought_by as string]) if (ctx.groups.together(m, a.withId)) heard.add(m);
      }
      if (a.on) tell(ctx, [...heard], "Settled up", `${me.name} marked what's between you as settled.`, "/settle");
      return;
    }

    case "notGiven": {
      const { claim, item, mustRun } = await getClaim(ctx, a.claimId, true);
      mustRun();
      if (!item.closed) throw NOT_FOUND();
      await tx`delete from wishlist.claims where id = ${claim.id}`;
      const [left] = await tx`select 1 from wishlist.claims where item_id = ${item.id} limit 1`;
      if (left) return;
      // Back on the list, unless its owner already put it there themselves.
      await tx`delete from wishlist.items where id = ${item.id} and relisted`;
      await tx`update wishlist.items set closed_event_id = null where id = ${item.id}`;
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
      if (a.memberId === me.id) throw new UserError("You can't remove yourself. Another organizer can.");
      await tx`update wishlist.members set archived_at = now(), address = '', about = '', home_from = null, pin_hash = null where id = ${a.memberId}`;
      await tx`delete from wishlist.sessions where member_id = ${a.memberId}`;
      await tx`delete from wishlist.unit_members where member_id = ${a.memberId}`;
      await tidyUnits(ctx);
      await tx`delete from wishlist.event_members where member_id = ${a.memberId}`;
      await tx`delete from wishlist.events e where family_id = ${familyId} and not everyone and closed_at is null
        and not exists (select 1 from wishlist.event_members where event_id = e.id)`;
      return;
    case "setPin":
      if (a.pin === null && ctx.mustHavePin) throw new UserError(me.isOrganizer ? "Organizers need a PIN." : "Everyone here needs a PIN.");
      await tx`update wishlist.members set pin_hash = ${a.pin === null ? null : hashPin(a.pin)}, pin_fails = 0, pin_locked_until = null where id = ${me.id}`;
      // Someone may have been in as them before there was one.
      if (a.pin !== null && ctx.session) await tx`delete from wishlist.sessions where member_id = ${me.id} and token_hash <> ${ctx.session}`;
      return;
    case "clearPin":
      mustOrganize(me);
      checkPeople(ctx, [a.memberId]);
      await tx`update wishlist.members set pin_hash = null, pin_fails = 0, pin_locked_until = null where id = ${a.memberId}`;
      // It may be the wrong person who set it.
      if (a.memberId !== me.id) await tx`delete from wishlist.sessions where member_id = ${a.memberId}`;
      return;
    case "saveEvent": {
      mustOrganize(me);
      checkPeople(ctx, a.memberIds);
      const list = a.everyone ? [] : a.memberIds;
      if (!a.everyone && !list.length) throw new UserError("Pick who's getting gifts.");
      let eventId = a.eventId;
      if (eventId) {
        const done = await tx`update wishlist.events set name = ${a.name}, day = ${a.day}, everyone = ${a.everyone} where id = ${eventId} and family_id = ${familyId} and closed_at is null`;
        if (done.count === 0) throw NOT_FOUND();
        await tx`delete from wishlist.event_members where event_id = ${eventId}`;
      } else {
        const [e] = await tx`insert into wishlist.events (family_id, name, day, everyone) values (${familyId}, ${a.name}, ${a.day}, ${a.everyone}) returning id`;
        eventId = e.id as string;
      }
      for (const m of list) await tx`insert into wishlist.event_members (event_id, member_id) values (${eventId}, ${m})`;
      // Includes ones the organizer can't see, so nothing here says whether there were any.
      if (a.adopt) await tx`update wishlist.claims c set event_id = ${eventId} from wishlist.items i
        where i.id = c.item_id and i.family_id = ${familyId} and i.closed_event_id is null and c.event_id is null
          and (${a.everyone} or not exists (select 1 from wishlist.item_recipients r where r.item_id = i.id and r.member_id <> all(${list}::uuid[])))`;
      return;
    }
    case "removeEvent": {
      mustOrganize(me);
      // Its claims stay, without an event.
      const done = await tx`delete from wishlist.events where id = ${a.eventId} and family_id = ${familyId} and closed_at is null`;
      if (done.count === 0) throw NOT_FOUND();
      return;
    }
    case "closeEvent":
      mustOrganize(me);
      await closeEvent(ctx, a.eventId, a.claimed);
      return;
    case "reopenEvent": {
      mustOrganize(me);
      const done = await tx`update wishlist.events set closed_at = null where id = ${a.eventId} and family_id = ${familyId} and closed_at is not null`;
      if (done.count === 0) throw NOT_FOUND();
      await tx`update wishlist.items set closed_event_id = null where closed_event_id = ${a.eventId} and not relisted`;
      return;
    }
    case "requirePins":
      mustOrganize(me);
      await tx`update wishlist.families set pins_required = ${a.on} where id = ${familyId}`;
      return;
    case "setOrganizer":
      mustOrganize(me);
      checkPeople(ctx, [a.memberId]);
      if (!a.on && ![...ctx.people.values()].some((p) => p.isOrganizer && p.id !== a.memberId)) throw new UserError("Someone has to be the organizer. Pick another one first.");
      await tx`update wishlist.members set is_organizer = ${a.on} where id = ${a.memberId}`;
      return;
    case "saveUnit": {
      checkPeople(ctx, a.memberIds);
      // A group shares its private ideas, so you can't just add yourself to one.
      if (!me.isOrganizer && !(a.unitId ? ctx.groups.inUnit(a.unitId, me.id) : a.memberIds.includes(me.id))) throw new UserError("Only an organizer can set up other people's groups.", 403);
      if (a.household) {
        // Two would leave no telling whose money it is, or who gets shared gifts.
        const taken = (await loadUnits(tx, familyId)).filter((u) => u.household && u.id !== a.unitId).flatMap((u) => u.memberIds);
        const elsewhere = a.memberIds.find((m) => taken.includes(m));
        if (elsewhere) throw new UserError(`${ctx.people.get(elsewhere)!.name} is already in another household.`);
      }
      let unitId = a.unitId;
      if (unitId) {
        const done = await tx`update wishlist.units set name = ${a.name}, household = ${a.household} where id = ${unitId} and family_id = ${familyId}`;
        if (done.count === 0) throw NOT_FOUND();
        await tx`delete from wishlist.unit_members where unit_id = ${unitId}`;
      } else {
        const [u] = await tx`insert into wishlist.units (family_id, name, household) values (${familyId}, ${a.name}, ${a.household}) returning id`;
        unitId = u.id as string;
      }
      for (const m of a.memberIds) await tx`insert into wishlist.unit_members (unit_id, member_id) values (${unitId}, ${m})`;
      return;
    }
    case "removeUnit":
      if (!me.isOrganizer && !ctx.groups.inUnit(a.unitId, me.id)) throw new UserError("Only an organizer can change other people's groups.", 403);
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

/** The gifts have been opened. What was given leaves the lists; everything else is free for next time. */
async function closeEvent({ tx, familyId }: Ctx, eventId: string, claimed: "given" | "back") {
  const [e] = await tx`select closed_at, day > current_date + 1 as ahead from wishlist.events where id = ${eventId} and family_id = ${familyId}`;
  if (!e || e.closed_at) throw NOT_FOUND();
  // People would see what vanished from their lists. A day's grace, since this clock isn't in their time zone.
  if (e.ahead) throw new UserError("It hasn't happened yet, and wrapping up would give the surprises away.");

  // Still on the shelf, so nobody gave it.
  await tx`update wishlist.claims set event_id = null where event_id = ${eventId} and in_store`;
  // A card handed over is a gift given, even if it's still to be bought and sent.
  await tx`delete from wishlist.claims where event_id = ${eventId} and (status = 'thinking' or (status = 'committed' and delivery <> 'printout' and ${claimed === "back"}))`;
  await tx`delete from wishlist.claim_givers g using wishlist.claims c where c.id = g.claim_id and c.event_id = ${eventId} and g.state = 'invited'`;
  await tx`update wishlist.claims set open_to_join = false where event_id = ${eventId}`;

  const items = await tx`select i.id, i.pick, i.is_card,
      exists (select 1 from wishlist.claims where item_id = i.id and status <> 'thinking' and event_id is distinct from ${eventId}) as wanted,
      array(select o.id::text from wishlist.item_options o where o.item_id = i.id and o.withdrawn_at is null) as options,
      array(select unnest(option_ids)::text from wishlist.claims where item_id = i.id and event_id = ${eventId}) as picked,
      exists (select 1 from wishlist.claims where item_id = i.id and event_id = ${eventId} and option_ids = '{}') as unsure
    from wishlist.items i where i.id in (select item_id from wishlist.claims where event_id = ${eventId})`;
  for (const i of items) {
    // "One or more of these", and only some were given: the rest are still wishes.
    const more = i.pick === "any" && !i.unsure && i.options.some((o: string) => !i.picked.includes(o));
    let given = i.id as string;
    if (i.wanted || more) {
      given = await copyItem(tx, i.id);
      await tx`update wishlist.item_options o set item_id = ${given} where item_id = ${i.id} and id = any(${i.picked}::uuid[])
        and not exists (select 1 from wishlist.claims c where c.item_id = ${i.id} and c.event_id is distinct from ${eventId} and o.id = any(c.option_ids))`;
      await tx`update wishlist.claims set item_id = ${given} where item_id = ${i.id} and event_id = ${eventId}`;
    }
    await tx`delete from wishlist.claims where item_id = ${given} and event_id is distinct from ${eventId}`; // only maybes by now
    await tx`update wishlist.items set closed_event_id = ${eventId} where id = ${given}`;
  }
  await tx`update wishlist.events set closed_at = now() where id = ${eventId}`;
}

/** The same gift for the same people, without its options or claims. */
async function copyItem(tx: Tx, itemId: string): Promise<string> {
  const [copy] = await tx`insert into wishlist.items (family_id, kind, audience, unit_id, title, url, price, image, looked_at, notes, favorite, added_by, is_card, pick)
    select family_id, kind, audience, unit_id, title, url, price, image, looked_at, notes, favorite, added_by, is_card, pick from wishlist.items where id = ${itemId} returning id`;
  await tx`insert into wishlist.item_recipients (item_id, member_id) select ${copy.id}, member_id from wishlist.item_recipients where item_id = ${itemId}`;
  return copy.id;
}

async function relist({ tx }: Ctx, itemId: string) {
  const copy = await copyItem(tx, itemId);
  await tx`insert into wishlist.item_options (item_id, sort, title, url, price, image, looked_at)
    select ${copy}, sort, title, url, price, image, looked_at from wishlist.item_options where item_id = ${itemId} and withdrawn_at is null`;
  await tx`update wishlist.items set relisted = true where id = ${itemId}`;
}

function mustOrganize(me: Person) {
  if (!me.isOrganizer) throw new UserError("Only an organizer can do that.", 403);
}

async function tidyUnits(ctx: Ctx) {
  await ctx.tx`delete from wishlist.units u where family_id = ${ctx.familyId}
    and (select count(*) from wishlist.unit_members m where m.unit_id = u.id) < 2`;
}

async function setRead(ctx: Ctx, roomId: string, lastId: number) {
  await ctx.tx`insert into wishlist.reads (conversation_id, member_id, last_message_id) values (${roomId}, ${ctx.me.id}, ${lastId})
    on conflict (conversation_id, member_id) do update set last_message_id = greatest(wishlist.reads.last_message_id, excluded.last_message_id)`;
}
