import { Action, act } from "@/server/actions";
import { answer, requireMe } from "@/server/http";

export function POST(req: Request) {
  return answer(async () => act(await requireMe(), Action.parse(await req.json())));
}
