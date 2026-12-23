"use client";

import { useEffect, useState } from "react";
import { Confirm, Dialog, PickPeople, Swatch, Swatches } from "@/components/bits";
import { switchPerson, ThisDevice } from "@/components/device";
import { useFamily } from "@/components/family";
import { byId, current, isAway, shortDate } from "@/lib/people";
import type { Member, Unit } from "@/lib/types";

export default function People() {
  const { s, act, busy, say } = useFamily();
  const me = byId(s, s.me)!;
  const people = [me, ...current(s).filter((m) => m.id !== s.me)];
  const [editing, setEditing] = useState<Member | null>(null);
  const [unit, setUnit] = useState<Unit | "new" | null>(null);
  const [pinning, setPinning] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  useEffect(() => setLink(`${location.origin}/join/${s.family.inviteCode}`), [s.family.inviteCode]);

  return (
    <div className="stack-lg">
      <div className="spread">
        <h1>Family</h1>
        <button className="btn" onClick={switchPerson}>Not {me.name}? Switch person</button>
      </div>

      <section className="card stack">
        <h2>Invite everyone</h2>
        <p>Send this link to your family. They open it, tap their name, and they&apos;re in. Anyone with the link can get in, so keep it in the family.</p>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input readOnly value={link} aria-label="Family link" onFocus={(e) => e.target.select()} />
          <button className="btn primary" onClick={() => navigator.clipboard.writeText(link).then(() => say("Link copied"), () => say("Couldn't copy it. Select the link instead."))}>Copy</button>
        </div>
        {me.isOrganizer && <div><button className="btn quiet sm" style={{ paddingInline: 0 }} disabled={busy} onClick={() => setReplacing(true)}>Replace the link</button></div>}
        {replacing && <Confirm title="Replace the family link?" yes="Replace it" onYes={() => act({ type: "newInvite" })} onClose={() => setReplacing(false)}><p>The old link will stop working. People already in stay in.</p></Confirm>}
      </section>

      <ThisDevice />

      <section className="stack">
        <h2>Addresses and details</h2>
        <ul className="gifts">
          {people.map((m) => (
            <li key={m.id} className="gift">
              <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start", gap: "0.8rem" }}>
                <Swatch wrap={m.wrap} lg />
                <div className="grow">
                  <div className="title">{m.name}{m.id === s.me && " (you)"}</div>
                  <p className="small notes">{m.address || <span className="muted">No address yet</span>}</p>
                  {isAway(m) && <span className="chip hot">Away until {shortDate(m.homeFrom!)}</span>}
                  {m.about && <p className="small muted notes">{m.about}</p>}
                  {m.isOrganizer && <p className="small muted">Organizer</p>}
                </div>
                <button className="btn sm" onClick={() => setEditing(m)}>Edit</button>
              </div>
              {m.id === s.me && (
                <div className="spread">
                  <p className="small muted grow">{m.hasPin ? "Your PIN is on. Nobody can open the app as you without it." : "Without a PIN, anyone with the link can open the app as you."}</p>
                  <button className="btn sm" onClick={() => setPinning(true)}>{m.hasPin ? "Change PIN" : "Set a PIN"}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "addMember", name })) setName(""); }}>
          <input className="grow" aria-label="Name" placeholder="Add someone by name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={busy || !name.trim()}>Add</button>
        </form>
      </section>

      <section className="stack">
        <div><h2>Who gives together</h2><p className="muted small">Couples and households. They can claim gifts as one, share private ideas, and get shared gifts.</p></div>
        {s.units.map((u) => (
          <div key={u.id} className="gift">
            <div className="spread"><span className="row"><Swatches ids={current(s).filter((m) => m.unitId === u.id).map((m) => m.id)} /><b>{u.name}</b></span>
              {(me.isOrganizer || me.unitId === u.id) && <button className="btn sm" onClick={() => setUnit(u)}>Edit</button>}
            </div>
          </div>
        ))}
        {(me.isOrganizer || !me.unitId) && <div><button className="btn" onClick={() => setUnit("new")}>Add a pair or household</button></div>}
      </section>

      {me.isOrganizer && (
        <section className="stack">
          <h2>Family name</h2>
          <FamilyName />
        </section>
      )}

      {editing && <MemberForm m={editing} onClose={() => setEditing(null)} />}
      {unit && <UnitForm unit={unit === "new" ? null : unit} onClose={() => setUnit(null)} />}
      {pinning && <PinForm onClose={() => setPinning(false)} />}
    </div>
  );
}

function FamilyName() {
  const { s, act, busy } = useFamily();
  const [name, setName] = useState(s.family.name);
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); act({ type: "renameFamily", name }); }}>
      <input className="grow" aria-label="Family name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <button className="btn" disabled={busy || !name.trim() || name === s.family.name}>Rename</button>
    </form>
  );
}

function MemberForm({ m, onClose }: { m: Member; onClose: () => void }) {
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
        <label className="field">Home from<small>If {isMe ? "you're" : "they're"} travelling, when can packages start arriving?</small><input type="date" value={f.homeFrom} onChange={(e) => setF({ ...f, homeFrom: e.target.value })} /></label>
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

function UnitForm({ unit, onClose }: { unit: Unit | null; onClose: () => void }) {
  const { s, act, busy } = useFamily();
  const [ids, setIds] = useState(unit ? current(s).filter((m) => m.unitId === unit.id).map((m) => m.id) : []);
  const [name, setName] = useState(unit?.name ?? "");
  const suggested = ids.map((i) => byId(s, i)?.name).join(" & ");
  return (
    <Dialog title={unit ? unit.name : "Who gives together?"} onClose={onClose}>
      <form className="stack" style={{ gap: "1.1rem" }} onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "saveUnit", unitId: unit?.id ?? null, name: name.trim() || suggested, memberIds: ids })) onClose(); }}>
        <PickPeople legend="People" value={ids} onChange={setIds} />
        <label className="field">What do you call them?<input value={name} maxLength={60} placeholder={suggested || "Mom & Dad"} onChange={(e) => setName(e.target.value)} /></label>
        <div className="spread">
          <button className="btn primary" disabled={busy || ids.length < 2}>Save</button>
          {unit && <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (await act({ type: "removeUnit", unitId: unit.id })) onClose(); }}>Split them up</button>}
        </div>
      </form>
    </Dialog>
  );
}

function PinForm({ onClose }: { onClose: () => void }) {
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
