// Where the installed app starts. A phone's home-screen app may not share
// cookies with the browser, so it has to know which family it belongs to.
import { redirect } from "next/navigation";
import { me } from "@/server/http";

export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  redirect((await me()) ? "/" : `/join/${encodeURIComponent(code)}`);
}
