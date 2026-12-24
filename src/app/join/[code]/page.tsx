import type { Metadata } from "next";
import Link from "next/link";
import { JoinForm } from "@/components/doors";
import { preview } from "@/lib/preview";
import { lookupInvite } from "@/server/identity";
import { cache } from "react";

export const dynamic = "force-dynamic";
const lookup = cache(lookupInvite);

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const family = await lookup(code);
  return {
    ...preview(family ? `${family.name} on Hushlist` : "Hushlist", "Tap your name to see everyone's wishlists. No account needed."),
    manifest: `/open/${encodeURIComponent(code)}/manifest.webmanifest`,
  };
}

export default async function Join({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const family = await lookup(code);
  if (!family) {
    return (
      <main className="door">
        <h1>This link doesn&apos;t work any more</h1>
        <p>Someone may have replaced it. Ask your family for the latest one.</p>
        <div><Link className="btn" href="/welcome">Go to the home page</Link></div>
      </main>
    );
  }
  return (
    <main className="door">
      <div><p className="muted">{family.name}</p><h1>Which one are you?</h1></div>
      <JoinForm code={code} people={family.people} />
      <p className="small muted">Not your family? <Link href="/welcome">Go to the home page</Link>.</p>
    </main>
  );
}
