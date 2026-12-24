"use client";

import Link from "next/link";
import { useState } from "react";
import { Confirm, Menu, Swatch } from "@/components/bits";
import { useFamily } from "@/components/family";
import { AddPerson } from "@/components/person-forms";
import { byId, current, listNames } from "@/lib/people";
import type { Member } from "@/lib/types";

/** Everything only an organizer can change, in one place. */
export default function Settings() {
  const { s } = useFamily();
  const me = byId(s, s.me)!;
  if (!me.isOrganizer) {
    const who = current(s).filter((m) => m.isOrganizer).map((m) => m.name);
    return <div className="empty"><p>Only an organizer can change the family&apos;s settings. That&apos;s {listNames(who)}.</p><Link className="btn" href="/people">Back to the Family page</Link></div>;
  }
  return (
    <div className="stack-lg">
      <div><h1>Settings</h1><p className="muted">These are for the whole family. Only organizers see this page.</p></div>
      <People />
      <Pins />
      <FamilyName />
      <InviteLink />
    </div>
  );
}

function People() {
  const { s, act, busy } = useFamily();
  const [removing, setRemoving] = useState<Member | null>(null);
  const people = current(s);
  const organizers = people.filter((m) => m.isOrganizer).length;
  return (
    <section className="stack">
      <h2>People</h2>
      <div className="card">
        {people.map((m) => (
          <div key={m.id} className="plan-row">
            <div className="row">
              <Swatch wrap={m.wrap} /><b>{m.name}{m.id === s.me && " (you)"}</b>
              {m.isOrganizer && <span className="chip picked">Organizer</span>}
              <span className="chip">{m.hasPin ? "Has a PIN" : "No PIN"}</span>
            </div>
            {(m.id !== s.me || organizers > 1) && (
              <Menu name={`Change ${m.name}`}>
                {(!m.isOrganizer || organizers > 1) && <button className="navlink" disabled={busy} onClick={() => act({ type: "setOrganizer", memberId: m.id, on: !m.isOrganizer })}>{m.isOrganizer ? (m.id === s.me ? "Stop being an organizer" : "Stop them organizing") : "Make them an organizer"}</button>}
                {m.hasPin && m.id !== s.me && <button className="navlink" disabled={busy} onClick={() => act({ type: "clearPin", memberId: m.id })}>Clear their PIN</button>}
                {m.id !== s.me && <button className="navlink" onClick={() => setRemoving(m)}>Remove {m.name}</button>}
              </Menu>
            )}
          </div>
        ))}
      </div>
      <AddPerson />
      {organizers === 1 && people.length > 1 && <p className="small muted">You&apos;re the only organizer. Making someone else one too means they can clear your PIN if you ever forget it.</p>}
      {removing && (
        <Confirm title={`Remove ${removing.name} from the family?`} yes={`Remove ${removing.name}`} onYes={() => act({ type: "removeMember", memberId: removing.id })} onClose={() => setRemoving(null)}>
          <p>Their list goes away for everyone. This can&apos;t be undone.</p>
        </Confirm>
      )}
    </section>
  );
}

function Pins() {
  const { s, act, busy } = useFamily();
  const without = current(s).filter((m) => !m.hasPin).map((m) => m.name);
  return (
    <section className="stack">
      <h2>PINs</h2>
      <div className="card stack">
        <label className="choice">
          <input type="radio" name="pins" checked={!s.family.pinsRequired} disabled={busy} onChange={() => act({ type: "requirePins", on: false })} />
          <span><b>Up to each person</b><small>Anyone with the family link can open the app as someone who hasn&apos;t set one. Organizers always need a PIN.</small></span>
        </label>
        <label className="choice">
          <input type="radio" name="pins" checked={s.family.pinsRequired} disabled={busy} onChange={() => act({ type: "requirePins", on: true })} />
          <span><b>Required for everyone</b><small>Anyone without a PIN picks one the next time they open the app. If the wrong person got there first, clear it above.</small></span>
        </label>
        {s.family.pinsRequired && without.length > 0 && <p className="small muted">Still to set one: {listNames(without)}.</p>}
      </div>
    </section>
  );
}

function FamilyName() {
  const { s, act, busy } = useFamily();
  const [name, setName] = useState(s.family.name);
  return (
    <section className="stack">
      <h2>Family name</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); act({ type: "renameFamily", name }); }}>
        <input className="grow" aria-label="Family name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={busy || !name.trim() || name === s.family.name}>Rename</button>
      </form>
    </section>
  );
}

function InviteLink() {
  const { act, say } = useFamily();
  const [replacing, setReplacing] = useState(false);
  return (
    <section className="stack">
      <h2>Family link</h2>
      <p>If the link got out, replace it. You&apos;ll find the new one on the <Link href="/people">Family page</Link>.</p>
      <div><button className="btn" onClick={() => setReplacing(true)}>Replace the link</button></div>
      {replacing && (
        <Confirm title="Replace the family link?" yes="Replace it" onYes={async () => { if (await act({ type: "newInvite" })) say("The old link has stopped working"); }} onClose={() => setReplacing(false)}>
          <p>The old link will stop working. People already in stay in, but they&apos;ll need the new link to open it on another device.</p>
        </Confirm>
      )}
    </section>
  );
}
