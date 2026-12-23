import { after } from "next/server";
import { Action, act } from "@/server/actions";
import { answer, requireMe } from "@/server/http";
import { deliver } from "@/server/push";

export function POST(req: Request) {
  return answer(async () =>
    act(await requireMe(), Action.parse(await req.json()), (notices) => after(() => deliver(notices, new URL(req.url).origin))),
  );
}
