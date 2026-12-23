import * as webpush from "web-push";
import { z } from "zod";
import { db } from "./db";
import { hashToken } from "./identity";

/** Something worth a buzz. Never put gift names or message text in one: lock screens are public. */
export interface Notice {
  to: string[]; // member ids
  title: string;
  body: string;
  url: string; // path to open
}

// We make requests to these addresses, so only real push services will do.
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

export const Subscription = z.object({
  endpoint: z.url().max(2000).refine((u) => { const { protocol, hostname, port } = new URL(u); return protocol === "https:" && !port && SERVICES.test(hostname); }, "This browser's notification service isn't supported."),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{20,30}=*$/) }),
});

type Keys = { publicKey: string; privateKey: string };

export async function siteKeys(): Promise<Keys> {
  const find = async () => (await db()`select value from wishlist.settings where key = 'vapid'`)[0]?.value as Keys | undefined;
  const have = await find();
  if (have) return have;
  await db()`insert into wishlist.settings (key, value) values ('vapid', ${db().json({ ...webpush.generateVAPIDKeys() })}) on conflict do nothing`;
  return (await find())!;
}

export async function isSubscribed(token: string): Promise<boolean> {
  return (await db()`select 1 from wishlist.push_subscriptions where token_hash = ${hashToken(token)}`).length > 0;
}

export async function subscribe(token: string, s: z.infer<typeof Subscription>) {
  // One device, one person: a new sign-in on this device takes the subscription over.
  await db()`delete from wishlist.push_subscriptions where token_hash = ${hashToken(token)}`;
  await db()`insert into wishlist.push_subscriptions (endpoint, p256dh, auth, token_hash)
    values (${s.endpoint}, ${s.keys.p256dh}, ${s.keys.auth}, ${hashToken(token)})
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, token_hash = excluded.token_hash`;
}

export async function unsubscribe(token: string) {
  await db()`delete from wishlist.push_subscriptions where token_hash = ${hashToken(token)}`;
}

export async function deliver(notices: Notice[], origin: string, send: typeof webpush.sendNotification = webpush.sendNotification) {
  for (const n of notices) {
    if (!n.to.length) continue;
    const devices = await db()`select p.* from wishlist.push_subscriptions p
      join wishlist.sessions s on s.token_hash = p.token_hash where s.member_id = any(${n.to}::uuid[])`;
    if (!devices.length) continue;
    const keys = await siteKeys();
    const subject = origin.startsWith("https://") ? origin : "https://localhost";
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url });
    await Promise.all(devices.map(async (d) => {
      try {
        await send({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { vapidDetails: { subject, ...keys }, TTL: 60 * 60 * 24, timeout: 8000 });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        // The device uninstalled the app or turned notifications off.
        if (status === 404 || status === 410) await db()`delete from wishlist.push_subscriptions where endpoint = ${d.endpoint}`;
        else console.error("push failed", status ?? (e as Error).message);
      }
    }));
  }
}
