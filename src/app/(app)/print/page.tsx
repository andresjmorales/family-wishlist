"use client";

import Link from "next/link";
import { useState } from "react";
import { useFamily } from "@/components/family";
import { byId, giftName, giversIn, isAway, isFirm, label, shortDate } from "@/lib/people";

export default function Print() {
  const { s } = useFamily();
  const [every, setEvery] = useState(false);
  const [skip, setSkip] = useState<string[]>([]);
  const cards = s.items.flatMap((item) => (item.claims ?? []).map((claim) => ({ item, claim })))
    .filter(({ claim }) => giversIn(claim).includes(s.me) && isFirm(claim) && claim.status !== "given" && !claim.inStore && (every || claim.delivery === "printout"));
  const chosen = cards.filter((c) => !skip.includes(c.claim.id));

  return (
    <div className="stack-lg">
      <div className="stack no-print">
        <Link href="/plans" className="small">Back to gift plans</Link>
        <h1>Cards to hand over</h1>
        <p className="muted">One card per gift that&apos;s being shipped later. Print, cut, and put them under the tree. Four fit on a page.</p>
        <label className="check"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} />Include gifts I&apos;m handing over in person</label>
        {cards.map(({ item, claim }) => (
          <label key={claim.id} className="check"><input type="checkbox" checked={!skip.includes(claim.id)} onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== claim.id) : [...skip, claim.id])} />{giftName(item, claim)}, for {label(s, item.recipients)}</label>
        ))}
        {cards.length === 0 ? <div className="empty"><p>No cards yet. On a gift you&apos;re giving, tick &ldquo;Give a printed card now, ship the gift to them later&rdquo;.</p></div>
          : <div><button className="btn primary" disabled={!chosen.length} onClick={() => window.print()}>Print {chosen.length} {chosen.length === 1 ? "card" : "cards"}</button></div>}
      </div>
      <div className="cards">
        {chosen.map(({ item, claim }) => {
          const to = item.recipients.map((r) => byId(s, r)!);
          const away = to.find(isAway);
          return (
            <article key={claim.id} className="print-card">
              <div className="papers">{to.map((m) => <div key={m.id} className={`wrap wrap-${m.wrap}`} />)}</div>
              <div className="inside">
                <p>For {label(s, item.recipients)}</p>
                <p className="what">{giftName(item, claim)}</p>
                {claim.delivery === "printout" && <p>{away ? `On its way to you once you're home, after ${shortDate(away.homeFrom!)}.` : "On its way to your door."}</p>}
                <p className="from">With love from {label(s, giversIn(claim))}</p>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
