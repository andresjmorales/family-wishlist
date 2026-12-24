"use client";

import { useEffect, useId, useRef, useState } from "react";
import { byId, covers, current, giversIn, holdDelivery, label, openEvents, shortDate, type From, type Row, type Way } from "@/lib/people";
import { splitLinks } from "@/lib/shop";
import type { Claim, Delivery } from "@/lib/types";
import { useFamily } from "./family";

export function Swatch({ wrap, lg }: { wrap: number; lg?: boolean }) {
  return <span aria-hidden className={`swatch wrap wrap-${wrap}${lg ? " lg" : ""}`} />;
}

export function Swatches({ ids }: { ids: string[] }) {
  const { s } = useFamily();
  return (
    <span className="swatches" aria-hidden>
      {ids.slice(0, 5).map((id) => <Swatch key={id} wrap={byId(s, id)?.wrap ?? 0} />)}
    </span>
  );
}

export function Dialog({ title, onClose, closeLabel = "Close", children }: { title: string; onClose: () => void; closeLabel?: string | null; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="inside">
        <div className="head">
          <h2>{title}</h2>
          {closeLabel && <button type="button" className="btn quiet sm" onClick={onClose}>{closeLabel}</button>}
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Our own "are you sure?", since the browser's looks like it came from somewhere else. */
export function Confirm({ title, yes, onYes, onClose, children }: { title: string; yes: string; onYes: () => unknown; onClose: () => void; children: React.ReactNode }) {
  const { busy } = useFamily();
  return (
    <Dialog title={title} onClose={onClose} closeLabel={null}>
      {children}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" autoFocus onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={busy} onClick={async () => { await onYes(); onClose(); }}>{yes}</button>
      </div>
    </Dialog>
  );
}

/** A picture from a shop. Shops take pictures down, so it bows out if it won't load. */
export function Picture({ src, sm }: { src: string; sm?: boolean }) {
  const [broken, setBroken] = useState("");
  if (broken === src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={sm ? "picture sm" : "picture"} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(src)}
    ref={(el) => { if (el?.complete && el.src && !el.naturalWidth) setBroken(src); }} />;
}

export function Linked({ text }: { text: string }) {
  return <>{splitLinks(text).map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noreferrer noopener">{p.text}</a> : p.text))}</>;
}

/** What people rarely need, tucked behind three dots. */
export function Menu({ name, children }: { name: string; children: React.ReactNode }) {
  const id = useId();
  const dots = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const placed = useRef(0);
  function place() {
    const at = dots.current!.getBoundingClientRect();
    placed.current = at.top;
    const low = at.bottom + 170 > innerHeight;
    Object.assign(menu.current!.style, {
      top: low ? "auto" : `${at.bottom + 4}px`, bottom: low ? `${innerHeight - at.top + 4}px` : "auto",
      right: `${document.documentElement.clientWidth - at.right}px`,
    });
  }
  // It's pinned to the window, so it can't follow the dots.
  useEffect(() => {
    const hide = () => {
      if (!menu.current?.matches(":popover-open")) return;
      if (Math.abs(dots.current!.getBoundingClientRect().top - placed.current) > 4) menu.current.hidePopover();
    };
    addEventListener("scroll", hide, { passive: true });
    return () => removeEventListener("scroll", hide);
  }, []);
  return (
    <>
      <button ref={dots} type="button" className="btn quiet sm" popoverTarget={id} aria-label={name}>
        <svg aria-hidden viewBox="0 0 16 16" width="18" height="18" fill="currentColor"><circle cx="2.5" cy="8" r="1.6" /><circle cx="8" cy="8" r="1.6" /><circle cx="13.5" cy="8" r="1.6" /></svg>
      </button>
      <div id={id} ref={menu} popover="auto" className="menu" onBeforeToggle={(e) => { if (e.newState === "open") place(); }} onClick={() => menu.current?.hidePopover()}>{children}</div>
    </>
  );
}

/** Are we giving this, and which "we"? Or is it only from me? */
export function GiveAs({ ways, value, onChange, others }: { ways: Way[]; value: From; onChange: (from: From) => void; others?: boolean }) {
  const { s } = useFamily();
  if (!ways.length) return null;
  if (ways.length > 1) return (
    <label className="row small give-as">From
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {ways.map((w) => <option key={w.id} value={w.id}>{label(s, w.ids)}</option>)}
        <option value="me">Just me</option>
        {others && <option value="others">Someone else…</option>}
      </select>
    </label>
  );
  return (
    <div className="seg sm" role="group" aria-label="Giving as">
      <button type="button" aria-pressed={value === ways[0].id} onClick={() => onChange(ways[0].id)}>{label(s, ways[0].ids)}</button>
      <button type="button" aria-pressed={value === "me"} onClick={() => onChange("me")}>Just me</button>
    </div>
  );
}

/** The open events a gift for these people could be for. */
export function useEventsFor(recipients: string[]) {
  const { s } = useFamily();
  return openEvents(s).filter((e) => covers(e, recipients));
}

/** Only worth asking when there's more than one it could be for. */
export function ForEvent({ recipients, value, onChange }: { recipients: string[]; value: string | null; onChange: (eventId: string) => void }) {
  const list = useEventsFor(recipients);
  if (list.length < 2) return null;
  return (
    <label className="row small give-as">For
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>{list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
    </label>
  );
}

/** Which event everything on screen is about. Just its name when there's only one. */
export function EventPicker() {
  const { s, event, lookAt } = useFamily();
  const open = openEvents(s);
  if (!open.length) return null;
  if (open.length === 1) return <p className="event small muted">{open[0].name}{open[0].day && `, ${shortDate(open[0].day)}`}</p>;
  return (
    <select className="event" aria-label="Event" value={event?.id ?? "all"} onChange={(e) => lookAt(e.target.value)}>
      {open.map((e) => <option key={e.id} value={e.id}>{e.name}{e.day && `, ${shortDate(e.day)}`}</option>)}
      <option value="all">All events</option>
    </select>
  );
}

/** Usually one of the people giving it, but it can be anyone it isn't for. */
export function WhoPaid({ item, claim }: Row) {
  const { s, act, busy } = useFamily();
  const givers = giversIn(claim);
  const others = s.members.filter((m) => !givers.includes(m.id) && !item.recipients.includes(m.id) && (!m.archived || m.id === claim.boughtBy)).map((m) => m.id);
  const list = (ids: string[]) => ids.map((m) => <option key={m} value={m}>{m === s.me ? "You" : byId(s, m)?.name}</option>);
  return (
    <select aria-label="Who paid?" value={claim.boughtBy ?? ""} disabled={busy} onChange={(e) => act({ type: "editClaim", claimId: claim.id, boughtBy: e.target.value })}>
      {!claim.boughtBy && <option value="" disabled>Who paid?</option>}
      <optgroup label="Giving it">{list(givers)}</optgroup>
      {others.length > 0 && <optgroup label="Not giving it">{list(others)}</optgroup>}
    </select>
  );
}

/** A question that's nearly always already answered right. Shows the answer, and opens to change it. */
export function Tucked({ question, answer, children }: { question: string; answer: string; children: React.ReactNode }) {
  return (
    <details className="tucked">
      <summary><b>{question}</b> <span>{answer}</span></summary>
      <fieldset><legend className="sr">{question}</legend>{children}</fieldset>
    </details>
  );
}

const HOW: Record<Delivery, [string, string]> = {
  wrap: ["In person", "You'll have it with you when everyone opens gifts."],
  ship: ["Ship ahead", "For someone who won't be there. It gets shipped to them before the day."],
  printout: ["Card now, ship later", "They open a printed card on the day, and the gift gets shipped to them."],
};

/** Gifts are handed over in person unless someone says otherwise. */
export function HowGiven({ value, onChange, name, disabled, to }: { value: Delivery; onChange: (v: Delivery) => void; name: string; disabled?: boolean; to: string[] }) {
  const { s } = useFamily();
  const later = to.map((id) => byId(s, id)).filter((m) => m && holdDelivery(m));
  return (
    <Tucked question="How will they get it?" answer={HOW[value][0]}>
      {(Object.keys(HOW) as Delivery[]).map((k) => (
        <label key={k} className="check"><input type="radio" name={name} checked={value === k} disabled={disabled} onChange={() => onChange(k)} />
          <span>{HOW[k][0]}<small style={{ display: "block" }}>{HOW[k][1]}</small></span></label>
      ))}
      {later.map((m) => <p key={m!.id} className="small">For anything shipped, {m!.name} prefers delivery on or after {shortDate(m!.homeFrom!)}.</p>)}
    </Tucked>
  );
}

/** Says so when a gift isn't simply being handed over. */
export function DeliveryChip({ claim }: { claim: Claim }) {
  return claim.delivery === "wrap" ? null : <span className="chip">{HOW[claim.delivery][0]}</span>;
}

/** Tick-box people picker. */
export function PickPeople({ legend, value, onChange, without = [], hint }: { legend: string; value: string[]; onChange: (ids: string[]) => void; without?: string[]; hint?: string }) {
  const { s } = useFamily();
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="row">
        {current(s).filter((m) => !without.includes(m.id)).map((m) => (
          <label key={m.id} className="pick">
            <input className="sr" type="checkbox" checked={value.includes(m.id)} onChange={(e) => onChange(e.target.checked ? [...value, m.id] : value.filter((v) => v !== m.id))} />
            <Swatch wrap={m.wrap} />
            {m.name}
          </label>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </fieldset>
  );
}
