// Turns a pasted wishlist (usually out of a Google Doc) into separate items.

export interface ParsedItem {
  title: string;
  url: string | null;
  price: number | null;
}

const URL_RE = /https?:\/\/[^\s<>"]+/i;
// One plain price. Ranges like $50-$80 stay in the title, since either number would mislead.
const PRICE_RE = /(?<!\d\s?[-–—]\s?)(?:^|[\s(~:–—-])(?<!\d\s?[-–—]\s?)\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d,.]*\d|\s?[-–]\s?\$?\d)\)?/;
const BULLET_RE = /^\s*(?:[-*•◦▪●○■–—☐☑✓]|\[[ x]?\]|\d{1,3}[.)])\s+/i;

export function parseList(text: string): ParsedItem[] {
  const out: ParsedItem[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(BULLET_RE, "").trim();
    if (!line) continue;

    const url = line.match(URL_RE)?.[0].replace(/[),.;]+$/, "") ?? null;
    if (url) line = line.replace(url, " ");
    const priceMatch = line.match(PRICE_RE);
    const price = priceMatch ? Number(priceMatch[1].replace(/,/g, "") + (priceMatch[2] ?? "")) : null;
    if (priceMatch) line = line.replace(priceMatch[0], " ");
    const title = line.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").trim();

    const previous = out.at(-1);
    if (!title && url && previous && !previous.url) {
      // A bare link on its own line belongs to the item above it.
      previous.url = url;
      previous.price ??= price;
      continue;
    }
    if (!title && !url) continue;
    out.push({ title: (title || shopName(url!)).slice(0, 200), url, price });
  }
  return out;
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
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      lines[lines.length - 1] += node.textContent!.replace(/\s+/g, " ");
      return;
    }
    const block = node instanceof Element && /^(P|DIV|LI|UL|OL|H[1-6]|TR|BR|TABLE)$/.test(node.tagName);
    if (block) lines.push("");
    node.childNodes.forEach(walk);
    if (block) lines.push("");
  };
  walk(doc.body);
  return lines.map((l) => l.trim()).filter(Boolean).join("\n");
}
