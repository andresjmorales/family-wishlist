import { z } from "zod";
import { answer, requireMe } from "@/server/http";
import { lookUp } from "@/server/link";

const Body = z.object({ url: z.string().max(2000).regex(/^https?:\/\//i) });

export const maxDuration = 30;

export function POST(req: Request) {
  return answer(async () => {
    await requireMe();
    return lookUp(Body.parse(await req.json()).url);
  });
}
