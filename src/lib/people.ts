import type { Claim, Item, Member, Option, State } from "./types";

export const byId = (s: State, id: string): Member | undefined => s.members.find((m) => m.id === id);
export const current = (s: State) => s.members.filter((m) => !m.archived);

export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "nobody";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Names people, folding a whole unit into its own name ("Mom & Dad"). */
export function label(s: State, ids: string[], opts: { you?: boolean } = {}): string {
  const left = new Set(ids);
  const names: string[] = [];
  for (const u of s.units) {
    const inUnit = current(s).filter((m) => m.unitId === u.id).map((m) => m.id);
    if (inUnit.length > 1 && inUnit.every((m) => left.has(m)) && !(opts.you && left.has(s.me) && inUnit.includes(s.me))) {
      names.push(u.name);
      inUnit.forEach((m) => left.delete(m));
    }
  }
  const singles = s.members.filter((m) => left.has(m.id) && !(opts.you && m.id === s.me)).map((m) => m.name);
  const you = opts.you && left.has(s.me) ? ["You"] : [];
  return listNames([...you, ...singles, ...names]);
}

/** Me and whoever I usually give with. */
export function us(s: State): string[] {
  const unit = byId(s, s.me)?.unitId;
  return unit ? current(s).filter((m) => m.unitId === unit).map((m) => m.id) : [s.me];
}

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

/** Too early to deliver, going by the viewer's own calendar. */
export function holdDelivery(m: Member): boolean {
  if (!m.homeFrom) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return m.homeFrom > today;
}

export const forPath = (ids: string[]) => `/for/${[...ids].sort().join(".")}`;
export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
