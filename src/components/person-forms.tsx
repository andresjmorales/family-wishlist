"use client";

import { useState } from "react";
import { byId, needsPin } from "@/lib/people";
import type { Member } from "@/lib/types";
import { Dialog, Swatch } from "./bits";
import { switchPerson } from "./device";
import { useFamily } from "./family";

export function AddPerson() {
  const { act, busy, say } = useFamily();
  const [name, setName] = useState("");
  return (
    <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "addMember", name })) { say(`Added ${name.trim()}`); setName(""); } }}>
      <input className="grow" aria-label="Name" placeholder="Their name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <button className="btn" disabled={busy || !name.trim()}>Add</button>
    </form>
  );
}

export function MemberForm({ m, onClose }: { m: Member; onClose: () => void }) {
  const { s, act, busy } = useFamily();
  const [f, setF] = useState({ name: m.name, address: m.address, homeFrom: m.homeFrom ?? "", about: m.about, wrap: m.wrap });
  const isMe = m.id === s.me;
  return (
    <Dialog title={isMe ? "Your details" : m.name} onClose={onClose}>
      <form className="stack" style={{ gap: "1.1rem" }} onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "editMember", memberId: m.id, ...f, homeFrom: f.homeFrom || null })) onClose(); }}>
        <label className="field">Name<input value={f.name} maxLength={40} required onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">Shipping address<small>The whole family can see this.</small><textarea value={f.address} maxLength={500} autoComplete={isMe ? "street-address" : "off"} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
        <label className="field">Prefer delivery on or after<small>Optional, for gifts that get shipped. Handy if {isMe ? "you" : "they"}&apos;ll be away for a while.</small><input type="date" value={f.homeFrom} onChange={(e) => setF({ ...f, homeFrom: e.target.value })} /></label>
        <label className="field">Wishlist notes<small>Shown at the top of {isMe ? "your" : "their"} list: sizes, favorite colors, allergies.</small><textarea value={f.about} maxLength={2000} onChange={(e) => setF({ ...f, about: e.target.value })} /></label>
        <fieldset>
          <legend>Wrapping paper</legend>
          <div className="row">
            {Array.from({ length: 12 }, (_, i) => (
              <label key={i} style={{ cursor: "pointer", lineHeight: 0, borderRadius: "0.8rem", padding: 3, boxShadow: f.wrap === i ? "0 0 0 3px var(--ink)" : "none" }}>
                <input className="sr" type="radio" name="wrap" checked={f.wrap === i} onChange={() => setF({ ...f, wrap: i })} />
                <span className="sr">Pattern {i + 1}</span><Swatch wrap={i} lg />
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn primary" disabled={busy}>Save</button>
      </form>
    </Dialog>
  );
}

export function PinForm({ onClose }: { onClose: () => void }) {
  const { s } = useFamily();
  return <Dialog title={byId(s, s.me)!.hasPin ? "Change your PIN" : "Set a PIN"} onClose={onClose}><PinFields onDone={onClose} /></Dialog>;
}

function PinFields({ onDone }: { onDone?: () => void }) {
  const { s, act, busy, say } = useFamily();
  const [pin, setPin] = useState("");
  const me = byId(s, s.me)!;
  const save = async (p: string | null) => { if (await act({ type: "setPin", pin: p })) { say(p ? "PIN set" : "PIN removed"); onDone?.(); } };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save(pin); }}>
      <label className="field">4 to 8 digits<small>You&apos;ll only need it when you open the app somewhere new. Anywhere else that&apos;s open as you now will ask for it.</small><input type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,8}" value={pin} maxLength={8} required onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></label>
      <div className="spread">
        <button className="btn primary" disabled={busy || pin.length < 4}>Save PIN</button>
        {me.hasPin && !needsPin(s, me) && <button type="button" className="btn" disabled={busy} onClick={() => save(null)}>Remove PIN</button>}
      </div>
    </form>
  );
}

/** Stands in the way until they've set one, if they have to. */
export function PinGate() {
  const { s } = useFamily();
  const me = byId(s, s.me)!;
  if (me.hasPin || !needsPin(s, me)) return null;
  return (
    <Dialog title="Set a PIN to carry on" onClose={() => {}} closeLabel={null}>
      <p>{me.isOrganizer ? "You're an organizer, so you can change things for everyone. A PIN keeps anyone else with the family link from doing it as you." : "Your family asks everyone to have one, so nobody else can open the app as you."}</p>
      <PinFields />
      <div><button className="btn quiet sm" onClick={switchPerson}>Not {me.name}? Switch person</button></div>
    </Dialog>
  );
}
