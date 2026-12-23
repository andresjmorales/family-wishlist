import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FamilyProvider } from "@/components/family";
import { Frame } from "@/components/frame";
import { me, rememberedFamily } from "@/server/http";
import { lookupInvite } from "@/server/identity";
import { readState } from "@/server/state";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const code = await rememberedFamily();
  return code ? { manifest: `/open/${encodeURIComponent(code)}/manifest.webmanifest` } : {};
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const who = await me();
  if (!who) {
    const code = await rememberedFamily();
    redirect(code && (await lookupInvite(code)) ? `/join/${code}` : "/welcome");
  }
  return (
    <FamilyProvider initial={await readState(who)}>
      <Frame>{children}</Frame>
    </FamilyProvider>
  );
}
