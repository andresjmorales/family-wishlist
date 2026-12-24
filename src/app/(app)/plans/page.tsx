"use client";

import Link from "next/link";
import { useState } from "react";
import { DeliveryChip, Swatches } from "@/components/bits";
import { useFamily } from "@/components/family";
import { ItemTitle, STATUS, StatusChip } from "@/components/gift";
import { balances, byId, canRun, cost, current, forPath, giftName, giversIn, inEvent, holdDelivery, isFirm, householdOf, label, money, myGroups, shortDate, type Row } from "@/lib/people";
import type { Item, Status } from "@/lib/types";

export default function Plans() {
  const { s, act, busy, event } = useFamily();
  const groups = myGroups(s).filter((u) => u.memberIds.length > 1);
  const [picked, setPicked] = useState<string | null>(null);
  // Someone may have split the group up since.
  const group = groups.find((u) => u.id === (picked ?? householdOf(s, s.me)?.id));
  const whose = group ? "group" : picked === "all" ? "all" : "me";
  const team = group?.memberIds ?? [s.me];
  // A household's plans are anyone's in it. Siblings have plans of their own, so only count what's from all of them.
  const isOurs = (item: Item, by: string[]) => (!group || group.household ? by.some((g) => team.includes(g)) : team.every((m) => by.includes(m) || item.recipients.includes(m)));
  const rows: Row[] = s.items.flatMap((item) => (item.claims ?? []).map((claim) => ({ item, claim })))
    .filter(({ item, claim }) => inEvent(event, item, claim))
    .filter(({ item, claim }) => whose === "all" || isOurs(item, giversIn(claim)));

  const lists = new Map<string, { ids: string[]; rows: Row[] }>();
  for (const m of current(s)) if (m.id !== s.me && (!event || event.everyone || event.memberIds.includes(m.id))) lists.set(m.id, { ids: [m.id], rows: [] });
  for (const r of rows) {
    const ids = [...r.item.recipients].sort();
    const key = ids.join();
    if (!lists.has(key)) lists.set(key, { ids, rows: [] });
    lists.get(key)!.rows.push(r);
  }
  const all = [...lists.values()];
  const withGifts = all.filter((g) => g.rows.length > 0);
  // A shared gift for Mom & Dad counts for each of them.
  const covered = new Set(withGifts.flatMap((g) => g.ids));
  const none = all.filter((g) => g.ids.length === 1 && !covered.has(g.ids[0])).map((g) => g.ids[0]).filter((id) => !team.includes(id));
  const total = rows.filter((r) => isFirm(r.claim)).reduce((n, r) => n + (cost(r.item, r.claim) ?? 0), 0);
  const toShip = rows.filter((r) => r.claim.status !== "given" && isFirm(r.claim));
  const ahead = toShip.filter((r) => r.claim.delivery === "ship");
  // The event may be over by the time these go out.
  const owed: Row[] = s.history.flatMap((item) => (item.claims ?? []).map((claim) => ({ item, claim }))).filter((r) => r.claim.delivery !== "wrap" && r.claim.status !== "given" && giversIn(r.claim).includes(s.me));
  const owing = balances(s).some((b) => b.lines.length > 0);
  const after = toShip.filter((r) => r.claim.delivery === "printout");

  return (
    <div className="stack-lg">
      <div className="spread">
        <h1>Gift plans</h1>
        {groups.length > 1 ? (
          <select className="auto" aria-label="Whose plans" value={group?.id ?? whose} onChange={(e) => setPicked(e.target.value)}>
            {groups.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            <option value="me">Just me</option>
            <option value="all">Everyone</option>
          </select>
        ) : (
          <div className="seg" role="group" aria-label="Whose plans">
            {groups.map((u) => <button key={u.id} aria-pressed={group?.id === u.id} onClick={() => setPicked(u.id)}>{u.name}</button>)}
            <button aria-pressed={whose === "me"} onClick={() => setPicked("me")}>Just me</button>
            <button aria-pressed={whose === "all"} onClick={() => setPicked("all")}>Everyone</button>
          </div>
        )}
      </div>

      {rows.length === 0 && <div className="empty"><p>No plans yet. Open someone&apos;s list and claim a gift, or add a surprise of your own.</p><Link className="btn" href="/">Pick someone</Link></div>}
      {none.length > 0 && rows.length > 0 && <p>Nothing yet for <b>{label(s, none)}</b>.</p>}

      {withGifts.map((g) => (
        <section key={g.ids.join()} className="card">
          <div className="spread" style={{ marginBottom: "0.4rem" }}>
            <h2><Link href={forPath(g.ids)} className="row" style={{ textDecoration: "none" }}><Swatches ids={g.ids} />{label(s, g.ids, { you: true })}</Link></h2>
          </div>
          {g.rows.map(({ item, claim }) => {
            const inIds = giversIn(claim);
            const amIn = inIds.includes(s.me);
            const justUs = inIds.every((x) => team.includes(x)) && whose !== "all";
            return (
              <div key={claim.id} className="plan-row">
                <div>
                  <b><ItemTitle item={item} claim={claim} /></b>
                  <div className="row small muted">
                    {cost(item, claim) !== null && <span>{money(cost(item, claim)!)}</span>}
                    {!justUs && <span>from {label(s, inIds, { you: true }).replace(/^You/, "you")}</span>}
                    <DeliveryChip claim={claim} />
                    {claim.inStore && <span className="chip hot">In the store</span>}
                    {item.withdrawn && <span className="chip hot">Taken off the wishlist</span>}
                    {claim.note && <span>{claim.note}</span>}
                  </div>
                </div>
                {amIn ? (
                  <select aria-label={`Status of ${giftName(item)}`} value={claim.status} disabled={busy} onChange={(e) => act({ type: "editClaim", claimId: claim.id, status: e.target.value as Status })}>
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                ) : <StatusChip claim={claim} />}
              </div>
            );
          })}
        </section>
      ))}
      {total > 0 && <p className="muted">About {money(total)} in listed prices, not counting the maybes.</p>}

      {ahead.length > 0 && (
        <section className="stack">
          <div><h2>Ship ahead</h2><p className="muted small">These need to get there before the day.</p></div>
          <ToShip rows={ahead} />
        </section>
      )}
      {after.length > 0 && (
        <section className="stack">
          <div className="spread">
            <div><h2>Ship later</h2><p className="muted small">You&apos;re giving a card for these on the day.</p></div>
            <Link className="btn" href="/print">Print the cards</Link>
          </div>
          <ToShip rows={after} />
        </section>
      )}
      {owed.length > 0 && (
        <section className="stack">
          <div><h2>Still to send</h2><p className="muted small">From events that are over.</p></div>
          <ToShip rows={owed} done />
        </section>
      )}
      {owing && <div className="nudge spread"><p className="grow">Some of these are split with other people.</p><Link className="btn" href="/settle">Settle up</Link></div>}
      <Past />
    </div>
  );
}

function ToShip({ rows, done }: { rows: Row[]; done?: boolean }) {
  const { s, act, busy } = useFamily();
  return (
    <ul className="gifts">
      {rows.map(({ item, claim }) => (
        <li key={claim.id} className="gift" style={{ gap: "0.4rem" }}>
          <div className="spread"><span className="title"><ItemTitle item={item} claim={claim} /></span>{done ? <button className="btn sm" disabled={busy} onClick={() => act({ type: "editClaim", claimId: claim.id, status: "given" })}>It&apos;s sent</button> : <StatusChip claim={claim} />}</div>
          {item.recipients.map((r) => byId(s, r)!).map((m) => (
            <div key={m.id} className="small">
              <b>{m.name}</b>{" "}
              {holdDelivery(m) ? <span className="chip hot">Deliver on or after {shortDate(m.homeFrom!)}</span> : m.homeFrom ? <span className="chip purchased">Ready for deliveries</span> : <span className="muted">No preferred delivery date</span>}
              <p className="notes">{m.address || <span className="muted">No address yet</span>}</p>
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** What I gave at events that are over. */
function Past() {
  const { s, act, busy } = useFamily();
  const events = s.events.filter((e) => e.closed).map((e) => ({
    e, rows: s.history.filter((i) => i.closedEventId === e.id).flatMap((item): Row[] => (item.claims ?? []).filter((c) => giversIn(c).includes(s.me) || canRun(s, c)).map((claim) => ({ item, claim }))),
  })).filter((x) => x.rows.length > 0);
  if (!events.length) return null;
  return (
    <section className="stack">
      <div><h2>Past events</h2><p className="muted small">What you gave. Only the people giving a gift see it here.</p></div>
      {events.map(({ e, rows }) => (
        <details key={e.id} className="removed">
          <summary>{e.name} ({rows.length})</summary>
          <div className="card">
            {rows.map(({ item, claim }) => (
              <div key={claim.id} className="plan-row">
                <div>
                  <b><ItemTitle item={item} claim={claim} /></b>
                  <p className="small muted">For {label(s, item.recipients)}, from {label(s, giversIn(claim), { you: true }).replace(/^You/, "you")}{cost(item, claim) !== null && `, ${money(cost(item, claim)!)}`}</p>
                </div>
                {canRun(s, claim) && <button className="btn quiet sm" disabled={busy} onClick={() => act({ type: "notGiven", claimId: claim.id })}>Not given after all</button>}
              </div>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
