"use client";

import { useState } from "react";
import { byId, current, giversIn, isAway, isFirm, isTaken, label, money, shortDate, us } from "@/lib/people";
import type { Claim, Item, Status } from "@/lib/types";
import { shopName } from "@/lib/shop";
import { GiveAs, Linked, Picture, Swatches, Swatch } from "./bits";
import { useFamily } from "./family";
import { ItemForm } from "./item-form";

export const STATUS: Record<Status, string> = { thinking: "Thinking about it", committed: "Committed", purchased: "Purchased", given: "Given" };

export function StatusChip({ claim }: { claim: Claim }) {
  return <span className={`chip ${claim.status}`}>{STATUS[claim.status]}</span>;
}

export function ItemTitle({ item }: { item: Item }) {
  return item.url ? <a href={item.url} target="_blank" rel="noreferrer noopener">{item.title}</a> : <>{item.title}</>;
}

export function Gift({ item, viewing }: { item: Item; viewing: string[] }) {
  const { s, act, busy, openRoom } = useFamily();
  const [editing, setEditing] = useState(false);
  const [soloPick, setSolo] = useState(item.audience === "me");
  const forMe = item.claims === null;
  const claims = item.claims ?? [];
  const team = us(s).filter((m) => !item.recipients.includes(m));
  const [another, setAnother] = useState(false);
  const solo = soloPick || team.length < 2;
  const myClaim = claims.find((c) => giversIn(c).includes(s.me));
  const taken = isTaken(item);
  const others = item.recipients.filter((r) => !viewing.includes(r));
  const canRemove = forMe || us(s).includes(item.addedBy);
  const changedSince = item.ownerEditedAt && myClaim && item.ownerEditedAt > myClaim.createdAt;

  const claim = (status: Status, alongside = false) => act({ type: "claim", itemId: item.id, status, withUnit: !solo, alongside });
  function remove() {
    if (window.confirm(`Remove "${item.title}"?`)) act({ type: "removeItem", itemId: item.id });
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
            {item.audience !== "family" && <span className="chip">{item.audience === "me" && item.addedBy !== s.me ? "Private" : item.audience === "unit" && team.length > 1 ? `Only ${label(s, team)} can see this` : "Only you can see this"}</span>}
            {item.withdrawn && <span className="chip hot">Taken off the wishlist</span>}
            {changedSince && <span className="chip hot">Edited since you claimed it</span>}
            {item.kind === "idea" && item.addedBy !== s.me && <span className="muted">{byId(s, item.addedBy)?.name}&apos;s idea</span>}
          </div>
          {item.notes && <p className="notes small"><Linked text={item.notes} /></p>}
        </div>
        <div className="row" style={{ flexWrap: "nowrap", gap: 0 }}>
          <button className="btn quiet sm" onClick={() => setEditing(true)}>Edit</button>
          {canRemove && <button className="btn quiet sm" onClick={remove} disabled={busy}>Remove</button>}
        </div>
      </div>

      {claims.map((c) => <ClaimBox key={c.id} claim={c} item={item} />)}

      {!forMe && (
        <div className="row">
          {!myClaim && (!taken || another) && <GiveAs team={team} solo={solo} onChange={setSolo} />}
          {!myClaim && !taken && (
            <>
              <button className="btn primary sm" disabled={busy} onClick={() => claim("committed")}>{solo ? "I'll get this" : "We'll get this"}</button>
              <button className="btn sm" disabled={busy} onClick={() => claim("thinking")}>Thinking about it</button>
            </>
          )}
          {!myClaim && taken && !item.withdrawn && (another
            ? <button className="btn primary sm" disabled={busy} onClick={() => claim("committed", true)}>{solo ? "I'll get another" : "We'll get another"}</button>
            : <button className="btn quiet sm" disabled={busy} onClick={() => (team.length > 1 ? setAnother(true) : claim("committed", true))}>Get another one</button>)}
          <button className="btn quiet sm" onClick={() => openRoom({ kind: "sans", ids: item.recipients }, item)}>Discuss</button>
        </div>
      )}
      {editing && <ItemForm item={item} recipients={item.recipients} onClose={() => setEditing(false)} />}
    </li>
  );
}

