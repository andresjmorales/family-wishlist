"use client";

import { useEffect, useRef, useState } from "react";
import { byId, canRun, canTakeOff, cost, current, eventFor, freeOptions, giftName, giversIn, inEvent, isFirm, isTaken, label, liveOptions, money, openEvents, parsePrice, us, usualWay, waysToGive, type From } from "@/lib/people";
import type { Claim, Item, Status } from "@/lib/types";
import { shopName } from "@/lib/shop";
import { Confirm, DeliveryChip, ForEvent, GiveAs, HowGiven, Linked, Menu, PickPeople, Picture, Swatches, Swatch, useEventsFor } from "./bits";
import { useFamily } from "./family";
import { ItemForm } from "./item-form";

export const STATUS: Record<Status, string> = { thinking: "Maybe", committed: "Claimed", purchased: "Purchased", given: "Given" };

export function StatusChip({ claim }: { claim: Claim }) {
  return <span className={`chip ${claim.status}`}>{STATUS[claim.status]}</span>;
}

export function ItemTitle({ item, claim }: { item: Item; claim?: Claim }) {
  const picked = item.options.filter((o) => claim?.optionIds.includes(o.id));
  const url = (picked.length === 1 && picked[0].url) || item.url;
  const name = giftName(item, claim);
  return url ? <a href={url} target="_blank" rel="noreferrer noopener">{name}</a> : <>{name}</>;
}

/** "Either of these is fine." With onPick, whoever's giving can say which. */
function Options({ item, picked, onPick, again }: { item: Item; picked: string[]; onPick?: (ids: string[]) => void; again: boolean }) {
  const { s } = useFamily();
  const list = liveOptions(item);
  if (!list.length) return null;
  const free = freeOptions(item);
  const many = item.pick === "any";
  return (
    <fieldset className="options">
      <legend>{list.length === 1 ? "Option" : many ? "Any of these, one or more" : list.length === 2 ? "Either of these, not both" : "Any one of these"}</legend>
      {list.map((o) => {
        const by = (item.claims ?? []).filter((c) => isFirm(c) && c.optionIds.includes(o.id)).flatMap(giversIn);
        const open = again || free.includes(o);
        const about = (
          <>
            {o.image && <Picture src={o.image} sm />}
            <span className="grow">
              {o.url ? <a href={o.url} target="_blank" rel="noreferrer noopener">{o.title}</a> : o.title}
              <span className="row small muted">
                {o.price !== null && <span>{money(o.price)}</span>}
                {o.url && <span className="shop">{shopName(o.url)}</span>}
                {by.length > 0 && <span className="chip">{label(s, by, { you: true })} {by.length === 1 && by[0] !== s.me ? "has" : "have"} this</span>}
              </span>
            </span>
          </>
        );
        return onPick ? (
          <label key={o.id} className="option">
            <input type={many ? "checkbox" : "radio"} name={`option-${item.id}`} aria-label={o.title} disabled={!open} checked={open && picked.includes(o.id)}
              onChange={(e) => onPick(!many ? [o.id] : e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))} />
            {about}
          </label>
        ) : <div key={o.id} className="option">{about}</div>;
      })}
    </fieldset>
  );
}

