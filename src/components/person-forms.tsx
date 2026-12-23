"use client";

import { useState } from "react";
import { byId } from "@/lib/people";
import type { Member } from "@/lib/types";
import { Confirm, Dialog, Swatch } from "./bits";
import { useFamily } from "./family";

export function MemberForm({ m, onClose }: { m: Member; onClose: () => void }) {
  const { s, act, busy } = useFamily();
  const [f, setF] = useState({ name: m.name, address: m.address, homeFrom: m.homeFrom ?? "", about: m.about, wrap: m.wrap });
  const [removing, setRemoving] = useState(false);
  const isMe = m.id === s.me;
  const organizer = byId(s, s.me)!.isOrganizer;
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
        {organizer && !isMe && (
          <div className="row">
            {m.hasPin && <button type="button" className="btn sm" disabled={busy} onClick={async () => { if (await act({ type: "clearPin", memberId: m.id })) onClose(); }}>Clear forgotten PIN</button>}
            <button type="button" className="btn sm danger" disabled={busy} onClick={() => setRemoving(true)}>Remove {m.name}</button>
            {removing && <Confirm title={`Remove ${m.name} from the family?`} yes={`Remove ${m.name}`} onYes={async () => { if (await act({ type: "removeMember", memberId: m.id })) onClose(); }} onClose={() => setRemoving(false)}><p>Their list goes away for everyone. This can&apos;t be undone.</p></Confirm>}
          </div>
        )}
      </form>
    </Dialog>
  );
}

export function PinForm({ onClose }: { onClose: () => void }) {
  const { s, act, busy, say } = useFamily();
  const [pin, setPin] = useState("");
  const has = byId(s, s.me)!.hasPin;
  const save = async (p: string | null) => { if (await act({ type: "setPin", pin: p })) { say(p ? "PIN set" : "PIN removed"); onClose(); } };
  return (
    <Dialog title={has ? "Change your PIN" : "Set a PIN"} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(pin); }}>
        <label className="field">4 to 8 digits<small>You&apos;ll only need it when you open the app on a new device.</small><input type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,8}" value={pin} maxLength={8} required onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></label>
        <div className="spread">
          <button className="btn primary" disabled={busy || pin.length < 4}>Save PIN</button>
          {has && <button type="button" className="btn" disabled={busy} onClick={() => save(null)}>Remove PIN</button>}
        </div>
      </form>
    </Dialog>
  );
}
