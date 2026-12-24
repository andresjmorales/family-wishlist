import { z } from "zod";
import { answer, remember, sessionToken } from "@/server/http";
import { createFamily, endSession, enterAs } from "@/server/identity";

const name = z.string().trim().min(1, "A name is needed.").max(40, "Keep names under 40 characters.");
const Body = z.union([
  z.object({ family: z.string().trim().min(1, "Give your family a name.").max(60), you: name, pin: z.string().regex(/^\d{4,8}$/, "A PIN is 4 to 8 digits."), others: z.array(name).max(50), setupCode: z.string().max(200).optional() }),
  z.object({ code: z.string().max(64), memberId: z.uuid(), pin: z.string().max(8).optional() }),
  z.object({ code: z.string().max(64), newName: name }),
]);

export function POST(req: Request) {
  return answer(async () => {
    const body = Body.parse(await req.json());
    const before = await sessionToken();
    if ("family" in body) {
      const made = await createFamily(body);
      await remember(made.token, made.code);
    } else {
      const { token } = await enterAs(body.code, body);
      await remember(token, body.code);
    }
    // Whoever used this device before is out, and so are their notifications.
    if (before) await endSession(before);
    return { ok: true };
  });
}
