import { z } from "zod";
import { answer, requireMe } from "@/server/http";
import { readMessages } from "@/server/messages";

const Query = z.object({ kind: z.enum(["sans", "dm"]), ids: z.array(z.uuid()).max(60) });

export function GET(req: Request) {
  return answer(async () => {
    const who = await requireMe();
    const q = new URL(req.url).searchParams;
    const { kind, ids } = Query.parse({ kind: q.get("kind"), ids: (q.get("ids") ?? "").split(",").filter(Boolean) });
    return readMessages(who, kind, ids);
  });
}
