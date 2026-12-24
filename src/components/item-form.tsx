"use client";

import { useRef, useState } from "react";
import { eventFor, label, myGroups, usualWay, waysToGive, type From } from "@/lib/people";
import { parseList, richTextToLines, settle, type ParsedEntry, type ParsedItem, type ParsedLine, type Under } from "@/lib/parse-list";
import type { Delivery, Item, Option, Status } from "@/lib/types";
import { Dialog, HowGiven, Linked, Picture, PickPeople, Tucked, useEventsFor } from "./bits";
import { call, useFamily } from "./family";
import { isUpload, pictureIn, shrink } from "@/lib/shrink";

export function parsePrice(raw: string): number | null | undefined {
  const t = raw.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

/** People often leave off the https://. */
function fixUrl(raw: string): string {
  const t = raw.trim();
  return t && !/^[a-z][a-z0-9+.-]*:/i.test(t) ? `https://${t}` : t;
}

interface Found { title: string | null; price: number | null; image: string | null }
const lookUp = (url: string) => call<Found>("/api/link", { url }).catch((): Found => ({ title: null, price: null, image: null }));

export function ItemForm({ recipients: initial, item, onClose }: { recipients: string[]; item?: Item; onClose: () => void }) {
  const { s, act, busy, say, event } = useFamily();
  const [eventPick, setEvent] = useState<string | null>(null);
  const forMe = initial.includes(s.me);
  const [recipients, setRecipients] = useState(initial);
  // They got here from someone's page, so it's only a question if they want it to be.
  const [picking, setPicking] = useState(false);
  const [kind, setKind] = useState<"wish" | "idea">(item?.kind ?? (forMe ? "wish" : "idea"));
  // A group by its id, or everyone, or only me.
  const wasAudience: string = item?.audience === "unit" ? item.unitId ?? "me" : item?.audience ?? "family";
  const [audiencePick, setAudience] = useState(wasAudience);
  const [title, setTitle] = useState(item?.title ?? "");
  const [url, setUrl] = useState(item?.url ?? "");
  const [price, setPrice] = useState(item?.price?.toString() ?? "");
  const [looking, setLooking] = useState<"" | "busy" | "found" | "none">("");
  const looked = useRef(item?.url ?? "");
  // undefined: no opinion, so the server looks for one. null: they don't want one.
  const [image, setImage] = useState<string | null | undefined>(item?.image ?? undefined);
  const { uploading, upload } = useUpload();
  const [isCard, setIsCard] = useState(item?.isCard ?? false);
  const [options, setOptions] = useState<OptionRow[]>(() => (item?.options ?? []).filter((o) => !o.withdrawn).map((o) => ({ key: nextKey++, id: o.id, title: o.title, url: o.url ?? "", priceText: o.price?.toString() ?? "", image: o.image, was: o })));
  const [pick, setPick] = useState(item?.pick ?? "one");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [favorite, setFavorite] = useState(item?.favorite ?? false);
  const [status, setStatus] = useState<Status | "">("committed");
  const [fromPick, setFrom] = useState<From | null>(null);
  const [namedNow, setNamed] = useState<string[]>([]);
  const [delivery, setDelivery] = useState<Delivery>("wrap");
  const ways = waysToGive(s, recipients);
  const events = useEventsFor(recipients);
  const eventId = events.some((e) => e.id === eventPick) ? eventPick : eventFor(s, recipients, event);
  const adder = item?.addedBy ?? s.me;
  const sharable = ways.filter((w) => myGroups(s).some((u) => u.id === w.id && u.memberIds.includes(adder)));
  const now = item?.audience === "unit" ? s.units.find((u) => u.id === item.unitId) : undefined;
  // Someone asked to go in on it can see it without being in that group.
  if (now && !sharable.some((w) => w.id === now.id)) sharable.push({ id: now.id, ids: now.memberIds.filter((m) => !recipients.includes(m)) });
  // With nobody else in the group to share it with, "just us" is "just me".
  const audience = audiencePick === "family" || sharable.some((w) => w.id === audiencePick && w.ids.length > 1) ? audiencePick : "me";
  const setShared = (to: string) => { setAudience(to); setFrom(null); };
  // Only people who can see it can be giving it.
  const givingWays = audience === "family" ? ways : ways.filter((w) => w.id === audience);
  const from: From = fromPick === "others" && audience === "family" ? "others" : givingWays.find((w) => w.id === fromPick)?.id ?? (fromPick === "me" ? "me" : audience === "family" ? usualWay(s, ways) : givingWays[0]?.id ?? "me");
  const named = namedNow.filter((m) => !recipients.includes(m));
  const givers = from === "others" ? named : givingWays.find((w) => w.id === from)?.ids ?? [s.me];
  const claiming = kind === "idea" && !item && !!status;
  const them = recipients.length ? label(s, recipients) : "them";

  // Fills in blanks only; never overwrites what someone typed.
  async function readLink(raw: string) {
    const link = fixUrl(raw);
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link) || link === looked.current) return;
    if (isCard) return;
    looked.current = link;
    setLooking("busy");
    const got = await lookUp(link);
    if (looked.current !== link) return;
    if (got.title) setTitle((t) => t || got.title!);
    if (got.price !== null) setPrice((p) => p || String(got.price));
    if (got.image) setImage((i) => (!i || (i === item?.image && !isUpload(i)) ? got.image : i));
    setLooking(got.price !== null ? "found" : "none");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = parsePrice(price);
    if (amount === undefined) return say("That price doesn't look like a number.");
    if (claiming && !givers.length) return say("Pick who's giving it.");
    const link = fixUrl(url);
    // The old picture doesn't belong to a new link.
    const stale = !!item?.image && image === item.image && !isUpload(image) && link !== (item.url ?? "");
    const filled = isCard ? [] : options.filter((o) => o.title.trim() || o.url.trim());
    if (filled.some((o) => !o.title.trim())) return say("Give each option a name.");
    if (filled.some((o) => parsePrice(o.priceText) === undefined)) return say("One of the options' prices doesn't look like a number.");
    const list = filled.map((o) => {
      const to = fixUrl(o.url);
      // Left alone, or the link moved on: either way the server sorts out the picture.
      const untouched = o.was && o.image === o.was.image && !isUpload(o.image);
      return { ...(o.id ? { id: o.id } : {}), title: o.title, url: to, price: parsePrice(o.priceText) ?? null, image: untouched ? undefined : o.image };
    });
    const fields = { isCard, pick, options: list, title, url: link, price: amount, image: stale ? undefined : image, notes, favorite };
    const shared = audience === "family" || audience === "me" ? { audience, unitId: null } as const : { audience: "unit", unitId: audience } as const;
    // Left alone, it stays as it is, even if I couldn't have picked it.
    const moved = audiencePick !== wasAudience;
    const ok = item
      ? await act({ type: "editItem", itemId: item.id, ...fields, ...(forMe ? {} : { ...(moved ? shared : {}), recipients }) })
      : await act({
          type: "addItems", recipients, kind, ...shared, items: [fields],
          claim: claiming && status ? { status, delivery, from: givers, eventId } : null,
        });
    if (ok) onClose();
  }

  return (
    <Dialog title={item ? "Edit item" : forMe ? "Add to the wishlist" : `Add something for ${them}`} onClose={onClose}>
      <form className="stack" style={{ gap: "1.1rem" }} onSubmit={save}
        onPaste={(e) => { const f = !isCard && !e.defaultPrevented && pictureIn(e.clipboardData); if (f && !e.clipboardData.getData("text/plain")) { e.preventDefault(); upload(f, setImage); } }}>
        {!forMe && !item && (
          <fieldset>
            <legend>Where did this come from?</legend>
            <label className="choice">
              <input type="radio" name="kind" checked={kind === "idea"} onChange={() => setKind("idea")} />
              <span><b>It&apos;s a surprise</b><small>{them} will never see it here.</small></span>
            </label>
            <label className="choice">
              <input type="radio" name="kind" checked={kind === "wish"} onChange={() => setKind("wish")} />
              <span><b>{them} asked for it</b><small>It goes on their wishlist, where they can see and edit it.</small></span>
            </label>
          </fieldset>
        )}
        <div className="seg" role="group" aria-label="What kind of thing" style={{ justifySelf: "start" }}>
          <button type="button" aria-pressed={!isCard} onClick={() => setIsCard(false)}>A gift</button>
          <button type="button" aria-pressed={isCard} onClick={() => setIsCard(true)}>A gift card</button>
        </div>
        {isCard && <label className="field">Where to?<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} placeholder="A shop, a restaurant, a site" /></label>}
        <div className="stack" style={{ gap: "0.3rem" }}>
        <label className="field">Link<small>{isCard ? "Optional. Where to buy it." : <>Optional. Paste one and we&apos;ll try to fill in the rest.</>}</small>
          <input value={url} inputMode="url" maxLength={2000} autoFocus={!item} onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData("text"); if (!url) readLink(t); }} onBlur={() => readLink(url)} />
        </label>
          <span role="status" className="small muted">
            {looking === "busy" && "Looking it up…"}
            {looking === "found" && "Got the price from the shop. Check it's right."}
            {looking === "none" && "That shop doesn't share its price, so add it yourself."}
          </span>
        </div>
        {!isCard && <label className="field">What is it?<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></label>}
        <label className="field">{isCard ? "Amount" : "Price"}<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={isCard ? "Optional, any amount is fine" : "Optional, a rough guess is fine"} /></label>
        {!isCard && <OptionsEditor rows={options} onChange={setOptions} pick={pick} onPick={setPick} upload={upload} />}
        {!isCard && <PictureField value={image} onChange={setImage} upload={upload} />}
        <label className="field">Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isCard ? "Which branch, or what they'd use it for" : "Size, color, which one exactly"} maxLength={1000} /></label>
        {kind === "wish" && <label className="check"><input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />This is a favorite</label>}

        {!forMe && (picking
          ? <PickPeople legend="Who's it for?" value={recipients} onChange={setRecipients} without={[s.me]} hint="Pick two people for a shared gift." />
          : <div><button type="button" className="btn sm" onClick={() => setPicking(true)}>{item || initial.length > 1 ? "Change who it's for" : "It's for someone else too"}</button></div>)}

        {kind === "idea" && !forMe && (
          <fieldset>
            <legend>Who can see this idea?</legend>
            <label className="check"><input type="radio" name="aud" checked={audience === "family"} onChange={() => setShared("family")} />Everyone but {them}</label>
            {sharable.filter((w) => w.ids.length > 1).map((w) => <label key={w.id} className="check"><input type="radio" name="aud" checked={audience === w.id} onChange={() => setShared(w.id)} />Just {label(s, w.ids)}</label>)}
            {(!item || item.addedBy === s.me || item.audience === "me") && <label className="check"><input type="radio" name="aud" checked={audience === "me"} onChange={() => setShared("me")} />{item && item.addedBy !== s.me ? "Private" : "Just me"}</label>}
          </fieldset>
        )}
        {kind === "idea" && !item && (
          <>
            <label className="field">
              Where are you with it?
              <select value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
                <option value="committed">Claimed: definitely giving this</option>
                <option value="purchased">Already purchased</option>
                <option value="thinking">Maybe: still thinking about it</option>
                <option value="">Just an idea, anyone can have it</option>
              </select>
            </label>
            {status && (audience === "family" || givingWays.length > 0) && (
              <Tucked question="Who's it from?" answer={from === "me" ? "Just me" : givers.length ? label(s, givers) : "Someone else"}>
                {givingWays.map((w) => <label key={w.id} className="check"><input type="radio" name="from" checked={from === w.id} onChange={() => setFrom(w.id)} />{label(s, w.ids)}</label>)}
                <label className="check"><input type="radio" name="from" checked={from === "me"} onChange={() => setFrom("me")} />Just me</label>
                {audience === "family" && <label className="check"><input type="radio" name="from" checked={from === "others"} onChange={() => setFrom("others")} />Someone else</label>}
                {from === "others" && <PickPeople legend="Who's giving it?" value={named} onChange={setNamed} without={[s.me, ...recipients]} />}
              </Tucked>
            )}
            {status && events.length > 1 && (
              <Tucked question="What's it for?" answer={events.find((e) => e.id === eventId)!.name}>
                {events.map((e) => <label key={e.id} className="check"><input type="radio" name="event" checked={e.id === eventId} onChange={() => setEvent(e.id)} />{e.name}</label>)}
              </Tucked>
            )}
            {status && <HowGiven value={delivery} onChange={setDelivery} name="how" to={recipients} />}
          </>
        )}
        <button className="btn primary" disabled={busy || uploading || recipients.length === 0}>{uploading ? "Adding the picture…" : item ? "Save changes" : "Add it"}</button>
      </form>
    </Dialog>
  );
}