export function Gift({ item, viewing }: { item: Item; viewing: string[] }) {
  const { s, act, busy, openRoom, say, event } = useFamily();
  const [forEvent, setForEvent] = useState<string | null>(null);
  const eventId = openEvents(s).some((e) => e.id === forEvent) ? forEvent : eventFor(s, item.recipients, event);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [fromPick, setFrom] = useState<From | null>(null);
  const [namedNow, setNamed] = useState<string[]>([]);
  const forMe = item.claims === null;
  const claims = item.claims ?? [];
  const givers = claims.flatMap(giversIn);
  const ways = waysToGive(s, [...item.recipients, ...givers]);
  // Giving as a group shows it to them, so a private idea starts with whoever already sees it.
  const usual = item.audience === "family" ? usualWay(s, ways) : ways.find((w) => item.audience === "unit" && w.id === item.unitId)?.id ?? "me";
  const [another, setAnother] = useState(false);
  const [pickedNow, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const way = ways.find((w) => w.id === (fromPick ?? usual));
  const forOthers = fromPick === "others";
  const myClaim = claims.find((c) => giversIn(c).includes(s.me));
  const taken = isTaken(item);
  const others = item.recipients.filter((r) => !viewing.includes(r));
  const seers = (item.audience === "unit" && s.units.find((u) => u.id === item.unitId)?.memberIds.filter((m) => !item.recipients.includes(m))) || [];
  const canRemove = us(s).includes(item.addedBy);
  const changedSince = item.ownerEditedAt && myClaim && item.ownerEditedAt > myClaim.createdAt;

  const choosing = !forMe && !item.withdrawn && (forOthers || (!myClaim && (!taken || another)));
  const named = namedNow.filter((m) => current(s).some((x) => x.id === m) && !item.recipients.includes(m) && !givers.includes(m));
  const from = forOthers ? named : way ? way.ids : [s.me];
  const alongside = another || (forOthers && taken);
  // Someone may have taken or removed an option since it was ticked.
  const picked = pickedNow.filter((o) => (alongside ? liveOptions(item) : freeOptions(item)).some((x) => x.id === o));
  const what = alongside ? " another" : item.isCard ? " one" : !liveOptions(item).length ? "" : !picked.length ? " one of these" : picked.length === 1 ? " this one" : " these";
  const simple = !ways.length && !liveOptions(item).length;

  function startOver() { setFrom(null); setNamed([]); setAnother(false); }
  async function claim(status: Status, extra = alongside) {
    const howMuch = parsePrice(amount);
    if (howMuch === undefined) return say("That amount doesn't look like a number.");
    if (await act({ type: "claim", itemId: item.id, status, from, eventId, alongside: extra, optionIds: picked, amount: item.isCard ? howMuch : null })) startOver();
  }
  // Others would be left holding it, so for them it stays up, marked.
  const othersIn = claims.flatMap((c) => c.givers).some((g) => !us(s).includes(g.memberId));
  async function remove() {
    if (await act({ type: "removeItem", itemId: item.id })) say(`Removed ${giftName(item)}.`, () => act({ type: "restoreItem", itemId: item.id }));
  }

  return (
    <li className={`gift${item.kind === "idea" ? " secret" : ""}`}>
      <div className="spread" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        {item.image && <Picture src={item.image} />}
        <div className="grow stack" style={{ gap: "0.3rem" }}>
          <div className="title"><ItemTitle item={item} /></div>
          <div className="row small">
            {item.price !== null && <span>{money(item.price)}</span>}
            {item.url && <span className="muted shop">{shopName(item.url)}</span>}
            {item.favorite && <span className="chip hot">Favorite</span>}
            {others.length > 0 && <span className="chip">Also for {label(s, others, { you: true }).replace(/^You/, "you")}</span>}
            {item.audience !== "family" && <span className="chip">{seers.length > 1 ? `Only ${label(s, seers)} can see this` : item.addedBy !== s.me ? "Private" : "Only you can see this"}</span>}
            {item.withdrawn && <span className="chip hot">Taken off the wishlist</span>}
            {changedSince && <span className="chip hot">Edited since you claimed it</span>}
            {item.kind === "idea" && item.addedBy !== s.me && <span className="muted">{byId(s, item.addedBy)?.name}&apos;s idea</span>}
          </div>
          {item.notes && <p className="notes small"><Linked text={item.notes} /></p>}
        </div>
        <div className="row" style={{ flexWrap: "nowrap", gap: 0 }}>
          {item.canRestore && <button className="btn sm" style={{ whiteSpace: "nowrap" }} disabled={busy} onClick={() => act({ type: "restoreItem", itemId: item.id })}>Put it back</button>}
          {!item.withdrawn && forMe && <><button className="btn quiet sm" onClick={() => setEditing(true)}>Edit</button><button className="btn quiet sm" onClick={() => setRemoving(true)} disabled={busy}>Remove</button></>}
          {!item.withdrawn && !forMe && (
            <Menu name={`More for ${giftName(item)}`}>
              {item.audience === "family" && <button className="navlink" onClick={() => setFrom("others")}>Claim for someone else</button>}
              <button className="navlink" onClick={() => setEditing(true)}>Edit item</button>
              {canRemove && <button className="navlink" onClick={() => setRemoving(true)}>Remove item</button>}
            </Menu>
          )}
        </div>
      </div>

      <Options item={item} picked={picked} onPick={choosing ? setPicked : undefined} again={alongside} />

      {claims.map((c) => <ClaimBox key={c.id} claim={c} item={item} />)}

      {choosing && forOthers && <PickPeople legend="Who's getting it?" value={named} onChange={setNamed} without={[s.me, ...item.recipients, ...givers]} hint="For when they told you, but won't be putting it in here. They'll see it under their name." />}
      {!forMe && (
        <div className="row">
          {choosing && !forOthers && <GiveAs ways={ways} value={way?.id ?? "me"} onChange={setFrom} others={item.audience === "family"} />}
          {choosing && <ForEvent recipients={item.recipients} value={eventId} onChange={setForEvent} />}
          {choosing && item.isCard && <input className="amount" aria-label="How much" placeholder="How much? $" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          {choosing && forOthers && (
            <>
              <button className="btn strong sm" disabled={busy || !named.length} onClick={() => claim("committed")}>Claim{what}{named.length > 0 && ` for ${label(s, named)}`}</button>
              <button className="btn quiet sm" onClick={startOver}>Never mind</button>
            </>
          )}
          {!forOthers && !myClaim && !taken && (
            <>
              <button className="btn strong sm" disabled={busy} onClick={() => claim("committed")}>Claim{what}</button>
              <button className="btn sm" disabled={busy} onClick={() => claim("thinking")}>Mark as maybe</button>
            </>
          )}
          {!forOthers && !myClaim && taken && !item.withdrawn && (another
            ? <button className="btn strong sm" disabled={busy} onClick={() => claim("committed")}>Claim{what}</button>
            : <button className="btn quiet sm" disabled={busy} onClick={() => (simple ? claim("committed", true) : setAnother(true))}>Get another one</button>)}
          <button className="btn quiet sm" onClick={() => openRoom({ kind: "sans", ids: item.recipients }, item)}>Discuss</button>
        </div>
      )}
      {removing && (
        <Confirm title={`Remove ${giftName(item)}?`} yes="Remove it" onYes={remove} onClose={() => setRemoving(false)}>
          {forMe ? <p>It comes off your wishlist. If anyone happens to be getting it already, they&apos;ll be told.</p>
            : othersIn ? <p>It comes off {label(s, item.recipients)}&apos;s wishlist, and whoever&apos;s getting it will be told. It stays here, marked, until they decide what to do with it.</p>
            : <p>It goes away for everyone{myClaim && ", and off your gift plans"}.</p>}
          <p className="small muted">You can put it back for 30 days, from the bottom of this page.</p>
        </Confirm>
      )}
      {editing && <ItemForm item={item} recipients={item.recipients} onClose={() => setEditing(false)} />}
    </li>
  );
}

export function ClaimBox({ claim, item }: { claim: Claim; item: Item }) {
  const { s, act, busy, openRoom, event } = useFamily();
  // Only worth saying when it isn't the obvious one.
  const what = openEvents(s).length > 1 || !claim.eventId ? s.events.find((e) => e.id === claim.eventId) : undefined;
  const [open, setOpen] = useState<"all" | "together" | null>(null);
  const [fromPick, setFrom] = useState<From | null>(null);
  const inIds = giversIn(claim);
  const invited = claim.givers.filter((g) => g.state === "invited").map((g) => g.memberId);
  const amIn = inIds.includes(s.me);
  const invite = claim.givers.find((g) => g.memberId === s.me && g.state === "invited");
  // Joining as a group only makes sense for whoever isn't in it already.
  const ways = waysToGive(s, [...item.recipients, ...inIds]);
  const way = ways.find((w) => w.id === (fromPick ?? usualWay(s, ways)));
  const from = way ? way.ids : [s.me];
  const runs = canRun(s, claim);
  const canAsk = current(s).some((m) => !item.recipients.includes(m.id) && !inIds.includes(m.id));

  return (
    <div className="claim">
      <div className="spread">
        <div className="row grow">
          <Swatches ids={inIds} />
          <span className="who">{label(s, inIds, { you: true })}</span>
          <StatusChip claim={claim} />
          {item.isCard && claim.amount !== null && <b>{money(claim.amount)}</b>}
          {item.options.filter((o) => claim.optionIds.includes(o.id)).map((o) => <span key={o.id} className={`chip${o.withdrawn ? " hot" : " picked"}`}>{o.title}{o.withdrawn && ", since taken off the list"}</span>)}
          {claim.optionIds.length === 0 && liveOptions(item).length > 1 && <span className="small muted">Not sure which one yet</span>}
          <DeliveryChip claim={claim} />
          {what && <span className="chip">{what.name}</span>}
          {claim.inStore && <span className="chip hot">In the store</span>}
          {claim.openToJoin && <span className="chip hot">Room for more people</span>}
        </div>
        {runs && (
          <div className="row">
            <button className="btn sm" aria-expanded={!!open} onClick={() => setOpen(open ? null : "all")}>{open ? "Done" : "Edit claim"}</button>
            {!open && claim.status !== "given" && canAsk && <button className="btn sm" onClick={() => setOpen("together")}>Go in together</button>}
          </div>
        )}
      </div>
      {claim.note && !open && <p className="small notes">{claim.note}</p>}
      {invited.length > 0 && !invite && <p className="small muted">Waiting on {label(s, invited)} to say if they&apos;re in.</p>}

      {invite && <InviteAnswer claim={claim} />}

      {!amIn && !invite && (
        <div className="row">
          {(claim.inStore || claim.openToJoin) && <GiveAs ways={ways} value={way?.id ?? "me"} onChange={setFrom} />}
          {claim.inStore && <button className="btn strong sm" disabled={busy} onClick={() => act({ type: "takeFromStore", claimId: claim.id, from, eventId: eventFor(s, item.recipients, event) })}>Take it</button>}
          {claim.openToJoin && <button className="btn strong sm" disabled={busy} onClick={() => act({ type: "joinClaim", claimId: claim.id, from })}>Join in</button>}
          <button className="btn sm" onClick={() => openRoom({ kind: "dm", ids: [...new Set([s.me, ...inIds])] }, item)}>Message {label(s, inIds)}</button>
        </div>
      )}
      {runs && open && <ClaimControls claim={claim} item={item} together={open === "together"} />}
    </div>
  );
}

export function InviteAnswer({ claim }: { claim: Claim }) {
  const { s, act, busy } = useFamily();
  const from = claim.givers.find((g) => g.memberId === s.me)?.invitedBy;
  return (
    <div className="row">
      <span className="small">{(from && byId(s, from)?.name) ?? "They"} asked if you&apos;d go in on this.</span>
      <button className="btn primary sm" disabled={busy} onClick={() => act({ type: "answerInvite", claimId: claim.id, yes: true })}>Join in</button>
      <button className="btn sm" disabled={busy} onClick={() => act({ type: "answerInvite", claimId: claim.id, yes: false })}>Not this one</button>
    </div>
  );
}

function ClaimControls({ claim, item, together }: { claim: Claim; item: Item; together: boolean }) {
  const { s, act, busy, say } = useFamily();
  const events = useEventsFor(item.recipients);
  const asking = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (!together) return;
    asking.current?.focus({ preventScroll: true });
    asking.current?.scrollIntoView({ block: "center" });
  }, [together]);
  const [note, setNote] = useState(claim.note);
  const [amount, setAmount] = useState(claim.amount?.toString() ?? "");
  const edit = (patch: Partial<Pick<Claim, "status" | "delivery" | "openToJoin" | "inStore" | "note" | "optionIds" | "amount" | "eventId" | "paid">> & { boughtBy?: string }) => act({ type: "editClaim", claimId: claim.id, ...patch });
  const inIds = giversIn(claim);
  const could = current(s).filter((m) => !item.recipients.includes(m.id) && !inIds.includes(m.id));
  const bought = claim.status === "purchased" || claim.status === "given";
  const amIn = inIds.includes(s.me);
  const ours = canTakeOff(s, claim);
  const leave = (memberIds: string[]) => act({ type: "leaveClaim", claimId: claim.id, memberIds });

  // Not the ones somebody else has settled on, unless it's ours already.
  const free = freeOptions(item);
  const choices = liveOptions(item).filter((o) => free.includes(o) || claim.optionIds.includes(o.id));
  const toggle = (o: string) => edit({ optionIds: claim.optionIds.includes(o) ? claim.optionIds.filter((x) => x !== o) : item.pick === "any" ? [...claim.optionIds, o] : [o] });
  const full = cost(item, claim);
  const [paid, setPaid] = useState(full === null ? "" : money(full).slice(1));
  function savePaid() {
    const n = parsePrice(paid);
    if (n === undefined) return say("That price doesn't look like a number.");
    if (n !== full) edit({ paid: n });
  }
  function saveAmount() {
    const n = parsePrice(amount);
    if (n === undefined) return say("That amount doesn't look like a number.");
    if (n !== claim.amount) edit({ amount: n });
  }

  return (
    <div className="controls">
      {choices.length > 0 && (
        <fieldset>
          <legend>{item.pick === "any" ? "Which ones?" : "Which one?"}</legend>
          <div className="row">{choices.map((o) => <button key={o.id} type="button" className="pick bare" aria-pressed={claim.optionIds.includes(o.id)} disabled={busy} onClick={() => toggle(o.id)}>{o.title}</button>)}</div>
        </fieldset>
      )}
      {item.isCard && <label className="field">How much is it for?<input value={amount} inputMode="decimal" placeholder="$" onChange={(e) => setAmount(e.target.value)} onBlur={saveAmount} /></label>}
      <fieldset>
        <legend>Where is it at?</legend>
        <div className="seg">
          {(Object.keys(STATUS) as Status[]).map((k) => (
            <button key={k} aria-pressed={claim.status === k} disabled={busy} onClick={() => edit({ status: k })}>{STATUS[k]}</button>
          ))}
        </div>
      </fieldset>
      {(events.length > 1 || (events.length === 1 && claim.eventId !== events[0].id)) && (
        <label className="field">What&apos;s it for?
          <select value={claim.eventId ?? ""} disabled={busy} onChange={(e) => edit({ eventId: e.target.value || null })}>
            {claim.eventId && !events.some((e) => e.id === claim.eventId) && <option value={claim.eventId}>{s.events.find((e) => e.id === claim.eventId)?.name}</option>}
            {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            <option value="">Nothing in particular</option>
          </select>
        </label>
      )}
      {bought && <label className="field">What did it come to?<input value={paid} inputMode="decimal" placeholder="$" onChange={(e) => setPaid(e.target.value)} onBlur={savePaid} /></label>}
      {bought && new Set([...inIds, s.me, ...(claim.boughtBy ? [claim.boughtBy] : [])]).size > 1 && (
        <label className="field">Who paid?
          <select value={claim.boughtBy ?? ""} disabled={busy} onChange={(e) => edit({ boughtBy: e.target.value })}>
            {[...new Set([...inIds, s.me, ...(claim.boughtBy ? [claim.boughtBy] : [])])].map((m) => <option key={m} value={m}>{byId(s, m)?.name}</option>)}
          </select>
        </label>
      )}
      <HowGiven value={claim.delivery} name={`how-${claim.id}`} disabled={busy} onChange={(delivery) => edit({ delivery })} to={item.recipients} />
      <fieldset ref={asking} tabIndex={-1}>
        <legend>Go in together</legend>
        <div className="row">
          {could.map((m) => {
            const asked = claim.givers.some((g) => g.memberId === m.id);
            return (
              <button key={m.id} type="button" className="pick" aria-pressed={asked} disabled={busy} onClick={() => act({ type: asked ? "uninvite" : "invite", claimId: claim.id, memberId: m.id })}>
                <Swatch wrap={m.wrap} />{asked ? `Asked ${m.name}` : m.id === s.me ? "Add me" : us(s).includes(m.id) ? `Add ${m.name}` : `Ask ${m.name}`}
              </button>
            );
          })}
          {could.length === 0 && <span className="small muted">Everyone&apos;s already in.</span>}
        </div>
        <label className="check"><input type="checkbox" checked={claim.openToJoin} disabled={busy} onChange={(e) => edit({ openToJoin: e.target.checked })} />Let anyone join</label>
      </fieldset>
      <label className="field">Note for the others
        <input value={note} maxLength={500} placeholder="Got the blue one, arrives Friday" onChange={(e) => setNote(e.target.value)} onBlur={() => note !== claim.note && edit({ note })} />
      </label>
      <div className="row">
        {claim.status !== "given" && (claim.inStore
          ? <button className="btn sm" disabled={busy} onClick={() => edit({ inStore: false })}>Take it out of the store</button>
          : <button className="btn sm" disabled={busy} onClick={() => edit({ inStore: true })}>Put it in the store</button>)}
        {!amIn ? <button className="btn sm danger" disabled={busy} onClick={() => leave(ours)}>{ours.length > 1 ? "Take them off" : `Take ${byId(s, ours[0])?.name} off`}</button> : (
          <>
            {ours.length > 1 && <button className="btn sm danger" disabled={busy} onClick={() => leave(ours)}>We&apos;re not getting this</button>}
            <button className="btn sm danger" disabled={busy} onClick={() => leave([s.me])}>{ours.length > 1 ? "Take just me off" : "I'm not getting this"}</button>
          </>
        )}
      </div>
      {!claim.inStore && claim.status !== "given" && <p className="small muted">The store is for things you&apos;ve bought and would let someone else give instead.</p>}
    </div>
  );
}

/** Who has something for these people, and who doesn't yet. */
export function Coverage({ ids, items }: { ids: string[]; items: Item[] }) {
  const { s, event } = useFamily();
  const counts = new Map<string, { givers: string[]; n: number }>();
  for (const c of items.flatMap((i) => (i.claims ?? []).filter((c) => isFirm(c) && inEvent(event, i, c)))) {
    const g = giversIn(c).sort();
    const row = counts.get(g.join()) ?? { givers: g, n: 0 };
    row.n++;
    counts.set(g.join(), row);
  }
  const covered = new Set([...counts.values()].flatMap((c) => c.givers));
  const without = current(s).filter((m) => !ids.includes(m.id) && !covered.has(m.id)).map((m) => m.id);
  if (counts.size === 0) return <p>Nobody has anything for {label(s, ids)} yet{openEvents(s).length > 1 && event && ` for ${event.name}`}.</p>;
  return (
    <p>
      {[...counts.values()].sort((a, b) => b.n - a.n).map((c, i) => <span key={i}>{i > 0 && ", "}<b>{label(s, c.givers, { you: true })}</b> {c.n}</span>)}.
      {without.length > 0 && <span className="muted"> Nothing yet from {label(s, without, { you: true }).replace(/^You/, "you")}.</span>}
    </p>
  );
}

