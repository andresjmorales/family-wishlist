import type { Claim, FamilyEvent, Item, Member, Option, State, Unit } from "./types";

export const byId = (s: State, id: string): Member | undefined => s.members.find((m) => m.id === id);
export const current = (s: State) => s.members.filter((m) => !m.archived);

export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "nobody";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Names people, folding a whole group into its own name ("Mom & Dad"). */
export function label(s: State, ids: string[], opts: { you?: boolean } = {}): string {
  const left = new Set(ids);
  const names: string[] = [];
  // People can be in several. An exact match says it best, then households, then the bigger group.
  const exact = (u: Unit) => Number(sameSet(u.memberIds, ids));
  const order = [...s.units].sort((a, b) => exact(b) - exact(a) || Number(b.household) - Number(a.household) || b.memberIds.length - a.memberIds.length);
  for (const { name, memberIds: inUnit } of order) {
    if (inUnit.length > 1 && inUnit.every((m) => left.has(m)) && !(opts.you && left.has(s.me) && inUnit.includes(s.me))) {
      names.push(name);
      inUnit.forEach((m) => left.delete(m));
    }
  }
  const singles = s.members.filter((m) => left.has(m.id) && !(opts.you && m.id === s.me)).map((m) => m.name);
  const you = opts.you && left.has(s.me) ? ["You"] : [];
  return listNames([...you, ...singles, ...names]);
}

export const householdOf = (s: State, id: string): Unit | undefined => s.units.find((u) => u.household && u.memberIds.includes(id));
/** Me and my household. */
export const us = (s: State): string[] => householdOf(s, s.me)?.memberIds ?? [s.me];
/** Organizers can change things for everyone, so theirs is never optional. */
export const needsPin = (s: State, m: Member): boolean => m.isOrganizer || s.family.pinsRequired;
/** Every group I'm in. My household comes first. */
export const myGroups = (s: State): Unit[] => s.units.filter((u) => u.memberIds.includes(s.me));

/** Who a gift is from: one of my groups (by id), only me, or people I'm writing it down for. */
export type From = string | "me" | "others";
export interface Way { id: string; ids: string[] }
/** The groups I could give this as, without anyone it's for. */
export function waysToGive(s: State, without: string[]): Way[] {
  const ways = myGroups(s).map((u) => ({ id: u.id, ids: u.memberIds.filter((m) => !without.includes(m)) })).filter((w) => w.ids.length > 1);
  return ways.filter((w, i) => ways.findIndex((x) => sameSet(x.ids, w.ids)) === i);
}
/** We give as a household unless told otherwise. Any other group has to be picked. */
export const usualWay = (s: State, ways: Way[]): From => ways.find((w) => w.id === householdOf(s, s.me)?.id)?.id ?? "me";

/** Whoever I can take off a claim: me, my household, and anyone I put down for it. */
export const canTakeOff = (s: State, c: Claim): string[] =>
  c.givers.filter((g) => g.state === "in" && (us(s).includes(g.memberId) || g.invitedBy === s.me)).map((g) => g.memberId);
/** The people giving it run it, and so does whoever put them down for it. */
export const canRun = (s: State, c: Claim): boolean => c.givers.some((g) => g.state === "in" && (g.memberId === s.me || g.invitedBy === s.me));

export const giversIn = (c: Claim) => c.givers.filter((g) => g.state === "in").map((g) => g.memberId);

type Spoken = Pick<Item, "isCard" | "pick" | "options"> & { claims: Pick<Claim, "status" | "optionIds">[] | null };
export const isFirm = (c: { status: string }) => c.status !== "thinking";
export const liveOptions = (i: Pick<Item, "options">) => i.options.filter((o) => !o.withdrawn);
/** Options nobody has settled on yet. */
export function freeOptions(i: Spoken): Option[] {
  const got = new Set((i.claims ?? []).filter(isFirm).flatMap((c) => c.optionIds));
  return liveOptions(i).filter((o) => !got.has(o.id));
}
/** Is there nothing left here for someone else to give? */
export function isTaken(i: Spoken): boolean {
  if (i.isCard) return false; // nobody minds two gift cards
  const firm = (i.claims ?? []).filter(isFirm);
  if (i.pick === "one" || !liveOptions(i).length) return firm.length > 0;
  return freeOptions(i).length <= firm.filter((c) => !c.optionIds.length).length;
}

/** "Bookshop gift card", or "Slippers: Fleece" once someone has picked. */
export function giftName(i: Pick<Item, "title" | "isCard"> & { options?: Option[] }, c?: Claim): string {
  const name = i.isCard && !/gift ?card/i.test(i.title) ? `${i.title} gift card` : i.title;
  const picked = c ? (i.options ?? []).filter((o) => c.optionIds.includes(o.id)) : [];
  return picked.length ? `${name}: ${listNames(picked.map((o) => o.title))}` : name;
}
/** What this giver is spending, as far as anyone knows. */
export function cost(i: Item, c: Claim): number | null {
  if (i.isCard) return c.amount ?? i.price;
  const prices = i.options.filter((o) => c.optionIds.includes(o.id)).map((o) => o.price);
  return prices.length && prices.every((p) => p !== null) ? prices.reduce((a, b) => a! + b!, 0) : i.price;
}
export const mine = (c: Claim, ids: string[]) => giversIn(c).some((g) => ids.includes(g));

export const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });

export function shortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** By the viewer's own calendar. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
/** Too early to deliver. */
export const holdDelivery = (m: Member): boolean => !!m.homeFrom && m.homeFrom > today();

/** Is this event about all of these people? */
export const covers = (e: FamilyEvent, recipients: string[]) => e.everyone || recipients.every((r) => e.memberIds.includes(r));
export const openEvents = (s: State) => s.events.filter((e) => !e.closed);
export const isAhead = (e: FamilyEvent) => !!e.day && e.day > today();
export const isOver = (e: FamilyEvent) => !!e.day && e.day < today();
/** What's coming up next. One that's over and waiting to be wrapped up comes last. */
export const nextEvent = (list: FamilyEvent[]): FamilyEvent | undefined => list.find((e) => e.day && !isOver(e)) ?? list.find((e) => !e.day) ?? list.at(-1);
/** Which event a new gift is for: the one being looked at if it fits, or else the next that does. */
export function eventFor(s: State, recipients: string[], looking: FamilyEvent | null): string | null {
  if (looking && covers(looking, recipients)) return looking.id;
  return nextEvent(openEvents(s).filter((e) => covers(e, recipients)))?.id ?? null;
}
/** Does this claim belong in what they're looking at? One that isn't for any event counts wherever it could. */
export const inEvent = (looking: FamilyEvent | null, i: Pick<Item, "recipients">, c: Pick<Claim, "eventId">): boolean =>
  !looking || c.eventId === looking.id || (c.eventId === null && covers(looking, i.recipients));

export const forPath = (ids: string[]) => `/for/${[...ids].sort().join(".")}`;
export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