type Upload = (file: Blob, done: (image: string) => void) => Promise<void>;
function useUpload() {
  const { say } = useFamily();
  const [count, setCount] = useState(0);
  const upload: Upload = async (file, done) => {
    setCount((n) => n + 1);
    try {
      done((await call<{ image: string }>("/api/picture", await shrink(file))).image);
    } catch (e) {
      say((e as Error).message);
    } finally {
      setCount((n) => n - 1);
    }
  };
  return { uploading: count > 0, upload };
}

/** For when the shop won't share its picture: paste one, pick a photo, or give its address. */
function PictureField({ value, onChange, upload, sm, name }: { value: string | null | undefined; onChange: (image: string | null) => void; upload: Upload; sm?: boolean; name?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const what = name ? ` for ${name}` : "";
  const done = (image: string) => { onChange(image); setText(""); setOpen(false); };
  const tryAddress = (raw: string) => /^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(raw.trim()) && (done(raw.trim()), true);
  if (value && !open) return (
    <div className="row picture-field"><Picture src={value} sm={sm} />
      <button type="button" className="btn quiet sm" aria-label={`Change picture${what}`} onClick={() => setOpen(true)}>Change picture</button>
      <button type="button" className="btn quiet sm" aria-label={`Remove picture${what}`} onClick={() => onChange(null)}>Remove picture</button>
    </div>
  );
  if (!open) return <div className="picture-field"><button type="button" className={`btn sm${sm ? " quiet" : ""}`} aria-label={`Add a picture${what}`} onClick={() => setOpen(true)}>Add a picture</button></div>;
  return (
    <fieldset className="picture-field">
      <legend>Picture{what}</legend>
      <div className="row">
        <input className="grow" value={text} aria-label={`Paste a picture${what}`} placeholder="Paste a picture or its address" maxLength={2000} autoFocus
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const file = pictureIn(e.clipboardData);
            if (file ? (upload(file, done), true) : tryAddress(e.clipboardData.getData("text"))) { e.preventDefault(); e.stopPropagation(); }
          }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); tryAddress(text); } }}
          onBlur={() => tryAddress(text)} />
        <label className="btn sm">Choose a photo<input className="sr" type="file" accept="image/*" aria-label={`Choose a photo${what}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f, done); }} /></label>
        <button type="button" className="btn quiet sm" onClick={() => { setText(""); setOpen(false); }}>Cancel</button>
      </div>
      <small>{text && !/^https:\/\//i.test(text) ? "An address needs to start with https://" : "On a computer, right-click a picture and choose Copy Image, then paste it here. Screenshots work too."}</small>
    </fieldset>
  );
}

interface Row extends ParsedLine {
  keep: boolean;
  priceText: string;
  image?: string;
}
type Entry = Omit<ParsedEntry, "lines"> & Row & { lines: Row[] };

const toRow = <T extends ParsedItem>(p: T) => ({ ...p, keep: true, priceText: p.price?.toString() ?? "" });
const amountOf = (r: Row) => ({ ...r, price: parsePrice(r.priceText) ?? null });

export function PasteForm({ recipients, onClose }: { recipients: string[]; onClose: () => void }) {
  const { s, act, busy, say } = useFamily();
  const forMe = recipients.includes(s.me);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Entry[] | null>(null);
  const whose = forMe && recipients.length === 1 ? "your" : `${label(s, recipients)}'s`;

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const html = e.clipboardData.getData("text/html");
    if (!html) return;
    const lines = richTextToLines(html);
    if (!lines) return;
    e.preventDefault();
    const el = e.currentTarget;
    setText(el.value.slice(0, el.selectionStart) + lines + el.value.slice(el.selectionEnd));
  }

  // at: which entry, then which line under it, if it's one of those.
  const change = (at: [number, number?], patch: (r: Row) => Partial<Row>) => setFound((now) => now?.map((e, i) => {
    if (i !== at[0]) return e;
    if (at[1] === undefined) return { ...e, ...patch(e) };
    return { ...e, lines: e.lines.map((l, j) => (j === at[1] ? { ...l, ...patch(l) } : l)) };
  }) ?? null);

  const [left, setLeft] = useState(0);
  function check() {
    const entries: Entry[] = parseList(text).slice(0, 200).map((p) => ({ ...toRow(p), raw: "", remark: false, lines: p.lines.map(toRow) }));
    setFound(entries);
    const queue = entries.flatMap((e, i) => [{ at: [i] as [number, number?], r: e as Row }, ...(e.as === "notes" ? [] : e.lines.map((r, j) => ({ at: [i, j] as [number, number?], r })))])
      .filter(({ r }) => r.url && r.price === null && !r.isCard);
    setLeft(queue.length);
    const work = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const { at, r } = job;
        const got = await lookUp(r.url!);
        change(at, (x) => x.url !== r.url ? {} : {
          title: got.title && x.title === r.title && r.title.startsWith("Something from ") ? got.title : x.title,
          priceText: x.priceText || (got.price?.toString() ?? ""),
          image: got.image ?? undefined,
        });
        setLeft((n) => Math.max(0, n - 1));
      }
    };
    for (let n = 0; n < 4; n++) work();
  }

  const good = (r: Row) => r.keep && !!r.title.trim();
  const heading = (e: Entry) => e.as === "gifts" && e.lines.length > 0;
  const kept = found?.map((e) => ({ ...e, lines: e.lines.filter((l) => e.as === "notes" || (e.as === "options" && l.remark) || good(l)), was: e }))
    .filter((e) => (heading(e.was) ? e.lines.length > 0 : good(e))) ?? [];
  const pictures = new Map(kept.flatMap((e) => [e as Row, ...e.lines]).filter((r) => r.url && r.image).map((r) => [r.url!, r.image!]));
  const gifts = kept.flatMap((e) => settle({ ...amountOf(e), lines: e.lines.map(amountOf), as: e.as, pick: e.pick }));
  async function save() {
    if (kept.some((e) => [e as Row, ...e.lines].some((r) => parsePrice(r.priceText) === undefined))) return say("One of those prices doesn't look like a number.");
    const withPicture = ({ title, url, price }: ParsedItem) => ({ title, url, price, image: url ? pictures.get(url) : undefined });
    const items = gifts.map((g) => ({ ...withPicture(g), notes: g.notes, isCard: g.isCard, pick: g.pick, options: g.options.map(withPicture) }));
    if (await act({ type: "addItems", kind: "wish", recipients, items })) onClose();
  }

  return (
    <Dialog title={`Paste ${whose} list`} onClose={onClose}>
      {!found ? (
        <>
          <p>Open the Google Doc, select everything, copy, and paste it here. Links come along, and so do notes and options written under a gift.</p>
          {!forMe && <p className="small muted">This fills in {whose} real wishlist, so {label(s, recipients)} will see it.</p>}
          <label className="field"><span className="sr">The list</span><textarea rows={10} value={text} onPaste={onPaste} onChange={(e) => setText(e.target.value)} placeholder={"Flannel shirt, size M $45\nHeadphones https://…"} autoFocus /></label>
          <button className="btn primary" disabled={!text.trim()} onClick={check}>Next: check the items</button>
        </>
      ) : (
        <>
          <p>Untick anything that isn&apos;t a gift.</p>
          <p role="status" className="small muted">{left > 0 ? `Looking up prices, ${left} to go…` : ""}</p>
          <div>
            {found.map((e, i) => {
              const set = (patch: Partial<Pick<Entry, "as" | "pick">>) => setFound((now) => now!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="paste-group">
                  {heading(e) ? <b>{e.title}</b> : <PasteRow r={e} onChange={(p) => change([i], () => p)} />}
                  {e.lines.length > 0 && (
                    <div className="under" style={{ opacity: e.keep || heading(e) ? 1 : 0.5 }}>
                      {!(e.isCard && e.as === "gifts") && (
                        <label className="row small">The {e.lines.length === 1 ? "line under it is" : `${e.lines.length} lines under it are`}
                          <select value={e.as} onChange={(x) => set({ as: x.target.value as Under })}>
                            <option value="notes">{e.lines.length === 1 ? "a note" : "notes"} about it</option>
                            <option value="options">{e.lines.length === 1 ? "an option" : "options"} to choose from</option>
                            <option value="gifts">{e.lines.length === 1 ? "a separate gift" : "separate gifts"}</option>
                          </select>
                        </label>
                      )}
                      {e.lines.map((l, j) => e.as === "notes" || (e.as === "options" && l.remark)
                        ? <p key={j} className="small notes"><Linked text={l.raw} /></p>
                        : <PasteRow key={j} r={l} onChange={(p) => change([i, j], () => p)} />)}
                      {e.as === "options" && <PickRule value={e.pick} onChange={(pick) => set({ pick })} name={`pick-${i}`} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="spread">
            <button className="btn" onClick={() => setFound(null)}>Back</button>
            <button className="btn primary" disabled={busy || !gifts.length} onClick={save}>Add {gifts.length} {gifts.length === 1 ? "gift" : "gifts"}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

function PasteRow({ r, onChange }: { r: Row; onChange: (patch: Partial<Row>) => void }) {
  return (
    <div className="paste-row" style={{ opacity: r.keep ? 1 : 0.5 }}>
      <input type="checkbox" checked={r.keep} aria-label={`Keep ${r.title}`} onChange={(e) => onChange({ keep: e.target.checked })} />
      <input value={r.title} aria-label="Item" maxLength={200} onChange={(e) => onChange({ title: e.target.value })} />
      <input value={r.priceText} aria-label="Price" placeholder="$" inputMode="decimal" onChange={(e) => onChange({ priceText: e.target.value })} />
      {(r.isCard || (r.notes && r.raw)) && <span className="small muted">{[r.isCard && "Gift card", r.notes].filter(Boolean).join(", ")}</span>}
      {r.url && <a className="small" href={r.url} target="_blank" rel="noreferrer noopener" title={r.url}>{r.url.replace(/^https?:\/\/(www\.)?/, "")}</a>}
    </div>
  );
}

function PickRule({ value, onChange, name }: { value: "one" | "any"; onChange: (v: "one" | "any") => void; name: string }) {
  return (
    <div className="row small" role="radiogroup" aria-label="How many?">
      <label className="check"><input type="radio" name={name} checked={value === "one"} onChange={() => onChange("one")} />Just one of these</label>
      <label className="check"><input type="radio" name={name} checked={value === "any"} onChange={() => onChange("any")} />One or more is fine</label>
    </div>
  );
}

interface OptionRow { key: number; id?: string; title: string; url: string; priceText: string; image?: string | null; was?: Option }
let nextKey = 0;
const blankOption = (): OptionRow => ({ key: nextKey++, title: "", url: "", priceText: "" });

function OptionsEditor({ rows, onChange, pick, onPick, upload }: { upload: Upload; rows: OptionRow[]; onChange: (change: (rows: OptionRow[]) => OptionRow[]) => void; pick: "one" | "any"; onPick: (p: "one" | "any") => void }) {
  if (!rows.length) return <div><button type="button" className="btn sm" onClick={() => onChange(() => [blankOption(), blankOption()])}>Give a few options</button></div>;
  const set = (key: number, patch: (r: OptionRow) => Partial<OptionRow>) => onChange((now) => now.map((r) => (r.key === key ? { ...r, ...patch(r) } : r)));
  async function read(r: OptionRow) {
    const link = fixUrl(r.url);
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link) || link === r.was?.url || (r.title && r.priceText)) return;
    const got = await lookUp(link);
    set(r.key, (x) => fixUrl(x.url) !== link ? {} : { title: x.title || got.title || "", priceText: x.priceText || (got.price?.toString() ?? ""), image: isUpload(x.image) ? x.image : got.image ?? undefined });
  }
  return (
    <fieldset>
      <legend>Options</legend>
      {rows.map((r, i) => (
        <div key={r.key} className="option-row">
          <input value={r.title} aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} maxLength={200} onChange={(e) => set(r.key, () => ({ title: e.target.value }))} />
          <input value={r.priceText} aria-label={`Price of option ${i + 1}`} placeholder="$" inputMode="decimal" onChange={(e) => set(r.key, () => ({ priceText: e.target.value }))} />
          <input value={r.url} aria-label={`Link for option ${i + 1}`} placeholder="Link, if there is one" inputMode="url" maxLength={2000} onChange={(e) => set(r.key, () => ({ url: e.target.value }))} onBlur={() => read(r)} />
          <button type="button" className="btn quiet sm" aria-label={`Remove option ${i + 1}`} onClick={() => onChange((now) => now.filter((x) => x.key !== r.key))}>Remove</button>
          <PictureField sm name={`option ${i + 1}`} value={r.image} onChange={(image) => set(r.key, () => ({ image }))} upload={upload} />
        </div>
      ))}
      {rows.length < 20 && <div><button type="button" className="btn sm" onClick={() => onChange((now) => [...now, blankOption()])}>Add another option</button></div>}
      <PickRule value={pick} onChange={onPick} name="pick" />
    </fieldset>
  );
}
