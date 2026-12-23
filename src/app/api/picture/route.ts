import { answer, requireMe } from "@/server/http";
import { saveUpload } from "@/server/uploads";

export function POST(req: Request) {
  return answer(async () => ({ image: await saveUpload(await requireMe(), req) }));
}
