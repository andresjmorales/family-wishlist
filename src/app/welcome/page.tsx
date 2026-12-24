import Link from "next/link";
import { FamilyLink, StartForm, YourFamilies } from "@/components/doors";
import { knownFamilies, me } from "@/server/http";
import { lookupFamilies } from "@/server/identity";

export const dynamic = "force-dynamic";

/** The home page, for anyone who isn't in a family right now, or wants a different one. */
export default async function Welcome() {
  const who = await me();
  const families = await lookupFamilies(await knownFamilies());
  return (
    <main className="door">
      <div className="papers" aria-hidden>{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className={`wrap wrap-${i}`} />)}</div>
      <div className="stack">
        <p className="brand"><img src="/icon-192.png" alt="" width={40} height={40} />Hushlist</p>
        <h1>Everyone&apos;s wishlists in one place, without spoiling the surprise</h1>
        <p>See who&apos;s getting what for whom, go in on gifts together, and talk it over with everyone except the person it&apos;s for. No accounts: your family opens a private link and taps their name.</p>
      </div>
      {who && <div className="nudge spread"><p className="grow">You&apos;re signed in to <b>{who.family}</b> as {who.name}.</p><Link className="btn primary" href="/">Go back in</Link></div>}
      {families.length > 0 && <YourFamilies families={families} />}
      <FamilyLink known={families.length > 0} />
      <StartForm needsCode={!!process.env.SETUP_CODE} />
    </main>
  );
}
