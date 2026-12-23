// Turns a pasted wishlist (usually out of a Google Doc) into gifts. People
// write lines under other lines to mean different things, so this makes a guess
// and the paste screen lets them correct it.

export interface ParsedItem {
  title: string;
  url: string | null;
  price: number | null;
  notes: string;
  isCard: boolean;
}
export interface ParsedLine extends ParsedItem {
  raw: string; // as written, for when it turns out to be a note
  remark: boolean; // "either is fine" is about the options, not one of them
}
export type Under = "gifts" | "options" | "notes";
export interface ParsedEntry extends ParsedItem {
  lines: ParsedLine[]; // what was written under it
  as: Under; // and what we think those lines are
  pick: "one" | "any";
}

const URL_RE = /https?:\/\/[^\s<>"]+/i;
// One plain price. Ranges like $50-$80 stay in the title, since either number would mislead.
const PRICE_RE = /(?<!\d\s?[-–—]\s?)(?:^|[\s(~:–—-])(?<!\d\s?[-–—]\s?)\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d,.]*\d|\s?[-–]\s?\$?\d)\)?/;
const BULLET_RE = /^\s*(?:[-*•◦▪●○■–—☐☑✓]|\[[ x]?\]|\d{1,3}[.)])\s+/i;
const MD_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi;

const REMARK_RE = /\beither\b|\bor both\b|\bwhichever\b|\bpick (?:one|any)\b|\b(?:any|one) of (?:these|them|the)\b|\bone or the other\b|\bnot both\b|\b(?:both|all|any) (?:are|is|would be|work)\b/i;
const MANY_RE = /\b(?:both|all|any)\b|\bor more\b/i;
const ONE_RE = /\bnot both\b|\b(?:just|only|pick) one\b|\bnot all\b/i;
const CARDS_RE = /^(?:e-?)?gift ?(?:cards?|certificates?)$/i;
const WHOLE_LIST_RE = /\b(?:wish ?)?list\b|\bchristmas\b|\bxmas\b|\bbirthday\b|\bholidays?\b|\bideas\b/i;

function readLine(raw: string): ParsedItem {
  let line = raw;
  const url = line.match(URL_RE)?.[0].replace(/[),.;]+$/, "") ?? null;
  if (url) line = line.replace(url, " ");
  const priceMatch = line.match(PRICE_RE);
  const price = priceMatch ? Number(priceMatch[1].replace(/,/g, "") + (priceMatch[2] ?? "")) : null;
  if (priceMatch) line = line.replace(priceMatch[0], " ");
  const title = line.replace(/\*\*|__/g, "").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").trim();
  return { title: title.slice(0, 200), url, price, notes: "", isCard: false };
}

/** "Bookshop (the one on Main St)" as a gift card: the store, then the rest. */
function asCard(i: ParsedItem): ParsedItem {
  const [, store, rest] = i.title.match(/^(.+?)\s*\(([^)]+)\)$/) ?? [null, i.title, ""];
  const name = store.replace(/\s+(?:e-?)?gift ?(?:cards?|certificates?)$/i, "");
  return { ...i, title: name, notes: [rest, i.notes].filter(Boolean).join("\n"), isCard: true };
}
function spotCard(i: ParsedItem): ParsedItem {
  const to = i.title.match(/^(?:an? )?(?:e-?)?gift ?(?:cards?|certificates?) (?:to|for|from|at) (.+)$/i)?.[1];
  if (to) return asCard({ ...i, title: to });
  return /\S\s+(?:e-?)?gift ?(?:cards?|certificates?)(?:\s*\([^)]+\))?$/i.test(i.title) ? asCard(i) : i;
}

interface Branch {
  indent: number;
  bullet: boolean;
  raw: string;
  item: ParsedItem;
  kids: Branch[];
}

function toTree(text: string): Branch[] {
  const top: Branch[] = [];
  const open: Branch[] = []; // the lines this one could be under, outermost first
  let last: Branch | undefined;
  let bulletsAreGifts: boolean | undefined;
  for (const written of text.split(/\r?\n/)) {
    const bullet = BULLET_RE.test(written);
    const raw = written.replace(BULLET_RE, "").replace(MD_LINK_RE, "$1 $2").trim();
    if (!raw) continue;
    const item = readLine(raw);
    if (!item.title && !item.url) continue;
    // Starting with a bullet means bullets are how this person lists gifts.
    bulletsAreGifts ??= bullet;
    const indent = written.match(/^\s*/)![0].replace(/\t/g, "    ").length;

    if (!item.title && !bullet && last && !last.item.url) {
      // A bare link on its own line belongs to the item above it.
      last.item.url = item.url;
      last.item.price ??= item.price;
      last.raw += ` ${raw}`;
      continue;
    }
    const isUnder = (p: Branch) => bullet && (indent > p.indent || (!p.bullet && !bulletsAreGifts && indent === p.indent));
    while (open.length && !isUnder(open.at(-1)!)) open.pop();
    last = { indent, bullet, raw, item, kids: [] };
    (open.at(-1)?.kids ?? top).push(last);
    open.push(last);
  }
  return top;
}

const named = (i: ParsedItem): ParsedItem => (i.title ? i : { ...i, title: shopName(i.url!) });
const flat = (nodes: Branch[]): Branch[] => nodes.flatMap((n) => [n, ...flat(n.kids)]);
const under = (n: Branch) => flat(n.kids).map((k) => k.raw).join("\n");

