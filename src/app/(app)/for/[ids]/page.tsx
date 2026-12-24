"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Dialog, Linked } from "@/components/bits";
import { useFamily } from "@/components/family";
import { Coverage, Gift } from "@/components/gift";
import { ItemForm, PasteForm } from "@/components/item-form";
import type { Member } from "@/lib/types";
import { byId, forPath, giftName, holdDelivery, householdOf, isTaken, label, shortDate } from "@/lib/people";

export default function PersonPage() {
  const { s, pinRoom, say } = useFamily();
  const params = useParams<{ ids: string }>();
  const key = decodeURIComponent(params.ids);
  const ids = useMemo(() => key.split("."), [key]);
  const [dialog, setDialog] = useState<"add" | "paste" | null>(null);
  const [show, setShow] = useState<"all" | "free" | "taken">("all");
  const people = ids.map((i) => byId(s, i)).filter((m) => m && !m.archived) as NonNullable<ReturnType<typeof byId>>[];
  const known = people.length === ids.length;
  const mineToo = ids.includes(s.me);

  useEffect(() => {
    if (!known || mineToo) return;
    pinRoom({ kind: "sans", ids: key.split(".") });
    return () => pinRoom(null);
  }, [key, known, mineToo, pinRoom]);

  if (!known) return <div className="empty"><p>That person isn&apos;t in the family any more.</p><Link className="btn" href="/">Back home</Link></div>;

  const name = label(s, ids);
  const all = s.items.filter((i) => ids.every((r) => i.recipients.includes(r)));
  const pass = (i: (typeof all)[number]) => mineToo || show === "all" || (show === "free") === !isTaken(i);
  const wishes = all.filter((i) => i.kind === "wish" && pass(i));
  const ideas = all.filter((i) => i.kind === "idea" && pass(i));
  const onlyMe = mineToo && ids.length === 1;
  const unitmates = (ids.length === 1 && householdOf(s, ids[0])?.memberIds) || [];

  return (
    <div className="stack-lg">
      {people.length === 1 ? (
        <div className={`hero wrap wrap-${people[0].wrap}`}><h1 className="tag">{name}</h1></div>
      ) : (
        <div className="hero two">
          {people.map((m, i) => <div key={m.id} aria-hidden className={`half wrap wrap-${m.wrap}`} style={{ left: `${(100 / people.length) * i}%` }} />)}
          <h1 className="tag">{name}</h1>
        </div>
      )}

      {people.some((m) => m.about || people.length === 1) && (
        <div className="stack">{people.map((m) => <WishlistNotes key={m.id} m={m} alone={people.length === 1} />)}</div>
      )}

      {mineToo ? (
        <p className="muted">{onlyMe ? "This is your own list, so you only see what's on it. Whatever people are planning stays hidden from you." : `Wishes you share with ${label(s, ids.filter((i) => i !== s.me))}. Anything planned for the two of you stays hidden.`}</p>
      ) : (
        <div className="stack">
          <Coverage ids={ids} items={all} />
          {people.some((m) => m.address || holdDelivery(m)) && (
            <div className="facts-strip">
              {people.map((m) => (
                <PersonFacts key={m.id} heading={people.length > 1 ? m.name : ""} address={m.address} later={holdDelivery(m) ? m.homeFrom : null}
                  onCopy={() => navigator.clipboard.writeText(m.address).then(() => say("Address copied"), () => say("Couldn't copy it. Select the address instead."))} />
              ))}
            </div>
          )}
          {unitmates.length > 1 && !unitmates.includes(s.me) && <p><Link href={forPath(unitmates)}>Shared gifts for {label(s, unitmates)}</Link></p>}
        </div>
      )}

      <div className="spread">
        <div className="row">
          <button className="btn primary" onClick={() => setDialog("add")}>{mineToo ? "Add a wish" : `Add something for ${name}`}</button>
          <button className="btn" onClick={() => setDialog("paste")}>Paste a list</button>
        </div>
        {!mineToo && all.length > 0 && (
          <div className="seg" role="group" aria-label="Show">
            {([["all", "All"], ["free", "Still free"], ["taken", "Taken"]] as const).map(([k, t]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}
          </div>
        )}
      </div>

      <section className="stack">
        {!mineToo && <h2>On the wishlist</h2>}
        {wishes.length ? <ul className="gifts">{wishes.map((i) => <Gift key={i.id} item={i} viewing={ids} />)}</ul>
          : <div className="empty"><p>{show !== "all" && !mineToo ? "Nothing here with that filter." : mineToo ? "Nothing here yet. Add a wish, or paste a list you already have." : `${name} ${ids.length > 1 ? "haven't" : "hasn't"} listed anything yet. If they sent you a Google Doc, paste it in for them.`}</p></div>}
      </section>
      {!mineToo && (
        <section className="stack">
          <div><h2>Surprises</h2><p className="muted small">Ideas that didn&apos;t come from the wishlist. {name} can&apos;t see any of these.</p></div>
          {ideas.length ? <ul className="gifts">{ideas.map((i) => <Gift key={i.id} item={i} viewing={ids} />)}</ul>
            : <div className="empty"><p>{show !== "all" ? "Nothing here with that filter." : "No surprises planned yet, or none you can see."}</p></div>}
        </section>
      )}
      <Removed ids={ids} />
      {dialog === "add" && <ItemForm recipients={ids} onClose={() => setDialog(null)} />}
      {dialog === "paste" && <PasteForm recipients={ids} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Gifts this person took off this page, in case they want them back. */
function Removed({ ids }: { ids: string[] }) {
  const { s, act, busy } = useFamily();
  const all = s.removed.filter((i) => ids.every((r) => i.recipients.includes(r)));
  const list = all.filter((i) => !i.closedEventId);
  const past = s.events.map((e) => ({ e, gifts: all.filter((i) => i.closedEventId === e.id) })).filter((x) => x.gifts.length > 0);
  return (
    <>
    {past.map(({ e, gifts }) => (
      <details key={e.id} className="removed">
        <summary>Off your list since {e.name} ({gifts.length})</summary>
        <div className="card">
          {gifts.map((i) => (
            <div key={i.id} className="plan-row">
              <b>{giftName(i)}</b>
              <button className="btn sm" disabled={busy} onClick={() => act({ type: "restoreItem", itemId: i.id })}>Still want it</button>
            </div>
          ))}
        </div>
        <p className="small muted">Someone was down for these. If one never came, or you&apos;d like another, you can put it back for 30 days.</p>
      </details>
    ))}
    {list.length > 0 && (
    <details className="removed">
      <summary>Removed ({list.length})</summary>
      <div className="card">
        {list.map((i) => (
          <div key={i.id} className="plan-row">
            <b>{giftName(i)}</b>
            <button className="btn sm" disabled={busy} onClick={() => act({ type: "restoreItem", itemId: i.id })}>Put it back</button>
          </div>
        ))}
      </div>
      <p className="small muted">Only you can see this list. Gifts leave it after 30 days.</p>
    </details>
    )}
    </>
  );
}

/** What someone wants everyone to know before they shop. */
function WishlistNotes({ m, alone }: { m: Member; alone: boolean }) {
  const { s, act, busy } = useFamily();
  const [text, setText] = useState<string | null>(null);
  const isMe = m.id === s.me;
  if (!m.about && !alone) return null;
  return (
    <>
      {m.about ? (
        <section className="card stack" style={{ gap: "0.4rem" }}>
          <div className="spread"><h2>{isMe ? "Your notes" : `${m.name}'s notes`}</h2><button className="btn quiet sm" onClick={() => setText(m.about)}>Edit notes</button></div>
          <p className="notes"><Linked text={m.about} /></p>
        </section>
      ) : <div><button className="btn sm" onClick={() => setText("")}>{isMe ? "Add notes to the top of your list" : `Add notes for ${m.name}'s list`}</button></div>}
      {text !== null && (
        <Dialog title={isMe ? "Your notes" : `${m.name}'s notes`} onClose={() => setText(null)}>
          <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "editNotes", memberId: m.id, about: text })) setText(null); }}>
            <label className="field">What should people know before they shop?<small>{isMe ? "The whole family can see this." : `The whole family can see this, ${m.name} included, so no spoilers.`}</small>
              <textarea rows={6} autoFocus value={text} maxLength={2000} placeholder="Shirts M, shoes 10. No more mugs. Used is fine." onChange={(e) => setText(e.target.value)} /></label>
            <div><button className="btn primary" disabled={busy}>Save notes</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

function PersonFacts({ heading, address, later, onCopy }: { heading: string; address: string; later: string | null; onCopy: () => void }) {
  return (
    <>
      {(address || later) && (
        <div>
          <dl><dt>{heading ? `${heading}: ship to` : "Ship to"}</dt><dd>{address || "No address yet"}</dd></dl>
          {later && <span className="chip hot">Deliver on or after {shortDate(later)}</span>}
          {address && <button className="btn quiet sm" onClick={onCopy}>Copy address</button>}
        </div>
      )}
    </>
  );
}
