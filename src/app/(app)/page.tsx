"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Swatch, Swatches } from "@/components/bits";
import { InviteAnswer } from "@/components/gift";
import { useFamily } from "@/components/family";
import { PasteForm } from "@/components/item-form";
import { MemberForm, PinForm } from "@/components/person-forms";
import { Between } from "@/components/settle";
import { balances, byId, current, forPath, giftName, giversIn, inEvent, isOver, openEvents, shortDate, isFirm, isTaken, label, unpaid, us } from "@/lib/people";

export default function Home() {
  const { s, event } = useFamily();
  const [pasting, setPasting] = useState(false);
  const [form, setForm] = useState<"details" | "pin" | null>(null);
  const [tip, setTip] = useState(false);
  useEffect(() => setTip(!localStorage.getItem("fw-device-tip")), []);
  const hideTip = () => { localStorage.setItem("fw-device-tip", "1"); setTip(false); };
  const me = byId(s, s.me)!;
  const team = us(s);
  const myWishes = s.items.filter((i) => i.recipients.includes(s.me)).length;
  const invites = s.items.flatMap((i) => (i.claims ?? []).filter((c) => c.givers.some((g) => g.memberId === s.me && g.state === "invited")).map((c) => ({ i, c })));
  const withdrawn = s.items.filter((i) => i.withdrawn && i.claims?.some((c) => giversIn(c).includes(s.me)));
  const households = s.units.filter((u) => u.household && u.memberIds.length > 1).map((u) => u.memberIds);
  const over = openEvents(s).find(isOver);
  const others = current(s).filter((m) => m.id !== s.me && (!event || event.everyone || event.memberIds.includes(m.id)));
  const owing = balances(s).filter((b) => b.lines.length > 0);
  const nobody = unpaid(s).length;
  const alone = current(s).length === 1;

  return (
    <div className="stack-lg">
      <div className="spread">
        <div><h1>{s.family.name}</h1>{event && <p className="muted">{event.name}{event.day && `, ${shortDate(event.day)}`}</p>}</div>
        {myWishes > 0 && <Link className="btn" href={forPath([s.me])}><Swatch wrap={me.wrap} />Your wishlist</Link>}
      </div>

      {(invites.length > 0 || withdrawn.length > 0) && (
        <section className="stack">
          <h2>Waiting on you</h2>
          {invites.map(({ i, c }) => (
            <div key={c.id} className="nudge hot stack" style={{ gap: "0.4rem" }}>
              <p><Link href={forPath(i.recipients)}><b>{giftName(i, c)}</b></Link> for {label(s, i.recipients)}</p>
              <InviteAnswer claim={c} />
            </div>
          ))}
          {withdrawn.map((i) => (
            <div key={i.id} className="nudge"><p>{label(s, i.recipients)} took <Link href={forPath(i.recipients)}><b>{giftName(i)}</b></Link> off the wishlist after you claimed it.</p></div>
          ))}
        </section>
      )}

      {alone && (
        <div className="nudge spread">
          <p className="grow">It&apos;s just you so far. Add everyone&apos;s names, then send them the family link.</p>
          <Link className="btn primary" href="/people#add">Add your family</Link>
        </div>
      )}
      {myWishes === 0 && (
        <div className="nudge spread">
          <p className="grow">Your wishlist is empty. If you already have one in a Google Doc, paste it in.</p>
          <div className="row">
            <button className="btn primary" onClick={() => setPasting(true)}>Paste my list</button>
            <Link className="btn" href={forPath([s.me])}>Start from scratch</Link>
          </div>
        </div>
      )}
      {(!me.address || !me.hasPin) && !alone && (
        <div className="nudge spread">
          <p className="grow small">
            {!me.address && "Add your address so people know where to ship things. "}
            {!me.hasPin && "Set a PIN if you'd rather nobody opened the app as you."}
          </p>
          <div className="row">
            {!me.address && <button className="btn sm" onClick={() => setForm("details")}>Add your address</button>}
            {!me.hasPin && <button className="btn sm" onClick={() => setForm("pin")}>Set a PIN</button>}
          </div>
        </div>
      )}

      {me.isOrganizer && over && (
        <div className="nudge spread">
          <p className="grow">{over.name} is over. Once everyone&apos;s opened their gifts, wrap it up so the lists are ready for next time.</p>
          <Link className="btn" href="/settings#events">Wrap it up</Link>
        </div>
      )}

      <section className="stack">
        <h2>Who are you shopping for?</h2>
        <div className="presents">
          {others.map((m) => {
            const items = s.items.filter((i) => i.recipients.includes(m.id) && !i.withdrawn);
            const wishes = items.filter((i) => i.kind === "wish");
            const free = wishes.filter((i) => !isTaken(i)).length;
            const givers = team.filter((t) => t !== m.id);
            const from = givers.length > 1 ? label(s, givers) : "you";
            const ours = items.filter((i) => i.claims?.some((c) => isFirm(c) && inEvent(event, i, c) && giversIn(c).some((g) => team.includes(g)))).length;
            return (
              <Link key={m.id} href={forPath([m.id])} className="present">
                <div className={`paper wrap wrap-${m.wrap}`}><span className="tag">{m.name}</span></div>
                <div className="facts">
                  <span>{wishes.length === 0 ? "No wishlist yet" : free === 0 ? "Everything on the list is taken" : `${free} of ${wishes.length} still free`}</span>
                  <span className="muted">{ours === 0 ? `Nothing from ${from} yet` : `${ours} from ${from}`}</span>
                </div>
              </Link>
            );
          })}
        </div>
        {!others.length && !alone && <div className="empty"><p>{event?.name} is all about you.</p></div>}
      </section>
      {households.length > 0 && (
        <section className="stack">
          <h2>Gift groups</h2>
          <div className="row">
            {households.map((ids) => <Link key={ids.join()} className="btn" href={forPath(ids)}><Swatches ids={ids} />{label(s, ids)}</Link>)}
          </div>
        </section>
      )}
      {tip && !alone && (
        <div className="nudge spread">
          <p className="grow small">Want this on your phone, with notifications when someone writes or asks you to go in on a gift?</p>
          <div className="row">
            <Link className="btn sm" href="/people#device" onClick={hideTip}>Set it up</Link>
            <button className="btn quiet sm" onClick={hideTip}>No thanks</button>
          </div>
        </div>
      )}
      {(owing.length > 0 || nobody > 0) && (
        <section className="stack">
          <div className="spread"><h2>Settle up</h2><Link className="btn sm" href="/settle">See it all</Link></div>
          {owing.map((b) => <Between key={b.ids.join()} b={b} brief />)}
          {nobody > 0 && <p className="muted small">{nobody === 1 ? "One gift you're sharing has" : `${nobody} gifts you're sharing have`} nobody down as having paid, so {nobody === 1 ? "it isn't" : "they aren't"} counted yet.</p>}
        </section>
      )}
      {form === "details" && <MemberForm m={me} onClose={() => setForm(null)} />}
      {form === "pin" && <PinForm onClose={() => setForm(null)} />}
      {pasting && <PasteForm recipients={[s.me]} onClose={() => setPasting(false)} />}
    </div>
  );
}
