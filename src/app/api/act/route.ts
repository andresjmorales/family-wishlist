import { after } from "next/server";
import { Action, act } from "@/server/actions";
import { answer, requireMe } from "@/server/http";
import { tryPictures } from "@/server/pictures";
import { deliver } from "@/server/push";

export function POST(req: Request) {
  return answer(async () => {
    const who = await requireMe();
    const action = Action.parse(await req.json());
    const state = await act(who, action, (notices) => after(() => deliver(notices, new URL(req.url).origin)));
    if (action.type === "addItems" || action.type === "editItem") after(() => tryPictures(who.familyId));
    return state;
  });
}
