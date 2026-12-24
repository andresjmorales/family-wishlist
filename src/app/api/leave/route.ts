import { z } from "zod";
import { answer, forget, forgetFamily, me, sessionToken } from "@/server/http";
import { endSession, inviteCodeOf } from "@/server/identity";

// stay: someone else is about to pick their name. family: take that one off this device's list.
const Body = z.union([z.object({ family: z.string().max(64) }), z.object({ stay: z.boolean().default(true) })]);

export function POST(req: Request) {
  return answer(async () => {
    const body = Body.parse(await req.json());
    if ("family" in body) {
      await forgetFamily(body.family);
      return { ok: true };
    }
    const token = await sessionToken();
    const who = await me();
    if (token) await endSession(token);
    await forget(who && (await inviteCodeOf(who.familyId)), body.stay);
    return { ok: true };
  });
}
