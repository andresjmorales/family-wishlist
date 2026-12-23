import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { FamilyProvider } from "@/components/family";
import { Frame } from "@/components/frame";
import { me, rememberedFamily } from "@/server/http";
import { lookupInvite } from "@/server/identity";
import { tryPictures } from "@/server/pictures";
import { readState } from "@/server/state";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [code, who] = await Promise.all([rememberedFamily(), me()]);
  return {
    ...(who && { title: `Hushlist - ${who.family}` }),
    ...(code && { manifest: `/open/${encodeURIComponent(code)}/manifest.webmanifest` }),
  };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const who = await me();
  if (!who) {
    const code = await rememberedFamily();
    redirect(code && (await lookupInvite(code)) ? `/join/${code}` : "/welcome");
  }
  after(() => tryPictures(who.familyId));
  return (
    <FamilyProvider initial={await readState(who)}>
      <Frame>{children}</Frame>
    </FamilyProvider>
  );
}
