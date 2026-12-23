import { after } from "next/server";
import { answer, requireMe } from "@/server/http";
import { tryPictures } from "@/server/pictures";
import { currentRev, readState } from "@/server/state";

export function GET(req: Request) {
  return answer(async () => {
    const who = await requireMe();
    const known = Number(new URL(req.url).searchParams.get("rev") ?? 0);
    // Polled often, so the usual answer is a few bytes.
    if (known && (await currentRev(who)) === known) return { unchanged: true };
    after(() => tryPictures(who.familyId));
    return readState(who);
  });
}
