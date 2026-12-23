import { answer, forget, sessionToken } from "@/server/http";
import { endSession } from "@/server/identity";

export function POST() {
  return answer(async () => {
    const token = await sessionToken();
    if (token) await endSession(token);
    await forget();
    return { ok: true };
  });
}
