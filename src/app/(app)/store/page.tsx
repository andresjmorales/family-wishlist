"use client";

import Link from "next/link";
import type { Item } from "@/lib/types";
import { useState } from "react";
import { GiveAs, Swatches } from "@/components/bits";
import { useFamily } from "@/components/family";
import { ItemTitle } from "@/components/gift";
import { byId, cost, eventFor, forPath, giftName, giversIn, householdOf, label, money, us, usualWay, waysToGive, type From } from "@/lib/people";

export default function Store() {
  const { s, act, busy } = useFamily();
  const team = us(s);
  const flat = (items: Item[]) => items.flatMap((item) => (item.claims ?? []).map((claim) => ({ item, claim, by: giversIn(claim) })));
  const rows = flat(s.items);
  const stalls = new Map<string, typeof rows>();
  for (const r of rows.filter((r) => r.claim.inStore)) {
    const key = [...r.by].sort().join();
    stalls.set(key, [...(stalls.get(key) ?? []), r]);
  }
  const canStock = rows.filter((r) => !r.claim.inStore && r.claim.status === "purchased" && r.by.includes(s.me));

  // Money is owed when whoever paid isn't giving the gift, or isn't giving it alone.
  const purse = (id: string) => householdOf(s, id)?.id ?? id;
  const debts = [...rows, ...flat(s.history)]
    .filter((r) => r.claim.boughtBy && !r.claim.inStore && !r.claim.settled)
    .map((r) => ({ ...r, owes: r.by.filter((g) => purse(g) !== purse(r.claim.boughtBy!)) }))
    .filter((r) => r.owes.length > 0 && (team.includes(r.claim.boughtBy!) || r.owes.some((g) => team.includes(g))));

  return (
    <div className="stack-lg">
      <div className="stack">
        <h1>The store</h1>
        <p className="muted">Bought more than you need to give? Put it in the store and someone else can take it over as their gift.</p>
      </div>
      {stalls.size === 0 && <div className="empty"><p>The shelves are empty. {canStock.length ? "You can put something out below." : "Once you've marked a gift as purchased, you can put it out here."}</p></div>}
      {[...stalls.values()].map((stall) => {
        const mineHere = stall[0].by.includes(s.me);
        return (
          <section key={stall[0].claim.id} className="stack">
            <h2 className="row"><Swatches ids={stall[0].by} />{mineHere ? "Your store" : `${label(s, stall[0].by)}'s store`}</h2>
            <ul className="gifts">
              {stall.map(({ item, claim }) => {
                return (
                  <li key={claim.id} className="gift">
                    <div className="spread">
                      <div className="grow">
                        <div className="title"><ItemTitle item={item} claim={claim} /></div>
                        <p className="small muted">For <Link href={forPath(item.recipients)}>{label(s, item.recipients)}</Link>{cost(item, claim) !== null && `, ${money(cost(item, claim)!)}`}</p>
                        {claim.note && <p className="small notes">{claim.note}</p>}
                      </div>
                      {mineHere ? <button className="btn sm" disabled={busy} onClick={() => act({ type: "editClaim", claimId: claim.id, inStore: false })}>Take it back</button> : (
                        <Take claimId={claim.id} recipients={item.recipients} />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {canStock.length > 0 && (
        <section className="stack">
          <h2>Things you&apos;ve bought</h2>
          <div className="card">
            {canStock.map(({ item, claim }) => (
              <div key={claim.id} className="plan-row">
                <div><b>{giftName(item, claim)}</b><p className="small muted">For {label(s, item.recipients)}</p></div>
                <button className="btn sm" disabled={busy} onClick={() => act({ type: "editClaim", claimId: claim.id, inStore: true })}>Put it in the store</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {debts.length > 0 && (
        <section className="stack">
          <h2>Settle up</h2>
          <div className="card">
            {debts.map(({ item, claim, owes }) => (
              <div key={claim.id} className="plan-row">
                <div>
                  <b>{giftName(item, claim)}</b>
                  <p className="small muted">{byId(s, claim.boughtBy!)?.id === s.me ? "You" : byId(s, claim.boughtBy!)?.name} paid{cost(item, claim) !== null && ` ${money(cost(item, claim)!)}`}. {label(s, owes, { you: true })} {owes.length === 1 && owes[0] !== s.me ? "owes" : "owe"} {claim.boughtBy === s.me ? "you" : "them"} {giversIn(claim).some((g) => purse(g) === purse(claim.boughtBy!)) ? "a share" : "for it"}.</p>
                </div>
                <button className="btn sm" disabled={busy} onClick={() => act({ type: "editClaim", claimId: claim.id, settled: true })}>Paid back</button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Take({ claimId, recipients }: { claimId: string; recipients: string[] }) {
  const { s, act, busy, event } = useFamily();
  const [pick, setPick] = useState<From | null>(null);
  const ways = waysToGive(s, recipients);
  const way = ways.find((w) => w.id === (pick ?? usualWay(s, ways)));
  return (
    <div className="row">
      <GiveAs ways={ways} value={way?.id ?? "me"} onChange={setPick} />
      <button className="btn strong sm" disabled={busy} onClick={() => act({ type: "takeFromStore", claimId, from: way?.ids ?? [s.me], eventId: eventFor(s, recipients, event) })}>Take it</button>
    </div>
  );
}
