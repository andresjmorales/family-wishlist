import { answer, requireMe } from "@/server/http";
import { readUpload } from "@/server/uploads";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let found: Awaited<ReturnType<typeof readUpload>> | undefined;
  const failed = await answer(async () => { found = await readUpload(await requireMe(), id); return null; });
  if (!found) return failed;
  return new Response(new Uint8Array(found.data), {
    headers: { "Content-Type": found.type, "Cache-Control": "private, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