export function ClaimBox({ claim, item }: { claim: Claim; item: Item }) {
  const { s, act, busy, openRoom } = useFamily();
  const [open, setOpen] = useState(false);
  const [soloPick, setSolo] = useState(false);
  const inIds = giversIn(claim);
  const invited = claim.givers.filter((g) => g.state === "invited").map((g) => g.memberId);
  const amIn = inIds.includes(s.me);
  const invite = claim.givers.find((g) => g.memberId === s.me && g.state === "invited");
  // Joining as us only makes sense for whoever isn't in it already.
  const team = us(s).filter((m) => !item.recipients.includes(m) && !inIds.includes(m));
  const solo = soloPick || team.length < 2;

  return (
    <div className="claim">
      <div className="spread">
        <div className="row grow">
          <Swatches ids={inIds} />
          <span className="who">{label(s, inIds, { you: true })}</span>
          <StatusChip claim={claim} />
          {claim.delivery === "printout" && <span className="chip">Card now, ship later</span>}
          {claim.inStore && <span className="chip hot">In the store</span>}
          {claim.openToJoin && <span className="chip hot">Room for more people</span>}
        </div>
        {amIn && <button className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Done" : "Change"}</button>}
      </div>
      {claim.note && !open && <p className="small notes">{claim.note}</p>}
      {invited.length > 0 && !invite && <p className="small muted">Waiting on {label(s, invited)} to say if they&apos;re in.</p>}

      {invite && <InviteAnswer claim={claim} />}

      {!amIn && !invite && (
        <div className="row">
          {(claim.inStore || claim.openToJoin) && <GiveAs team={team} solo={solo} onChange={setSolo} />}
          {claim.inStore && <button className="btn primary sm" disabled={busy} onClick={() => act({ type: "takeFromStore", claimId: claim.id, withUnit: !solo })}>{solo ? "I'll take it" : "We'll take it"}</button>}
          {claim.openToJoin && <button className="btn primary sm" disabled={busy} onClick={() => act({ type: "joinClaim", claimId: claim.id, withUnit: !solo })}>{solo ? "Count me in" : "Count us in"}</button>}
          <button className="btn sm" onClick={() => openRoom({ kind: "dm", ids: [...new Set([s.me, ...inIds])] }, item)}>Message {label(s, inIds)}</button>
        </div>
      )}
      {amIn && open && <ClaimControls claim={claim} item={item} />}
    </div>
  );
}

export function InviteAnswer({ claim }: { claim: Claim }) {
  const { s, act, busy } = useFamily();
  const from = claim.givers.find((g) => g.memberId === s.me)?.invitedBy;
  return (
    <div className="row">
      <span className="small">{(from && byId(s, from)?.name) ?? "They"} asked if you&apos;d go in on this.</span>
      <button className="btn primary sm" disabled={busy} onClick={() => act({ type: "answerInvite", claimId: claim.id, yes: true })}>I&apos;m in</button>
      <button className="btn sm" disabled={busy} onClick={() => act({ type: "answerInvite", claimId: claim.id, yes: false })}>Not this one</button>
    </div>
  );
}

function ClaimControls({ claim, item }: { claim: Claim; item: Item }) {
  const { s, act, busy } = useFamily();
  const [note, setNote] = useState(claim.note);
  const edit = (patch: Partial<Pick<Claim, "status" | "delivery" | "openToJoin" | "inStore" | "note">> & { boughtBy?: string }) => act({ type: "editClaim", claimId: claim.id, ...patch });
  const inIds = giversIn(claim);
  const could = current(s).filter((m) => !item.recipients.includes(m.id) && !inIds.includes(m.id));
  const bought = claim.status === "purchased" || claim.status === "given";
  const teamIn = us(s).filter((m) => inIds.includes(m));
  const away = item.recipients.map((r) => byId(s, r)!).filter((m) => m && isAway(m));

  return (
    <div className="controls">
      <fieldset>
        <legend>Where is it at?</legend>
        <div className="seg">
          {(Object.keys(STATUS) as Status[]).map((k) => (
            <button key={k} aria-pressed={claim.status === k} disabled={busy} onClick={() => edit({ status: k })}>{STATUS[k]}</button>
          ))}
        </div>
      </fieldset>
      {bought && inIds.length + (claim.boughtBy && !inIds.includes(claim.boughtBy) ? 1 : 0) > 1 && (
        <label className="field">Who paid?
          <select value={claim.boughtBy ?? ""} disabled={busy} onChange={(e) => edit({ boughtBy: e.target.value })}>
            {[...new Set([...inIds, ...(claim.boughtBy ? [claim.boughtBy] : [])])].map((m) => <option key={m} value={m}>{byId(s, m)?.name}</option>)}
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={claim.delivery === "printout"} disabled={busy} onChange={(e) => edit({ delivery: e.target.checked ? "printout" : "wrap" })} />
        <span>Give a printed card now, ship the gift to them later
          {away.map((m) => <small key={m.id} style={{ display: "block" }}>{m.name} is home from {shortDate(m.homeFrom!)}</small>)}
        </span>
      </label>
      <fieldset>
        <legend>Go in together</legend>
        <div className="row">
          {could.map((m) => {
            const asked = claim.givers.some((g) => g.memberId === m.id);
            return (
              <button key={m.id} type="button" className="pick" aria-pressed={asked} disabled={busy} onClick={() => act({ type: asked ? "uninvite" : "invite", claimId: claim.id, memberId: m.id })}>
                <Swatch wrap={m.wrap} />{asked ? `Asked ${m.name}` : us(s).includes(m.id) ? `Add ${m.name}` : `Ask ${m.name}`}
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
        {teamIn.length > 1 && <button className="btn sm danger" disabled={busy} onClick={() => act({ type: "leaveClaim", claimId: claim.id, withUnit: true })}>We&apos;re not getting this</button>}
        <button className="btn sm danger" disabled={busy} onClick={() => act({ type: "leaveClaim", claimId: claim.id, withUnit: false })}>{teamIn.length > 1 ? "Take just me off" : "I'm not getting this"}</button>
      </div>
      {!claim.inStore && claim.status !== "given" && <p className="small muted">The store is for things you&apos;ve bought and would let someone else give instead.</p>}
    </div>
  );
}

/** Who has something for these people, and who doesn't yet. */
export function Coverage({ ids, items }: { ids: string[]; items: Item[] }) {
  const { s } = useFamily();
  const counts = new Map<string, { givers: string[]; n: number }>();
  for (const c of items.flatMap((i) => i.claims ?? []).filter(isFirm)) {
    const g = giversIn(c).sort();
    const row = counts.get(g.join()) ?? { givers: g, n: 0 };
    row.n++;
    counts.set(g.join(), row);
  }
  const covered = new Set([...counts.values()].flatMap((c) => c.givers));
  const without = current(s).filter((m) => !ids.includes(m.id) && !covered.has(m.id)).map((m) => m.id);
  if (counts.size === 0) return <p>Nobody has anything for {label(s, ids)} yet.</p>;
  return (
    <p>
      {[...counts.values()].sort((a, b) => b.n - a.n).map((c, i) => <span key={i}>{i > 0 && ", "}<b>{label(s, c.givers, { you: true })}</b> {c.n}</span>)}.
      {without.length > 0 && <span className="muted"> Nothing yet from {label(s, without, { you: true }).replace(/^You/, "you")}.</span>}
    </p>
  );
}

