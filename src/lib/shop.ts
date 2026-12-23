const SHORT: Record<string, string> = { "a.co": "amazon.com", "amzn.to": "amazon.com", "amzn.com": "amazon.com", "etsy.me": "etsy.com" };

/** "https://www.target.com/p/123" is from target.com. */
export function shopName(url: string | null): string {
  try {
    const host = new URL(url ?? "").hostname.replace(/^(www\d?|m)\./, "");
    return SHORT[host] ?? host;
  } catch {
    return "";
  }
}

/** Splits text into plain parts and web links. */
export function splitLinks(text: string): { text: string; href?: string }[] {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?')\]])/i).map((t, i) => (i % 2 ? { text: t, href: t } : { text: t })).filter((p) => p.text);
}
