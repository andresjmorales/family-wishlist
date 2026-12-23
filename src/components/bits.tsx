"use client";

import { useEffect, useRef } from "react";
import { byId, current } from "@/lib/people";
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

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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
          <button type="button" className="btn quiet sm" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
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
