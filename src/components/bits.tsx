"use client";

import { useEffect, useRef, useState } from "react";
import { byId, current, label } from "@/lib/people";
import { splitLinks } from "@/lib/shop";
import type { Delivery } from "@/lib/types";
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

/** For couples and households: are we giving this, or is it only from me? */
export function GiveAs({ team, solo, onChange }: { team: string[]; solo: boolean; onChange: (solo: boolean) => void }) {
  const { s } = useFamily();
  if (team.length < 2) return null;
  return (
    <div className="seg sm" role="group" aria-label="Giving as">
      <button type="button" aria-pressed={!solo} onClick={() => onChange(false)}>{label(s, team)}</button>
      <button type="button" aria-pressed={solo} onClick={() => onChange(true)}>Just me</button>
    </div>
  );
}

/** Gifts are handed over in person unless someone says otherwise. */
export function HowGiven({ value, onChange, name, disabled, children }: { value: Delivery; onChange: (v: Delivery) => void; name: string; disabled?: boolean; children?: React.ReactNode }) {
  return (
    <fieldset>
      <legend>How will they get it?</legend>
      <label className="check"><input type="radio" name={name} checked={value === "wrap"} disabled={disabled} onChange={() => onChange("wrap")} />
        <span>In person<small style={{ display: "block" }}>You&apos;ll have it with you when everyone opens gifts.</small></span></label>
      <label className="check"><input type="radio" name={name} checked={value === "printout"} disabled={disabled} onChange={() => onChange("printout")} />
        <span>Card now, ship later<small style={{ display: "block" }}>They open a printed card on the day, and the gift gets shipped to them.</small>{children}</span></label>
    </fieldset>
  );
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
