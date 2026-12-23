"use client";

import { useEffect, useState } from "react";
import { Confirm, Dialog, PickPeople, Swatch, Swatches } from "@/components/bits";
import { switchPerson, ThisDevice } from "@/components/device";
import { useFamily } from "@/components/family";
import { MemberForm, PinForm } from "@/components/person-forms";
import { byId, current, holdDelivery, shortDate } from "@/lib/people";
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
                  {holdDelivery(m) && <span className="chip hot">Deliver on or after {shortDate(m.homeFrom!)}</span>}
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
        <form id="add" className="row" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "addMember", name })) setName(""); }}>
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

      <ThisDevice />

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
