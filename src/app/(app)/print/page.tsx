"use client";

import Link from "next/link";
import { useState } from "react";
import { useFamily } from "@/components/family";
import { byId, giftName, giversIn, inEvent, holdDelivery, isFirm, label, shortDate } from "@/lib/people";

export default function Print() {
  const { s, event } = useFamily();
  const [every, setEvery] = useState(false);
  const [skip, setSkip] = useState<string[]>([]);
  const cards = s.items.flatMap((item) => (item.claims ?? []).map((claim) => ({ item, claim })))
    .filter(({ item, claim }) => inEvent(event, item, claim) && giversIn(claim).includes(s.me) && isFirm(claim) && claim.status !== "given" && !claim.inStore && (every || claim.delivery === "printout"));
  const chosen = cards.filter((c) => !skip.includes(c.claim.id));

  return (
    <div className="stack-lg">
      <div className="stack no-print">
        <Link href="/plans" className="small">Back to gift plans</Link>
        <h1>Cards to hand over</h1>
        <p className="muted">One card per gift that&apos;s being shipped later. Print, cut, and hand them over on the day. Four fit on a page.</p>
        <label className="check"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} />Include my other gifts too</label>
        {cards.map(({ item, claim }) => (
          <label key={claim.id} className="check"><input type="checkbox" checked={!skip.includes(claim.id)} onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== claim.id) : [...skip, claim.id])} />{giftName(item, claim)}, for {label(s, item.recipients)}</label>
        ))}
        {cards.length === 0 ? <div className="empty"><p>No cards yet. On a gift you&apos;re giving, choose &ldquo;Card now, ship later&rdquo;.</p></div>
          : <div><button className="btn primary" disabled={!chosen.length} onClick={() => window.print()}>Print {chosen.length} {chosen.length === 1 ? "card" : "cards"}</button></div>}
      </div>
      <div className="cards">
        {chosen.map(({ item, claim }) => {
          const to = item.recipients.map((r) => byId(s, r)!);
          const later = to.find(holdDelivery);
          return (
            <article key={claim.id} className="print-card">
              <div className="papers">{to.map((m) => <div key={m.id} className={`wrap wrap-${m.wrap}`} />)}</div>
              <div className="inside">
                <p>For {label(s, item.recipients)}</p>
                <p className="what">{giftName(item, claim)}</p>
                {claim.delivery === "printout" && <p>{later ? `On its way to you, arriving on or after ${shortDate(later.homeFrom!)}.` : "On its way to your door."}</p>}
                <p className="from">With love from {label(s, giversIn(claim))}</p>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
