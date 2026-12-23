"use client";

import { useRef, useState } from "react";
import { label, us } from "@/lib/people";
import { parseList, richTextToLines, type ParsedItem } from "@/lib/parse-list";
import type { Delivery, Item, Status } from "@/lib/types";
import { Dialog, Picture, PickPeople } from "./bits";
import { call, useFamily } from "./family";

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
  const { s, act, busy, say } = useFamily();
  const forMe = initial.includes(s.me);
  const myUnit = us(s);
  const [recipients, setRecipients] = useState(initial);
  // They got here from someone's page, so it's only a question if they want it to be.
  const [picking, setPicking] = useState(false);
  const [kind, setKind] = useState<"wish" | "idea">(item?.kind ?? (forMe ? "wish" : "idea"));
  const [audiencePick, setAudience] = useState(item?.audience ?? "family");
  const [title, setTitle] = useState(item?.title ?? "");
  const [url, setUrl] = useState(item?.url ?? "");
  const [price, setPrice] = useState(item?.price?.toString() ?? "");
  const [looking, setLooking] = useState<"" | "busy" | "found" | "none">("");
  const looked = useRef(item?.url ?? "");
  // undefined: no opinion, so the server looks for one. null: they don't want one.
  const [image, setImage] = useState<string | null | undefined>(item?.image ?? undefined);
  const [addingImage, setAddingImage] = useState(false);
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [favorite, setFavorite] = useState(item?.favorite ?? false);
  const [status, setStatus] = useState<Status | "">("committed");
  const [withUnit, setWithUnit] = useState(true);
  const [delivery, setDelivery] = useState<Delivery>("wrap");
  const givingUnit = myUnit.filter((m) => !recipients.includes(m));
  // With nobody else in the household to share it with, "just us" is "just me".
  const audience = audiencePick === "unit" && givingUnit.length < 2 ? "me" : audiencePick;
  const them = recipients.length ? label(s, recipients) : "them";

  // Fills in blanks only; never overwrites what someone typed.
  async function readLink(raw: string) {
    const link = fixUrl(raw);
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link) || link === looked.current) return;
    looked.current = link;
    setLooking("busy");
    const got = await lookUp(link);
    if (looked.current !== link) return;
    if (got.title) setTitle((t) => t || got.title!);
    if (got.price !== null) setPrice((p) => p || String(got.price));
    if (got.image) setImage((i) => (!i || i === item?.image ? got.image : i));
    setLooking(got.price !== null ? "found" : "none");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = parsePrice(price);
    if (amount === undefined) return say("That price doesn't look like a number.");
    const link = fixUrl(url);
    // The old picture doesn't belong to a new link.
    const stale = !!item?.image && image === item.image && link !== (item.url ?? "");
    const fields = { title, url: link, price: amount, image: stale ? undefined : image === null ? null : image?.trim() || undefined, notes, favorite };
    const ok = item
      ? await act({ type: "editItem", itemId: item.id, ...fields, ...(forMe ? {} : { audience, recipients }) })
      : await act({
          type: "addItems", recipients, kind, audience, items: [fields],
          claim: kind === "idea" && status ? { status, delivery, withUnit: withUnit && audience !== "me" } : null,
        });
    if (ok) onClose();
  }

  return (
    <Dialog title={item ? "Edit" : forMe ? "Add to the wishlist" : `Add something for ${them}`} onClose={onClose}>
      <form className="stack" style={{ gap: "1.1rem" }} onSubmit={save}>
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
        <div className="stack" style={{ gap: "0.3rem" }}>
        <label className="field">Link<small>Optional. Paste one and we&apos;ll try to fill in the rest.</small>
          <input value={url} inputMode="url" maxLength={2000} autoFocus={!item} onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData("text"); if (!url) readLink(t); }} onBlur={() => readLink(url)} />
        </label>
          <span role="status" className="small muted">
            {looking === "busy" && "Looking it up…"}
            {looking === "found" && "Got the price from the shop. Check it's right."}
            {looking === "none" && "That shop doesn't share its price, so add it yourself."}
          </span>
        </div>
        <label className="field">What is it?<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></label>
        <label className="field">Price<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Optional, a rough guess is fine" /></label>
        {image && !addingImage ? (
          <div className="row"><Picture src={image} /><button type="button" className="btn sm" onClick={() => setImage(null)}>Remove picture</button></div>
        ) : addingImage ? (
          <label className="field">Picture address<small>On a computer, right-click the picture on the shop&apos;s page and copy its address.</small>
            <input value={image ?? ""} inputMode="url" maxLength={2000} placeholder="https://" autoFocus onChange={(e) => setImage(e.target.value)} onBlur={() => setAddingImage(false)} /></label>
        ) : <div><button type="button" className="btn sm" onClick={() => setAddingImage(true)}>Add a picture</button></div>}
        <label className="field">Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Size, color, which one exactly" maxLength={1000} /></label>
        {kind === "wish" && <label className="check"><input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />This is a favorite</label>}

        {!forMe && (picking
          ? <PickPeople legend="Who's it for?" value={recipients} onChange={setRecipients} without={[s.me]} hint="Pick two people for a shared gift." />
          : <div><button type="button" className="btn sm" onClick={() => setPicking(true)}>{item || initial.length > 1 ? "Change who it's for" : "It's for someone else too"}</button></div>)}

        {kind === "idea" && !forMe && (
          <fieldset>
            <legend>Who can see this idea?</legend>
            <label className="check"><input type="radio" name="aud" checked={audience === "family"} onChange={() => setAudience("family")} />Everyone but {them}</label>
            {givingUnit.length > 1 && <label className="check"><input type="radio" name="aud" checked={audience === "unit"} onChange={() => setAudience("unit")} />Just {label(s, givingUnit)}</label>}
            {(!item || item.addedBy === s.me || item.audience === "me") && <label className="check"><input type="radio" name="aud" checked={audience === "me"} onChange={() => setAudience("me")} />{item && item.addedBy !== s.me ? "Private" : "Just me"}</label>}
          </fieldset>
        )}
        {kind === "idea" && !item && (
          <>
            <label className="field">
              Where are you with it?
              <select value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
                <option value="committed">Committed: definitely giving this</option>
                <option value="purchased">Already purchased</option>
                <option value="thinking">Thinking about it</option>
                <option value="">Just an idea, anyone can have it</option>
              </select>
            </label>
            {status && audience !== "me" && givingUnit.length > 1 && <label className="check"><input type="checkbox" checked={withUnit} onChange={(e) => setWithUnit(e.target.checked)} />From {label(s, givingUnit)} together</label>}
            {status && <label className="check"><input type="checkbox" checked={delivery === "printout"} onChange={(e) => setDelivery(e.target.checked ? "printout" : "wrap")} />Give a printed card now, ship the gift to them later</label>}
          </>
        )}
        <button className="btn primary" disabled={busy || recipients.length === 0}>{item ? "Save changes" : "Add it"}</button>
      </form>
    </Dialog>
  );
}