function readNode(n: Branch, alone: boolean): ParsedEntry[] {
  const entry = (as: Under, more: Partial<ParsedEntry> = {}): ParsedEntry[] => [{
    ...spotCard(named(n.item)), pick: "one", as,
    lines: (as === "notes" ? flat(n.kids) : n.kids).map((k) => {
      const item = { ...named(k.item), notes: as === "notes" ? "" : under(k) };
      return { ...item, raw: k.raw, remark: !k.item.url && REMARK_RE.test(k.raw) };
    }),
    ...more,
  }];
  const inline = n.item.title.match(/^gift ?cards?\s*[:–—-]\s*(.+)$/i)?.[1];
  if (inline && !n.kids.length && !n.item.url)
    return inline.split(/\s*,\s*/).filter(Boolean).flatMap((title) => [{ ...asCard({ ...n.item, title }), lines: [], as: "notes" as const, pick: "one" as const }]);
  if (!n.kids.length) return entry("notes");

  if (CARDS_RE.test(n.item.title)) {
    const [e] = entry("gifts", { isCard: true });
    return [{ ...e, lines: e.lines.map((l) => ({ ...l, ...asCard(l) })) }];
  }
  const remarks = [n, ...n.kids].filter((k) => (k === n || !k.item.url) && REMARK_RE.test(k.raw)).map((k) => k.raw).join(" ");
  const real = n.kids.filter((k) => k.item.url || !REMARK_RE.test(k.raw));
  if (remarks && real.length > 1) return entry("options", { pick: MANY_RE.test(remarks) && !ONE_RE.test(remarks) ? "any" : "one" });

  const bare = n.kids.filter((k) => !k.item.title);
  if (bare.length && bare.length === n.kids.length && !n.item.url) {
    if (bare.length > 1) return entry("options");
    return [{ ...entry("notes", { url: bare[0].item.url, price: n.item.price ?? bare[0].item.price })[0], lines: [] }];
  }
  if (n.item.url || n.item.price !== null) return entry("notes");
  const wholeList = WHOLE_LIST_RE.test(n.item.title) || (alone && n.kids.length > 2);
  // A heading over gifts that have lines of their own.
  if (n.kids.some((k) => k.kids.length) && (wholeList || /:\W*$/.test(n.raw))) return n.kids.flatMap((k) => readNode(k, false));
  const linked = n.kids.filter((k) => k.item.url).length;
  return entry(wholeList || /:\W*$/.test(n.raw) || linked * 2 > n.kids.length ? "gifts" : "notes");
}

export function parseList(text: string): ParsedEntry[] {
  const top = toTree(text);
  return top.flatMap((n) => readNode(n, top.length === 1));
}

interface Settled extends ParsedItem {
  options: ParsedItem[];
  pick: "one" | "any";
}
/** What an entry becomes once we know what its lines are. */
export function settle({ lines, as, pick, ...head }: ParsedEntry): Settled[] {
  const notes = (...parts: string[]) => parts.filter(Boolean).join("\n").slice(0, 1000);
  const plain = ({ title, url, price, notes, isCard }: ParsedItem) => ({ title, url, price, notes: notes.slice(0, 1000), isCard });
  if (!lines.length) return [{ ...head, notes: notes(head.notes), options: [], pick: "one" }];
  if (as === "gifts") return lines.map((l) => ({ ...plain(l), options: [], pick: "one" }));
  if (as === "notes") return [{ ...head, notes: notes(head.notes, ...lines.map((l) => l.raw)), options: [], pick: "one" }];
  const options = lines.filter((l) => !l.remark);
  const said = lines.flatMap((l) => (l.remark ? l.raw : l.notes ? `${l.title}: ${l.notes}` : []));
  return [{ ...head, isCard: false, notes: notes(head.notes, ...said), options: options.map(plain), pick }];
}

function shopName(url: string): string {
  try {
    return `Something from ${new URL(url).hostname.replace(/^www\./, "")}`;
  } catch {
    return "A link";
  }
}

/** Google wraps links in exported docs as google.com/url?q=<the real one>. */
export function unwrapGoogle(href: string): string {
  try {
    const u = new URL(href);
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === "/url") return u.searchParams.get("q") ?? href;
  } catch {}
  return href;
}

/** Copied rich text hides links behind words. This puts them back in the open. */
export function richTextToLines(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("style, script").forEach((n) => n.remove());
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = unwrapGoogle(a.getAttribute("href")!);
    if (!/^https?:/i.test(href)) return;
    const label = a.textContent?.trim() ?? "";
    a.textContent = /^https?:/i.test(label) || !label ? ` ${href} ` : `${label} ${href} `;
  });
  const lines: string[] = [""];
  let bullet = ""; // waiting for the words it belongs to
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const words = node.textContent!.replace(/\s+/g, " ");
      const line = lines[lines.length - 1];
      lines[lines.length - 1] = line.trim() || !words.trim() ? line + words : bullet + words.trimStart();
      if (words.trim()) bullet = "";
      return;
    }
    if (node instanceof Element && node.tagName === "LI") {
      let depth = -1;
      for (let up = node.parentElement; up; up = up.parentElement) if (/^(UL|OL)$/.test(up.tagName)) depth++;
      bullet = `${"  ".repeat(Math.max(0, depth))}* `;
    }
    const block = node instanceof Element && /^(P|DIV|LI|UL|OL|H[1-6]|TR|BR|TABLE)$/.test(node.tagName);
    if (block) lines.push("");
    node.childNodes.forEach(walk);
    if (node instanceof Element && node.tagName === "LI") bullet = "";
    if (block) lines.push("");
  };
  walk(doc.body);
  return lines.map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n");
}
