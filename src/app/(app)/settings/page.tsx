"use client";

import Link from "next/link";
import { useState } from "react";
import { Confirm, Dialog, Menu, PickPeople, Swatch } from "@/components/bits";
import { useFamily } from "@/components/family";
import { AddPerson } from "@/components/person-forms";
import { byId, current, isAhead, label, listNames, openEvents, shortDate } from "@/lib/people";
import type { FamilyEvent, Member } from "@/lib/types";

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
      <Events />
      <People />
      <Pins />
      <FamilyName />
      <InviteLink />
    </div>
  );
}

function Events() {
  const { s, act, busy, say } = useFamily();
  const [editing, setEditing] = useState<FamilyEvent | "new" | null>(null);
  const [closing, setClosing] = useState<FamilyEvent | null>(null);
  const [reopening, setReopening] = useState<FamilyEvent | null>(null);
  const [claimed, setClaimed] = useState<"given" | "back">("given");
  const open = openEvents(s);
  const past = s.events.filter((e) => e.closed);
  return (
    <section id="events" className="stack">
      <div><h2>Events</h2><p className="muted small">Christmas, a birthday, anything with gifts. Everyone&apos;s wishlist carries over from one to the next.</p></div>
      {open.map((e) => (
        <div key={e.id} className="gift">
          <div className="spread">
            <div className="grow"><b>{e.name}</b><p className="small muted">{[e.day && shortDate(e.day), e.everyone ? "Gifts for everyone" : `Gifts for ${label(s, e.memberIds)}`].filter(Boolean).join(". ")}</p></div>
            <div className="row">
              <button className="btn sm" onClick={() => setEditing(e)}>Edit</button>
              {!isAhead(e) && <button className="btn sm strong" onClick={() => { setClaimed("given"); setClosing(e); }}>Wrap it up</button>}
            </div>
          </div>
        </div>
      ))}
      <div><button className="btn" onClick={() => setEditing("new")}>Add an event</button></div>
      {past.length > 0 && (
        <details className="removed">
          <summary>Past events ({past.length})</summary>
          <div className="card">
            {past.map((e) => (
              <div key={e.id} className="plan-row"><div><b>{e.name}</b>{e.day && <p className="small muted">{shortDate(e.day)}</p>}</div><button className="btn sm" onClick={() => setReopening(e)}>Open it again</button></div>
            ))}
          </div>
        </details>
      )}
      {editing && <EventForm event={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {closing && (
        <Confirm title={`Wrap up ${closing.name}?`} yes="Wrap it up" onYes={async () => { if (await act({ type: "closeEvent", eventId: closing.id, claimed })) say(`${closing.name} is wrapped up`); }} onClose={() => setClosing(null)}>
          <p><b>Wait until everyone has opened their gifts.</b> What they were given comes off their wishlists, so they&apos;ll see what&apos;s gone.</p>
          <p>Maybes are dropped. Anything nobody claimed, and anything in the store, stays for next time.</p>
          <fieldset>
            <legend>Gifts that were claimed, but never marked as purchased</legend>
            <label className="check"><input type="radio" name="claimed" checked={claimed === "given"} disabled={busy} onChange={() => setClaimed("given")} />Count them as given</label>
            <label className="check"><input type="radio" name="claimed" checked={claimed === "back"} disabled={busy} onChange={() => setClaimed("back")} />Leave them on the wishlists, unclaimed</label>
          </fieldset>
        </Confirm>
      )}
      {reopening && (
        <Confirm title={`Open ${reopening.name} again?`} yes="Open it" onYes={() => act({ type: "reopenEvent", eventId: reopening.id })} onClose={() => setReopening(null)}>
          <p>Its gifts go back on the wishlists, still claimed. Maybes that were dropped don&apos;t come back.</p>
        </Confirm>
      )}
    </section>
  );
}

function EventForm({ event, onClose }: { event: FamilyEvent | null; onClose: () => void }) {
  const { s, act, busy } = useFamily();
  const [f, setF] = useState({ name: event?.name ?? "", day: event?.day ?? "", everyone: event?.everyone ?? true, memberIds: event?.memberIds ?? [] });
  // The first one is probably what they've been shopping for all along.
  const [adopt, setAdopt] = useState(!event && !openEvents(s).length);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await act({ type: "saveEvent", eventId: event?.id ?? null, ...f, day: f.day || null, adopt })) onClose();
  }
  return (
    <Dialog title={event ? event.name : "Add an event"} onClose={onClose}>
      <form className="stack" style={{ gap: "1.1rem" }} onSubmit={save}>
        <label className="field">What is it?<input value={f.name} maxLength={60} required autoFocus={!event} placeholder="Christmas, or Theo's birthday" onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">When?<small>Optional. It can&apos;t be wrapped up before then, so nothing gets spoiled.</small><input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
        <fieldset>
          <legend>Who&apos;s getting gifts?</legend>
          <label className="check"><input type="radio" name="who" checked={f.everyone} onChange={() => setF({ ...f, everyone: true })} />Everyone</label>
          <label className="check"><input type="radio" name="who" checked={!f.everyone} onChange={() => setF({ ...f, everyone: false })} />Only some people</label>
        </fieldset>
        {!f.everyone && <PickPeople legend="Who?" value={f.memberIds} onChange={(memberIds) => setF({ ...f, memberIds })} />}
        <label className="check"><input type="checkbox" checked={adopt} onChange={(e) => setAdopt(e.target.checked)} /><span>Include gifts already claimed<small style={{ display: "block" }}>Anything people have claimed that isn&apos;t for another event.</small></span></label>
        <div className="spread">
          <button className="btn primary" disabled={busy || !f.name.trim() || (!f.everyone && !f.memberIds.length)}>Save</button>
          {event && <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (await act({ type: "removeEvent", eventId: event.id })) onClose(); }}>Remove this event</button>}
        </div>
        {event && <p className="small muted">Removing it keeps every claim. They just won&apos;t be for this event any more.</p>}
      </form>
    </Dialog>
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
