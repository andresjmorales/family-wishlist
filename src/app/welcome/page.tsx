import { FamilyLink, StartForm } from "@/components/doors";

export const dynamic = "force-dynamic";

export default function Welcome() {
  return (
    <main className="door">
      <div className="papers" aria-hidden>{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className={`wrap wrap-${i}`} />)}</div>
      <div className="stack">
        <p className="brand"><img src="/icon-192.png" alt="" width={40} height={40} />Hushlist</p>
        <h1>Everyone&apos;s wishlists in one place, without spoiling the surprise</h1>
        <p>See who&apos;s getting what for whom, go in on gifts together, and talk it over with everyone except the person it&apos;s for. No accounts: your family opens a private link and taps their name.</p>
      </div>
      <FamilyLink />
      <StartForm needsCode={!!process.env.SETUP_CODE} />
    </main>
  );
}
