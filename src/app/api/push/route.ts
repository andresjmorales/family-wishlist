import { after } from "next/server";
import { z } from "zod";
import { answer, requireMe, sessionToken } from "@/server/http";
import { deliver, isSubscribed, siteKeys, subscribe, Subscription, unsubscribe } from "@/server/push";

export function GET() {
  return answer(async () => {
    await requireMe();
    return { key: (await siteKeys()).publicKey, on: await isSubscribed((await sessionToken())!) };
  });
}

const Body = z.object({ subscription: Subscription.nullable() });

export function POST(req: Request) {
  return answer(async () => {
    const who = await requireMe();
    const token = (await sessionToken())!;
    const { subscription } = Body.parse(await req.json());
    if (!subscription) await unsubscribe(token);
    else {
      await subscribe(token, subscription);
      after(() => deliver([{ to: [who.id], title: "Notifications are on", body: "You'll hear about messages and joint gifts. Gift names never show up here.", url: "/" }], new URL(req.url).origin));
    }
    return { on: !!subscription };
  });
}
