import type { Claim, Item, Member, State } from "./types";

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
export const isFirm = (c: Claim) => c.status !== "thinking";
export const isTaken = (i: Item) => (i.claims ?? []).some(isFirm);
export const mine = (c: Claim, ids: string[]) => giversIn(c).some((g) => ids.includes(g));

export const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });

export function shortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Still away, going by the viewer's own calendar. */
export function isAway(m: Member): boolean {
  if (!m.homeFrom) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return m.homeFrom > today;
}

export const forPath = (ids: string[]) => `/for/${[...ids].sort().join(".")}`;
export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
