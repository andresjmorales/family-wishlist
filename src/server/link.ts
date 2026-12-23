// Looks up a shop link's product name, price and picture, so people don't have to.
// Best effort: big shops often turn away anything that isn't a person's browser.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

const MAX_BYTES = 3_000_000;
const TIMEOUT = 8_000;

// The address comes from a person, so it must never reach anything private.
const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(ip, bits, "ipv4");
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const tunnelV6 = new net.BlockList(); // ranges that can carry a private IPv4 address inside
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) tunnelV6.addSubnet(ip, bits, "ipv6");

export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  return net.isIPv6(ip) && publicV6.check(ip, "ipv6") && !tunnelV6.check(ip, "ipv6");
}

type Allowed = (ip: string) => boolean;

function request(url: URL, allowed: Allowed): Promise<{ redirect: string } | { html: string }> {
  return new Promise((resolve, reject) => {
    // Checking inside the lookup means the address checked is the address used.
    const lookup: net.LookupFunction = (host, options, done) => {
      dns.lookup(host, { ...options, all: true }, (err, found) => {
        if (err) return done(err, "", 0);
        if (!found.length || found.some((a) => !allowed(a.address))) return done(new Error("private address"), "", 0);
        if (options.all) done(null, found as never);
        else done(null, found[0].address, found[0].family);
      });
    };
    const req = (url.protocol === "https:" ? https : http).get(url, {
      lookup,
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.8",
        "Accept-Encoding": "gzip, deflate, br",
      },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        return resolve({ redirect: res.headers.location });
      }
      if (status !== 200 || !/html/i.test(res.headers["content-type"] ?? "")) {
        res.destroy();
        return reject(new Error(`status ${status}`));
      }
      const enc = res.headers["content-encoding"];
      const body = enc === "gzip" || enc === "deflate" ? res.pipe(zlib.createUnzip()) : enc === "br" ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = () => resolve({ html: Buffer.concat(chunks).toString("utf8") });
      body.on("data", (c: Buffer) => {
        chunks.push(c);
        size += c.length;
        if (size > MAX_BYTES) { res.destroy(); finish(); }
      });
      body.on("end", finish);
      body.on("error", reject);
      res.on("error", reject);
    });
    req.on("error", reject);
  });
}

/** The page, and where it turned out to be after any redirects. */
export async function fetchPage(address: string, allowed: Allowed = isPublicAddress): Promise<{ html: string; url: string }> {
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error("not a web link");
    // Raw IPs skip the lookup check above, and no shop uses one.
    if (allowed === isPublicAddress && (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) || url.port)) throw new Error("not a shop link");
    const got = await request(url, allowed);
    if ("html" in got) return { html: got.html, url: url.href };
    url = new URL(got.redirect, url);
  }
  throw new Error("too many redirects");
}

export interface Product {
  title: string | null;
  price: number | null;
  image: string | null;
}

export async function lookUp(address: string): Promise<Product> {
  try {
    const { html, url } = await fetchPage(address);
    return readProduct(html, url);
  } catch {
    return { title: null, price: null, image: null };
  }
}

/* ---------- reading the page ---------- */

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", reg: "®", trade: "™" };
const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== "#") return entities[e.toLowerCase()] ?? all;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
const tidy = (s: unknown) => (typeof s === "string" ? decode(s).replace(/\s+/g, " ").trim().slice(0, 200) : "") || null;

function toPrice(raw: unknown, currency: unknown): number | null {
  // Everything here is shown in dollars, so another currency is worse than nothing.
  if (typeof currency === "string" && currency.trim() && currency.trim().toUpperCase() !== "USD") return null;
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\s*\$?\s*[\d,]*\.?\d+\s*$/.test(raw) ? Number(raw.replace(/[$,\s]/g, "")) : NaN;
  return n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

type Json = Record<string, unknown>;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : [v]).filter((x): x is Json => !!x && typeof x === "object");