export function PasteForm({ recipients, onClose }: { recipients: string[]; onClose: () => void }) {
  const { s, act, busy, say } = useFamily();
  const forMe = recipients.includes(s.me);
  const [text, setText] = useState("");
  const [found, setFound] = useState<(ParsedItem & { keep: boolean; priceText: string; image?: string })[] | null>(null);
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

  const [left, setLeft] = useState(0);
  function check() {
    const items = parseList(text).slice(0, 200).map((p) => ({ ...p, keep: true, priceText: p.price?.toString() ?? "" }));
    setFound(items);
    const queue = items.map((p, i) => ({ i, p })).filter(({ p }) => p.url && p.price === null);
    setLeft(queue.length);
    const work = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const { i, p } = job;
        const got = await lookUp(p.url!);
        setFound((now) => now?.map((x, j) => j !== i || x.url !== p.url ? x : {
          ...x,
          title: got.title && x.title === p.title && p.title.startsWith("Something from ") ? got.title : x.title,
          priceText: x.priceText || (got.price?.toString() ?? ""),
          image: got.image ?? undefined,
        }) ?? null);
        setLeft((n) => Math.max(0, n - 1));
      }
    };
    for (let n = 0; n < 4; n++) work();
  }

  const kept = found?.filter((f) => f.keep && f.title.trim()) ?? [];
  async function save() {
    const items = kept.map((f) => ({ title: f.title, url: f.url, price: parsePrice(f.priceText), image: f.image }));
    if (items.some((i) => i.price === undefined)) return say("One of those prices doesn't look like a number.");
    if (await act({ type: "addItems", kind: "wish", recipients, items: items as { title: string; url: string | null; price: number | null }[] })) onClose();
  }

  return (
    <Dialog title={`Paste ${whose} list`} onClose={onClose}>
      {!found ? (
        <>
          <p>Open the Google Doc, select everything, copy, and paste it here. Each line becomes one item, and links come along.</p>
          {!forMe && <p className="small muted">This fills in {whose} real wishlist, so {label(s, recipients)} will see it.</p>}
          <label className="field"><span className="sr">The list</span><textarea rows={10} value={text} onPaste={onPaste} onChange={(e) => setText(e.target.value)} placeholder={"Flannel shirt, size M $45\nHeadphones https://…"} autoFocus /></label>
          <button className="btn primary" disabled={!text.trim()} onClick={check}>Next: check the items</button>
        </>
      ) : (
        <>
          <p>Untick anything that isn&apos;t a gift, like headings.</p>
          <p role="status" className="small muted">{left > 0 ? `Looking up prices, ${left} to go…` : ""}</p>
          <div>
            {found.map((f, i) => {
              const set = (patch: Partial<typeof f>) => setFound((now) => now!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="paste-row" style={{ opacity: f.keep ? 1 : 0.5 }}>
                  <input type="checkbox" checked={f.keep} aria-label={`Keep ${f.title}`} onChange={(e) => set({ keep: e.target.checked })} />
                  <input value={f.title} aria-label="Item" maxLength={200} onChange={(e) => set({ title: e.target.value })} />
                  <input value={f.priceText} aria-label="Price" placeholder="$" inputMode="decimal" onChange={(e) => set({ priceText: e.target.value })} />
                  {f.url && <a className="small" href={f.url} target="_blank" rel="noreferrer noopener" title={f.url}>{f.url.replace(/^https?:\/\/(www\.)?/, "")}</a>}
                </div>
              );
            })}
          </div>
          <div className="spread">
            <button className="btn" onClick={() => setFound(null)}>Back</button>
            <button className="btn primary" disabled={busy || !kept.length} onClick={save}>Add {kept.length} {kept.length === 1 ? "item" : "items"}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
