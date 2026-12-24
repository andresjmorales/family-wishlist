"use client";

import { useState } from "react";
import { call } from "./family";

function useEnter() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function enter(body: unknown, next = "/"): Promise<string | undefined> {
    setBusy(true);
    setError("");
    try {
      await call("/api/enter", body);
      location.href = next;
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
      return (e as { code?: string }).code;
    }
  }
  return { busy, error, setError, enter };
}

/** Families this device has been in. Opening one still asks who you are. */
export function YourFamilies({ families }: { families: { code: string; name: string }[] }) {
  const [gone, setGone] = useState<string[]>([]);
  const list = families.filter((f) => !gone.includes(f.code));
  if (!list.length) return null;
  return (
    <section className="card stack">
      <h2>{list.length === 1 ? "Your family" : "Your families"}</h2>
      {list.map((f) => (
        <div key={f.code} className="spread">
          <b className="grow">{f.name}</b>
          <div className="row">
            <button className="btn quiet sm" aria-label={`Forget ${f.name} on this device`} onClick={() => call("/api/leave", { family: f.code }).then(() => setGone([...gone, f.code]), () => {})}>Forget</button>
            <a className="btn primary" href={`/join/${f.code}`}>Open</a>
          </div>
        </div>
      ))}
      <p className="small muted">Only this device remembers these. If you forget one, you&apos;ll need its link to get back in.</p>
    </section>
  );
}

export function FamilyLink({ known }: { known: boolean }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const code = link.trim().match(/(?:\/(?:join|open)\/)?([a-z0-9]{16})\/?$/)?.[1];
      if (code) location.href = `/join/${code}`;
      else setError("That doesn't look like a family link. It ends in /join/ and a code.");
    }}>
      <label className="field">{known ? "Joining another one?" : "Been invited?"}<small>Paste the link they sent you. If you've lost it, anyone already in can copy it from their Family page.</small><input value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" required /></label>
      {error && <p role="alert" style={{ color: "var(--ribbon)" }}>{error}</p>}
      <div><button className="btn">Open</button></div>
    </form>
  );
}

export function StartForm({ needsCode }: { needsCode: boolean }) {
  const { busy, error, enter } = useEnter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ family: "", you: "", pin: "", others: "", setupCode: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  if (!open) return (
    <section className="card stack">
      <h2>Start a family</h2>
      <p>{needsCode ? "Add everyone's names and send them one link. You'll need the setup code from whoever runs this site." : "Add everyone's names and send them one link."}</p>
      <div><button className="btn" onClick={() => setOpen(true)}>Get started</button></div>
    </section>
  );
  return (
    <form className="card stack" style={{ gap: "1.1rem" }} onSubmit={(e) => {
      e.preventDefault();
      enter({ family: f.family, you: f.you, pin: f.pin, others: f.others.split(/[\n,]/).map((x) => x.trim()).filter(Boolean), setupCode: f.setupCode || undefined }, "/people");
    }}>
      <h2>Start a family</h2>
      <label className="field">Family name<input value={f.family} onChange={set("family")} required maxLength={60} placeholder="The Juniper family" /></label>
      <label className="field">Your name<input value={f.you} onChange={set("you")} required maxLength={40} /></label>
      <label className="field">Pick a PIN<small>4 to 8 digits. You&apos;ll be the organizer, so this keeps others from opening the app as you.</small><input type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,8}" value={f.pin} maxLength={8} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "") })} required /></label>
      <label className="field">Everyone else<small>One name per line. You can add more later.</small><textarea rows={5} value={f.others} onChange={set("others")} placeholder={"Mom\nDad\nTheo"} /></label>
      {needsCode && <label className="field">Setup code<small>From whoever runs this site.</small><input type="password" value={f.setupCode} onChange={set("setupCode")} required /></label>}
      {error && <p role="alert" style={{ color: "var(--ribbon)" }}>{error}</p>}
      <button className="btn primary" disabled={busy}>Create it</button>
    </form>
  );
}

export function JoinForm({ code, people }: { code: string; people: { id: string; name: string; wrap: number; hasPin: boolean }[] }) {
  const { busy, error, setError, enter } = useEnter();
  const [asking, setAsking] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const who = people.find((p) => p.id === asking);

  return (
    <>
      <div className="doors">
        {people.map((p) => (
          <button key={p.id} disabled={busy} aria-pressed={asking === p.id} onClick={() => {
            setPin(""); setError("");
            if (p.hasPin) setAsking(p.id);
            else { setAsking(null); enter({ code, memberId: p.id }).then((c) => c === "pin" && setAsking(p.id)); }
          }}>
            <span className={`paper wrap wrap-${p.wrap}`}><span className="tag">{p.name}</span></span>
          </button>
        ))}
      </div>
      {who && (
        <form className="card stack" key={who.id} onSubmit={(e) => { e.preventDefault(); enter({ code, memberId: who.id, pin }).then(() => setPin("")); }}>
          <label className="field">{who.name}&apos;s PIN<small>Forgot it? An organizer can clear it for you.</small><input type="password" inputMode="numeric" autoComplete="current-password" autoFocus value={pin} maxLength={8} onChange={(e) => setPin(e.target.value)} /></label>
          <button className="btn primary" disabled={busy || pin.length < 4}>Open</button>
        </form>
      )}
      {error && <p role="alert" style={{ color: "var(--ribbon)" }}>{error}</p>}
      {adding ? (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); enter({ code, newName }); }}>
          <label className="field">Your name<input value={newName} autoFocus required maxLength={40} onChange={(e) => setNewName(e.target.value)} /></label>
          <button className="btn primary" disabled={busy}>Join</button>
        </form>
      ) : <div><button className="btn" onClick={() => setAdding(true)}>I&apos;m not listed</button></div>}
    </>
  );
}