function offerPrice(offers: unknown): number | null {
  for (const o of list(offers)) {
    const own = toPrice(o.price ?? o.lowPrice, o.priceCurrency);
    if (own) return own;
    for (const spec of list(o.priceSpecification)) {
      const p = toPrice(spec.price, spec.priceCurrency ?? o.priceCurrency);
      if (p) return p;
    }
    const nested = o.offers ? offerPrice(o.offers) : null;
    if (nested) return nested;
  }
  return null;
}

function findProduct(node: unknown, depth = 0): Json | null {
  if (depth > 6 || !node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) { const p = findProduct(n, depth + 1); if (p) return p; }
    return null;
  }
  const o = node as Json;
  const types = [o["@type"]].flat().map(String);
  if (types.some((t) => /(^|\/)(Product|ProductGroup|IndividualProduct|Book)$/.test(t))) return o;
  return findProduct(o["@graph"], depth + 1) ?? findProduct(o.mainEntity, depth + 1);
}

/** Shops give pictures as a string, a list, or an ImageObject. Takes the first usable one. */
function toImage(raw: unknown, base: string): string | null {
  for (const one of Array.isArray(raw) ? raw : [raw]) {
    const text = typeof one === "string" ? one : one && typeof one === "object" ? ((one as Json).contentUrl ?? (one as Json).url) : null;
    if (typeof text !== "string" || !text.trim()) continue;
    try {
      const url = new URL(decode(text.trim()), base);
      if (url.protocol === "http:") url.protocol = "https:"; // browsers won't show the other kind on a secure page
      if (url.protocol === "https:" && url.href.length <= 2000) return url.href;
    } catch { /* try the next one */ }
  }
  return null;
}

export function readProduct(html: string, base: string): Product {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (n: string) => tag.match(new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find((x) => x !== undefined);
    const key = (attr("property") ?? attr("name") ?? attr("itemprop"))?.toLowerCase();
    const content = attr("content");
    if (key && content && !meta.has(key)) meta.set(key, content);
  }

  let title: string | null = null;
  let price: number | null = null;
  let image: string | null = null;
  for (const [, raw] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try { data = JSON.parse(raw.trim()); } catch { continue; }
    const p = findProduct(data);
    if (!p) continue;
    title ??= tidy(p.name);
    image ??= toImage(p.image, base) ?? list(p.hasVariant).map((v) => toImage(v.image, base)).find((x) => x) ?? null;
    price ??= offerPrice(p.offers) ?? list(p.hasVariant).map((v) => offerPrice(v.offers)).find((x) => x) ?? null;
  }

  // Amazon keeps its price in the page's own data.
  price ??= toPrice(html.match(/"priceAmount":\s*([\d.]+),\s*"currencySymbol":\s*"\$"/)?.[1], "USD");
  const currency = meta.get("product:price:currency") ?? meta.get("og:price:currency") ?? meta.get("pricecurrency");
  price ??= toPrice(meta.get("product:price:amount") ?? meta.get("og:price:amount") ?? meta.get("price"), currency);
  for (const key of ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"]) image ??= toImage(meta.get(key), base);
  // Amazon has none of the above, only its main photo.
  const main = html.match(/<img\b[^>]*\bid="landingImage"[^>]*>/i)?.[0];
  image ??= toImage(["data-old-hires", "src"].map((n) => main?.match(new RegExp(`\\s${n}="(https:[^"]+)"`, "i"))?.[1]), base);
  title ??= tidy(meta.get("og:title")) ?? tidy(meta.get("twitter:title")) ?? tidy(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  // "Prove you're human" pages come back looking like success.
  if (title && !price && /^(just a moment|robot|access denied|attention required|are you (a )?(human|robot)|pardon our interruption|captcha|verify|amazon\.com$|blocked|sorry)/i.test(title)) title = null;
  return { title, price, image: title ? image : null };
}
