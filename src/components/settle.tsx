"use client";

import Link from "next/link";
import { useState } from "react";
import { Confirm, Swatches } from "@/components/bits";
import { useFamily } from "@/components/family";
import { ItemTitle } from "@/components/gift";
import { byId, cost, giversIn, inOnIt, label, money, us, type Balance, type Debt } from "@/lib/people";

/** Where things stand between us and one other person or household. Brief on the home page, away from where prices are fixed. */
export function Between({ b, brief }: { b: Balance; brief?: boolean }) {
  const H = brief ? "h3" : "h2";
  const { s, act, busy, say } = useFamily();
  const [asking, setAsking] = useState(false);
  const theirs = inOnIt(b.ids, b.lines);
  const them = label(s, theirs);
  const ours = inOnIt(us(s), b.lines);
  const we = label(s, ours, { you: true });
  const priced = b.lines.filter((l) => l.share !== null);
  const missing = b.lines.length - priced.length;
  const says = b.net > 0 ? `${them} ${theirs.length > 1 ? "owe" : "owes"} ${we.replace(/^You/, "you")} ${money(b.net)}` : b.net < 0 ? `${we} owe ${them} ${money(-b.net)}` : priced.length ? `You're even with ${them}` : `Nothing to add up with ${them} yet`;
  return (
    <section className="card stack">
      <div className="spread">
        <H className="row"><Swatches ids={theirs} />{says}</H>
        {priced.length > 0 && <button className="btn strong" disabled={busy} onClick={() => setAsking(true)}>Mark as settled</button>}
      </div>
      {missing > 0 && <p className="small">{missing === 1 ? "One gift has" : `${missing} gifts have`} no price yet, so {missing === 1 ? "it isn't" : "they aren't"} counted. You can add it {brief ? <Link href="/settle">here</Link> : "below"}.</p>}
      <details className="removed">
        <summary>How that adds up</summary>
        {b.lines.map((l) => <Line key={l.claim.id} l={l} />)}
      </details>
      {asking && (
        <Confirm title={`Settled with ${them}?`} yes="It's settled" onClose={() => setAsking(false)}
          onYes={async () => { if (await act({ type: "settleUp", claimIds: priced.map((l) => l.claim.id), withId: b.ids[0], on: true })) say(`Settled with ${them}`); }}>
          <p>{b.net === 0 ? "This clears what's listed between you." : `${says}. Do this once the money's been paid.`} It&apos;s cleared for them too.</p>
        </Confirm>
      )}
    </section>
  );
}

export function Line({ l }: { l: Debt }) {
  const { s } = useFamily();
  const n = giversIn(l.claim).length;
  const full = cost(l.item, l.claim);
  return (
    <div className="plan-row">
      <div>
        <b><ItemTitle item={l.item} claim={l.claim} /></b>
        <p className="small muted">{l.claim.boughtBy === s.me ? "You" : byId(s, l.claim.boughtBy!)?.name} paid{full !== null && ` ${money(full)}`} for {label(s, l.item.recipients)}{n > 1 && `, split ${n} ways`}</p>
      </div>
      <span className="amount">{l.share === null ? "No price" : `${l.ours ? "+" : "\u2212"}${money(l.share)}`}</span>
    </div>
  );
}
