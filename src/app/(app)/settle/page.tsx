"use client";

import { useState } from "react";
import { Confirm, Swatches } from "@/components/bits";
import { useFamily } from "@/components/family";
import { ItemTitle } from "@/components/gift";
import { balances, byId, canRun, cost, giversIn, label, listNames, money, parsePrice, paidTogether, unpaid, us, type Balance, type Debt, type Row } from "@/lib/people";

export default function SettleUp() {
  const { s } = useFamily();
  const all = balances(s);
  const open = all.filter((b) => b.lines.length > 0);
  const done = all.filter((b) => b.settled.length > 0);
  const together = paidTogether(s);
  const nobody = unpaid(s);
  return (
    <div className="stack-lg">
      <div className="stack">
        <h1>Settle up</h1>
        <p className="muted">For gifts you went in on together. Each one is split evenly between the people giving it.</p>
      </div>
      {!open.length && !together.length && !nobody.length && (
        <div className="empty"><p>Nothing to settle. Gifts from more than one of you show up here.</p></div>
      )}

      {open.map((b) => <Between key={b.ids.join()} b={b} />)}

      {nobody.length > 0 && (
        <section className="stack">
          <div><h2>Who paid for these?</h2><p className="muted small">They&apos;re claimed, but nobody&apos;s down as having bought them, so they aren&apos;t counted yet.</p></div>
          <div className="card">{nobody.map((r) => <Paid key={r.claim.id} {...r} />)}</div>
        </section>
      )}

      {together.length > 0 && (
        <section className="stack">
          <div><h2>What&apos;s been paid</h2><p className="muted small">Fix a price here if it came to more than the list said. Count tax and shipping if you like.</p></div>
          {together.map((g) => (
            <div key={g.givers.join()} className="card">
              <h3 className="row"><Swatches ids={g.givers} />{label(s, g.givers, { you: true })}</h3>
              <p className="small" style={{ margin: "0.3rem 0 0.5rem" }}>{listNames(g.paid.map((p) => `${p.id === s.me ? "you" : byId(s, p.id)?.name} paid ${money(p.total)}`)).replace(/^you/, "You")}{g.paid.length > 1 && `, ${money(g.total)} in all`}.</p>
              {g.rows.map((r) => <Paid key={r.claim.id + cost(r.item, r.claim)} {...r} />)}
            </div>
          ))}
        </section>
      )}

      {done.map((b) => <Done key={b.ids.join()} b={b} />)}
    </div>
  );
}

/** Where things stand between us and one other person or household. */
function Between({ b }: { b: Balance }) {
  const { s, act, busy, say } = useFamily();
  const [asking, setAsking] = useState(false);
  const them = label(s, b.ids);
  const we = us(s).length > 1 ? label(s, us(s), { you: true }) : "You";
  const priced = b.lines.filter((l) => l.share !== null);
  const missing = b.lines.length - priced.length;
  const says = b.net > 0 ? `${them} ${b.ids.length > 1 ? "owe" : "owes"} ${us(s).length > 1 ? we.replace(/^You/, "you") : "you"} ${money(b.net)}` : b.net < 0 ? `${we} owe ${them} ${money(-b.net)}` : priced.length ? `You're even with ${them}` : `Nothing to add up with ${them} yet`;
  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="row"><Swatches ids={b.ids} />{says}</h2>
        {priced.length > 0 && <button className="btn strong" disabled={busy} onClick={() => setAsking(true)}>Mark as settled</button>}
      </div>
      {missing > 0 && <p className="small">{missing === 1 ? "One gift has" : `${missing} gifts have`} no price yet, so {missing === 1 ? "it isn't" : "they aren't"} counted. You can add it below.</p>}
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

function Line({ l }: { l: Debt }) {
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

/** One gift, with who paid and how much. Whoever's giving it can put either right. */
function Paid({ item, claim }: Row) {
  const { s, act, busy, say } = useFamily();
  const full = cost(item, claim);
  const [price, setPrice] = useState(full === null ? "" : money(full).slice(1));
  const givers = giversIn(claim);
  const runs = canRun(s, claim);
  const name = item.recipients.length ? label(s, item.recipients) : "";
  async function save() {
    const n = parsePrice(price);
    if (n === undefined) return say("That price doesn't look like a number.");
    if (n !== full) await act({ type: "editClaim", claimId: claim.id, paid: n });
  }
  return (
    <div className="plan-row">
      <div><b><ItemTitle item={item} claim={claim} /></b><p className="small muted">For {name}</p></div>
      {runs ? (
        <div className="row">
          <select aria-label="Who paid?" value={claim.boughtBy ?? ""} disabled={busy} onChange={(e) => act({ type: "editClaim", claimId: claim.id, boughtBy: e.target.value })}>
            {!claim.boughtBy && <option value="" disabled>Who paid?</option>}
            {[...new Set([...givers, s.me, ...(claim.boughtBy ? [claim.boughtBy] : [])])].filter((m) => !item.recipients.includes(m)).map((m) => <option key={m} value={m}>{m === s.me ? "You" : byId(s, m)?.name}{claim.boughtBy && " paid"}</option>)}
          </select>
          {claim.boughtBy && <input className="price" aria-label="What it came to" value={price} inputMode="decimal" placeholder="$" onChange={(e) => setPrice(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
        </div>
      ) : <span className="small">{claim.boughtBy ? `${byId(s, claim.boughtBy)?.name} paid${full !== null ? ` ${money(full)}` : ""}` : ""}</span>}
    </div>
  );
}

function Done({ b }: { b: Balance }) {
  const { s, act, busy } = useFamily();
  return (
    <details className="removed">
      <summary>Settled with {label(s, b.ids)} ({b.settled.length})</summary>
      <div className="card">
        {b.settled.map((l) => (
          <div key={l.claim.id} className="spread">
            <div className="grow"><Line l={l} /></div>
            <button className="btn quiet sm" disabled={busy} onClick={() => act({ type: "settleUp", claimIds: [l.claim.id], withId: b.ids[0], on: false })}>Undo</button>
          </div>
        ))}
      </div>
    </details>
  );
}
