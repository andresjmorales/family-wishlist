import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5433/test";

import { Action, act, type ActionInput } from "@/server/actions";
import { db } from "@/server/db";
import { createFamily, endSession, enterAs, lookupInvite, whoIs } from "@/server/identity";
import { readMessages } from "@/server/messages";
import { fillPictures } from "@/server/pictures";
import { readUpload, saveUpload } from "@/server/uploads";
import { deliver, subscribe, Subscription, type Notice } from "@/server/push";
import { readState, type Me } from "@/server/state";
import { balances, cost, giftName, inOnIt, isTaken, paidTogether, unpaid } from "@/lib/people";

// Olive & Max are a couple; Juno and Theo are siblings; Pat and Robin are the parents.
type Name = "olive" | "max" | "juno" | "theo" | "pat" | "robin";
let who: Record<Name, Me>;
let code: string;
let couple: string; // the id of Olive & Max

const doAs = (n: Name, a: ActionInput) => act(who[n], Action.parse(a));
const see = (n: Name) => readState(who[n]);
const id = (n: Name) => who[n].id;
const item = async (n: Name, title: string) => (await see(n)).items.find((i) => i.title === title);
const claimOf = async (n: Name, title: string) => (await item(n, title))!.claims![0];

const unit = async (n: Name, name: string) => (await see(n)).units.find((u) => u.name === name)!.id;
const us = () => [id("olive"), id("max")];

const wish = (from: Name, to: Name[], title: string) =>
  doAs(from, { type: "addItems", kind: "wish", recipients: to.map(id), items: [{ title }] });

beforeAll(() => {
  execFileSync("node", ["scripts/migrate.mjs"], { env: process.env });
});
afterAll(() => db().end());

beforeEach(async () => {
  const made = await createFamily({ family: "Testers", you: "Olive", pin: "1357", others: ["Max", "Juno", "Theo", "Pat", "Robin"] });
  code = made.code;
  const olive = (await whoIs(made.token))!;
  const { members } = await readState(olive);
  who = Object.fromEntries(members.map((m) => [m.name.toLowerCase(), { id: m.id, familyId: olive.familyId }])) as typeof who;
  await doAs("olive", { type: "saveUnit", unitId: null, name: "Olive & Max", household: true, memberIds: us() });
  couple = await unit("olive", "Olive & Max");
  await doAs("olive", { type: "saveUnit", unitId: null, name: "Mom & Dad", household: true, memberIds: [id("pat"), id("robin")] });
});

describe("surprises stay surprises", () => {
  it("never tells a recipient that their wish was claimed", async () => {
    await wish("theo", ["theo"], "Flannel");
    const before = await item("theo", "Flannel");
    await doAs("olive", { type: "claim", itemId: before!.id, status: "purchased", from: us() });
    expect(await item("theo", "Flannel")).toEqual(before);
    expect(JSON.stringify((await see("theo")).items)).not.toContain(id("olive"));
    expect((await item("juno", "Flannel"))!.claims).toHaveLength(1);
  });

  it("hides ideas from every recipient, even from a partner in the same unit", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", recipients: [id("pat"), id("robin")], items: [{ title: "Trip" }], claim: { status: "committed", from: us() } });
    await doAs("olive", { type: "addItems", kind: "idea", audience: "unit", unitId: couple, recipients: [id("max")], items: [{ title: "Watch" }], claim: { status: "purchased", from: us() } });
    expect(await item("pat", "Trip")).toBeUndefined();
    expect(await item("robin", "Trip")).toBeUndefined();
    expect(await item("theo", "Trip")).toBeDefined();
    expect(await item("max", "Watch")).toBeUndefined();
    // "Us" quietly leaves out the partner the gift is for.
    expect((await claimOf("olive", "Watch")).givers.map((g) => g.memberId)).toEqual([id("olive")]);
  });

  it("shows a unit-only idea to the unit and nobody else", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", audience: "unit", unitId: couple, recipients: [id("theo")], items: [{ title: "Socks" }] });
    expect(await item("max", "Socks")).toBeDefined();
    expect(await item("juno", "Socks")).toBeUndefined();
  });

  it("gives a recipient poking at ids the same answer as a made-up id", async () => {
    await wish("theo", ["theo"], "Lamp");
    const lamp = (await item("theo", "Lamp"))!;
    await doAs("juno", { type: "claim", itemId: lamp.id, status: "committed" });
    const claim = await claimOf("juno", "Lamp");
    const real = await doAs("theo", { type: "joinClaim", claimId: claim.id }).catch((e) => e.message);
    const fake = await doAs("theo", { type: "joinClaim", claimId: crypto.randomUUID() }).catch((e) => e.message);
    expect(real).toBe(fake);
    await expect(doAs("theo", { type: "claim", itemId: lamp.id, status: "committed" })).rejects.toThrow(/for you/);
  });

  it("lets an owner remove a claimed wish without learning anything, and tells the giver", async () => {
    await wish("theo", ["theo"], "Kettle");
    const kettle = (await item("theo", "Kettle"))!;
    await doAs("pat", { type: "claim", itemId: kettle.id, status: "purchased" });
    const after = await doAs("theo", { type: "removeItem", itemId: kettle.id });
    expect(after.items).toEqual([]);
    expect((await item("pat", "Kettle"))!.withdrawn).toBe(true);
  });

  it("doesn't let families see each other", async () => {
    await wish("theo", ["theo"], "Private thing");
    const thing = (await item("theo", "Private thing"))!;
    const other = await createFamily({ family: "Strangers", you: "Sam", pin: "1357", others: [] });
    const sam = (await whoIs(other.token))!;
    expect((await readState(sam)).items).toEqual([]);
    await expect(act(sam, Action.parse({ type: "claim", itemId: thing.id, status: "committed" }))).rejects.toThrow(/not here/);
    await expect(act(sam, Action.parse({ type: "say", kind: "dm", memberIds: [sam.id, id("theo")], body: "hi" }))).rejects.toThrow(/isn't in the family/);
  });
});

describe("going in together", () => {
  beforeEach(async () => {
    await wish("theo", ["theo"], "Tent");
  });

  it("stops a second buyer, unless they mean it", async () => {
    const tent = (await item("juno", "Tent"))!;
    const results = await Promise.allSettled([
      doAs("juno", { type: "claim", itemId: tent.id, status: "committed" }),
      doAs("pat", { type: "claim", itemId: tent.id, status: "committed" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await doAs("olive", { type: "claim", itemId: tent.id, status: "committed", from: us(), alongside: true });
    expect((await item("juno", "Tent"))!.claims).toHaveLength(2);
  });

  it("invites, accepts and declines", async () => {
    const tent = (await item("juno", "Tent"))!;
    await doAs("olive", { type: "claim", itemId: tent.id, status: "committed" });
    const claimId = (await claimOf("olive", "Tent")).id;
    await doAs("olive", { type: "invite", claimId, memberId: id("juno") });
    await doAs("olive", { type: "invite", claimId, memberId: id("pat") });
    await doAs("olive", { type: "invite", claimId, memberId: id("max") });
    await expect(doAs("olive", { type: "invite", claimId, memberId: id("theo") })).rejects.toThrow(/for Theo/);
    await expect(doAs("juno", { type: "editClaim", claimId, status: "purchased" })).rejects.toThrow(/Only the people/);
    await doAs("juno", { type: "answerInvite", claimId, yes: true });
    await doAs("pat", { type: "answerInvite", claimId, yes: false });
    const givers = (await claimOf("robin", "Tent")).givers;
    expect(givers.every((g) => g.state === "in")).toBe(true);
    expect(givers.map((g) => g.memberId).sort()).toEqual([id("olive"), id("max"), id("juno")].sort());
  });

  it("only lets people join when it's open, and frees the gift when the last one leaves", async () => {
    const tent = (await item("juno", "Tent"))!;
    await doAs("juno", { type: "claim", itemId: tent.id, status: "committed" });
    const claimId = (await claimOf("juno", "Tent")).id;
    await expect(doAs("olive", { type: "joinClaim", claimId, from: us() })).rejects.toThrow(/not looking/);
    await doAs("juno", { type: "editClaim", claimId, openToJoin: true });
    await doAs("olive", { type: "joinClaim", claimId, from: us() });
    expect((await claimOf("pat", "Tent")).givers).toHaveLength(3);
    await doAs("juno", { type: "leaveClaim", claimId });
    await doAs("max", { type: "leaveClaim", claimId, memberIds: us() });
    expect((await item("pat", "Tent"))!.claims).toEqual([]);
  });

  it("won't turn a giver into a recipient", async () => {
    const tent = (await item("juno", "Tent"))!;
    await doAs("juno", { type: "claim", itemId: tent.id, status: "committed" });
    const edit = { type: "editItem" as const, itemId: tent.id, title: "Tent", url: null, price: null, notes: "", favorite: false };
    await expect(doAs("pat", { ...edit, recipients: [id("theo"), id("juno")] })).rejects.toThrow(/in on giving/);
    // The owner gets no such hint; the recipients just don't change.
    const seen = await doAs("theo", { ...edit, recipients: [id("theo"), id("juno")] });
    expect(seen.items[0].recipients).toEqual([id("theo")]);
  });
});

describe("the store", () => {
  it("hands a bought gift over and remembers who paid", async () => {
    await wish("theo", ["theo"], "Flannel");
    await doAs("pat", { type: "claim", itemId: (await item("pat", "Flannel"))!.id, status: "purchased" });
    const claimId = (await claimOf("pat", "Flannel")).id;
    await doAs("pat", { type: "editClaim", claimId, inStore: true });

    await expect(doAs("theo", { type: "takeFromStore", claimId })).rejects.toThrow(/not here/);
    await doAs("olive", { type: "takeFromStore", claimId, from: us() });
    await expect(doAs("juno", { type: "takeFromStore", claimId })).rejects.toThrow(/Too late/);

    const c = await claimOf("juno", "Flannel");
    expect(c).toMatchObject({ status: "purchased", inStore: false, boughtBy: id("pat") });
    expect(c.givers.map((g) => g.memberId).sort()).toEqual([id("olive"), id("max")].sort());

    // Pat isn't giving it any more, but can still say what it cost and be paid back, and only that.
    await expect(doAs("pat", { type: "editClaim", claimId, status: "thinking" })).rejects.toThrow(/Only the people/);
    await doAs("pat", { type: "editClaim", claimId, paid: 48.5 });
    expect(balances(await see("pat"))).toMatchObject([{ ids: expect.arrayContaining([id("olive"), id("max")]), net: 48.5 }]);
    expect(balances(await see("max"))).toMatchObject([{ net: -48.5 }]);
    await doAs("pat", { type: "settleUp", claimIds: [claimId], withId: id("max"), on: true });
    expect((await claimOf("olive", "Flannel")).givers.every((g) => g.settled)).toBe(true);
  });
});

describe("talking", () => {
  it("keeps a sans room from the people it leaves out", async () => {
    const sans = { kind: "sans" as const, memberIds: [id("pat"), id("robin")] };
    await doAs("theo", { type: "say", ...sans, body: "What about a trip?" });
    expect((await see("juno")).rooms).toMatchObject([{ unread: 1, last: { body: "What about a trip?" } }]);
    expect((await see("pat")).rooms).toEqual([]);
    await expect(readMessages(who.pat, "sans", sans.memberIds)).rejects.toThrow(/isn't for you/);
    await expect(doAs("robin", { type: "say", ...sans, body: "hi" })).rejects.toThrow(/isn't for you/);
    // Order of ids doesn't matter: it's the same room.
    const msgs = await readMessages(who.juno, "sans", [...sans.memberIds].reverse());
    expect(msgs).toHaveLength(1);
    await doAs("juno", { type: "markRead", ...sans, lastId: msgs[0].id });
    expect((await see("juno")).rooms[0].unread).toBe(0);
  });

  it("keeps direct messages between the people in them", async () => {
    const dm = { kind: "dm" as const, memberIds: [id("olive"), id("juno")] };
    await doAs("olive", { type: "say", ...dm, body: "Go in on the tent?" });
    expect((await see("max")).rooms).toEqual([]);
    await expect(readMessages(who.max, "dm", dm.memberIds)).rejects.toThrow(/isn't for you/);
    expect(await readMessages(who.juno, "dm", dm.memberIds)).toHaveLength(1);
  });

  it("refuses to attach a gift where its recipient would read it", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", recipients: [id("pat"), id("robin")], items: [{ title: "Trip" }] });
    const itemId = (await item("olive", "Trip"))!.id;
    await expect(doAs("olive", { type: "say", kind: "sans", memberIds: [id("pat")], body: "this?", itemId })).rejects.toThrow(/Robin can read/);
    await doAs("olive", { type: "say", kind: "sans", memberIds: [id("pat"), id("robin")], body: "this?", itemId });
  });
});

describe("getting in", () => {
  it("works from the link alone until someone sets a PIN", async () => {
    expect((await lookupInvite(code))!.people).toHaveLength(6);
    expect(await lookupInvite("nope")).toBeNull();
    await enterAs(code, { memberId: id("pat") });
    await doAs("pat", { type: "setPin", pin: "4821" });
    await expect(enterAs(code, { memberId: id("pat") })).rejects.toThrow(/set a PIN/);
    const { token } = await enterAs(code, { memberId: id("pat"), pin: "4821" });
    expect(await whoIs(token)).toMatchObject(who.pat);
  });

  it("locks after repeated wrong PINs, and the organizer can clear one", async () => {
    await doAs("pat", { type: "setPin", pin: "4821" });
    for (let i = 0; i < 5; i++) await expect(enterAs(code, { memberId: id("pat"), pin: "0000" })).rejects.toThrow(/not the PIN/);
    await expect(enterAs(code, { memberId: id("pat"), pin: "4821" })).rejects.toThrow(/Too many/);
    await expect(doAs("theo", { type: "clearPin", memberId: id("pat") })).rejects.toThrow(/organizer/);
    await doAs("olive", { type: "clearPin", memberId: id("pat") });
    await enterAs(code, { memberId: id("pat") });
  });

  it("kills the old link and a removed person's session", async () => {
    const { token } = await enterAs(code, { memberId: id("juno") });
    await doAs("olive", { type: "removeMember", memberId: id("juno") });
    expect(await whoIs(token)).toBeNull();
    await doAs("olive", { type: "newInvite" });
    expect(await lookupInvite(code)).toBeNull();
  });

  it("asks for the setup code when the site has one", async () => {
    process.env.SETUP_CODE = "open sesame";
    await expect(createFamily({ family: "X", you: "Y", pin: "1357", others: [] })).rejects.toThrow(/setup code/);
    await createFamily({ family: "X", you: "Y", pin: "1357", others: [], setupCode: "open sesame" });
    delete process.env.SETUP_CODE;
  });

  it("only stores links that are links", () => {
    const bad = { type: "addItems", kind: "wish", recipients: [crypto.randomUUID()], items: [{ title: "x", url: "javascript:alert(1)" }] };
    expect(Action.safeParse(bad).success).toBe(false);
  });
});

describe("settings", () => {
  it("asks organizers for a PIN whatever the family does", async () => {
    await expect(doAs("olive", { type: "setPin", pin: null })).rejects.toThrow(/Organizers need/);
    await doAs("olive", { type: "setOrganizer", memberId: id("pat"), on: true });
    await expect(doAs("pat", { type: "addMember", name: "Kit" })).rejects.toThrow(/Set a PIN first/);
    await doAs("pat", { type: "setPin", pin: "4821" });
    await doAs("pat", { type: "addMember", name: "Kit" });
    await expect(doAs("theo", { type: "requirePins", on: true })).rejects.toThrow(/organizer/);
    await expect(doAs("theo", { type: "setOrganizer", memberId: id("theo"), on: true })).rejects.toThrow(/organizer/);
  });

  it("can ask it of everyone", async () => {
    await wish("theo", ["theo"], "Before");
    await doAs("olive", { type: "requirePins", on: true });
    expect((await see("theo")).family.pinsRequired).toBe(true);
    await expect(wish("theo", ["theo"], "After")).rejects.toThrow(/Set a PIN first/);
    await doAs("theo", { type: "setPin", pin: "2222" });
    await wish("theo", ["theo"], "After");
    await expect(doAs("theo", { type: "setPin", pin: null })).rejects.toThrow(/Everyone here/);
  });

  it("always leaves someone in charge", async () => {
    await expect(doAs("olive", { type: "setOrganizer", memberId: id("olive"), on: false })).rejects.toThrow(/has to be/);
    await doAs("olive", { type: "setOrganizer", memberId: id("pat"), on: true });
    await doAs("olive", { type: "setOrganizer", memberId: id("olive"), on: false });
    await expect(doAs("olive", { type: "newInvite" })).rejects.toThrow(/organizer/);
  });

  it("puts out whoever was already in as them, when a PIN is set or cleared", async () => {
    const enter = async (pin?: string) => (await enterAs(code, { memberId: id("theo"), pin })).token;
    const [mine, peeker] = [await enter(), await enter()];
    await act((await whoIs(mine))!, { type: "setPin", pin: "2222" });
    expect(await whoIs(mine)).not.toBeNull();
    expect(await whoIs(peeker)).toBeNull();
    await doAs("olive", { type: "clearPin", memberId: id("theo") });
    expect(await whoIs(mine)).toBeNull();
  });
});

describe("notifications", () => {
  const caught = async (n: Name, a: ActionInput) => {
    let got: Notice[] = [];
    await act(who[n], Action.parse(a), (x) => { got = x; });
    return got;
  };

  it("reaches the right people without giving anything away", async () => {
    await wish("theo", ["theo"], "SECRETGIFT");
    const gift = (await item("juno", "SECRETGIFT"))!;
    const all: Notice[] = [];
    const go = async (n: Name, a: ActionInput) => { const g = await caught(n, a); all.push(...g); return g.flatMap((x) => x.to).sort(); };

    expect(await go("juno", { type: "claim", itemId: gift.id, status: "purchased" })).toEqual([]);
    const claimId = (await claimOf("juno", "SECRETGIFT")).id;
    expect(await go("juno", { type: "invite", claimId, memberId: id("pat") })).toEqual([id("pat")]);
    expect(await go("pat", { type: "answerInvite", claimId, yes: false })).toEqual([id("juno")]);
    expect(await go("juno", { type: "editClaim", claimId, inStore: true })).toEqual([id("olive"), id("max"), id("pat"), id("robin")].sort());
    expect(await go("juno", { type: "editClaim", claimId, note: "SECRETTEXT" })).toEqual([]);
    expect(await go("olive", { type: "takeFromStore", claimId, from: us() })).toEqual([id("juno")]);
    expect(await go("olive", { type: "say", kind: "sans", memberIds: [id("theo")], body: "SECRETTEXT", itemId: gift.id })).toEqual([id("max"), id("juno"), id("pat"), id("robin")].sort());
    expect(await go("olive", { type: "say", kind: "dm", memberIds: [id("olive"), id("juno")], body: "SECRETTEXT" })).toEqual([id("juno")]);
    expect(await go("theo", { type: "removeItem", itemId: gift.id })).toEqual([id("olive"), id("max")].sort());

    expect(all.flatMap((n) => n.to)).not.toContain(id("theo"));
    expect(JSON.stringify(all)).not.toMatch(/SECRET/);
  });

  it("keeps a private idea in the store private", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", audience: "unit", unitId: couple, recipients: [id("theo")], items: [{ title: "Socks" }], claim: { status: "purchased" } });
    const got = await caught("olive", { type: "editClaim", claimId: (await claimOf("olive", "Socks")).id, inStore: true });
    expect(got.flatMap((n) => n.to)).toEqual([id("max")]);
  });

  it("says nothing about a change that didn't happen", async () => {
    await expect(caught("theo", { type: "say", kind: "sans", memberIds: [id("theo")], body: "hi" })).rejects.toThrow();
  });

  it("stops with the session, and forgets dead devices", async () => {
    const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}-${id("pat")}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
    const phone = (await enterAs(code, { memberId: id("pat") })).token;
    const laptop = (await enterAs(code, { memberId: id("pat") })).token;
    await subscribe(phone, sub("phone"));
    await subscribe(laptop, sub("laptop"));
    const sent: string[] = [];
    const send = (async (s: { endpoint: string }) => {
      sent.push(s.endpoint.includes("phone") ? "phone" : "laptop");
      if (s.endpoint.includes("laptop")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    }) as never;
    const ping = () => deliver([{ to: [id("pat")], title: "t", body: "b", url: "/" }], "https://x.example", send);
    await ping();
    expect(sent.sort()).toEqual(["laptop", "phone"]);
    await ping();
    expect(sent.at(-1)).toBe("phone");
    expect(sent).toHaveLength(3);
    // The same phone, now signed in as someone else: Pat's news must not follow.
    await subscribe((await enterAs(code, { memberId: id("theo") })).token, sub("phone"));
    await ping();
    expect(sent).toHaveLength(3);
    await subscribe(phone, sub("phone"));
    await endSession(phone);
    await ping();
    expect(sent).toHaveLength(3);
  });

  it("only talks to real push services", () => {
    const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
    for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x"]) expect(Subscription.safeParse({ endpoint, keys }).success, endpoint).toBe(false);
    for (const endpoint of ["https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/x", "https://wns2-par02p.notify.windows.com/x"]) expect(Subscription.safeParse({ endpoint, keys }).success, endpoint).toBe(true);
  });
});

describe("pictures and notes", () => {
  const pic = "https://cdn.example/tent.jpg";
  const add = (more: object) => doAs("theo", { type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "Tent", url: "https://shop.example/tent", ...more }] });
  const looks: string[] = [];
  const look = async (url: string) => { looks.push(url); return { title: null, price: null, image: pic }; };
  const fill = () => fillPictures(who.theo.familyId, look);
  beforeEach(() => { looks.length = 0; });

  it("looks each link up once, and shows everyone the picture", async () => {
    await add({});
    const before = (await see("theo")).rev;
    await Promise.all([fill(), fill()]);
    await fill();
    expect(looks).toEqual(["https://shop.example/tent"]);
    expect((await item("theo", "Tent"))!.image).toBe(pic);
    expect((await see("juno")).rev).toBeGreaterThan(before);
  });

  it("respects a picture someone picked or removed, until the link changes", async () => {
    await add({ image: null });
    await fill();
    expect(looks).toEqual([]);
    const t = (await item("theo", "Tent"))!;
    const edit = { type: "editItem", itemId: t.id, title: "Tent", price: null, notes: "", favorite: false } as const;
    await doAs("theo", { ...edit, url: t.url!, image: "https://cdn.example/mine.jpg" });
    await doAs("theo", { ...edit, url: t.url!, notes: "Green" });
    await fill();
    expect((await item("theo", "Tent"))!.image).toBe("https://cdn.example/mine.jpg");
    await doAs("theo", { ...edit, url: "https://shop.example/other" });
    expect((await item("theo", "Tent"))!.image).toBeNull();
    await fill();
    expect((await item("theo", "Tent"))!.image).toBe(pic);
  });

  it("only takes secure web addresses for pictures", async () => {
    for (const image of ["http://cdn.example/a.jpg", "javascript:alert(1)", "https://x.example/a\"onerror="])
      expect(() => Action.parse({ type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "A", image }] })).toThrow();
  });

  it("saves wishlist notes without touching anything else", async () => {
    const me = () => see("juno").then((s) => s.members.find((m) => m.id === id("theo"))!);
    const before = await me();
    await doAs("theo", { type: "editNotes", memberId: id("theo"), about: "No more mugs" });
    expect(await me()).toEqual({ ...before, about: "No more mugs" });
  });
});

describe("giving on your own", () => {
  const secret = (audience: "me" | "unit", from = us()) =>
    doAs("olive", { type: "addItems", kind: "idea", audience, unitId: couple, recipients: [id("theo")], items: [{ title: "Poster" }], claim: { status: "committed", from } });

  it("keeps a just-me idea from everyone, partner included", async () => {
    await secret("me");
    expect((await claimOf("olive", "Poster")).givers.map((g) => g.memberId)).toEqual([id("olive")]);
    for (const n of ["max", "juno", "theo", "pat"] as const) expect(await item(n, "Poster"), n).toBeUndefined();
    const itemId = (await item("olive", "Poster"))!.id;
    await expect(doAs("max", { type: "claim", itemId, status: "thinking" })).rejects.toThrow(/not here/);
  });

  it("opens it up again to whoever they bring in or share it with", async () => {
    await secret("me");
    const c = await claimOf("olive", "Poster");
    await doAs("olive", { type: "invite", claimId: c.id, memberId: id("juno") });
    expect(await item("juno", "Poster")).toBeDefined();
    expect(await item("max", "Poster")).toBeUndefined();
    await doAs("olive", { type: "editItem", itemId: (await item("olive", "Poster"))!.id, title: "Poster", url: null, price: null, notes: "", favorite: false, audience: "unit", unitId: couple });
    expect(await item("max", "Poster")).toBeDefined();
    expect(await item("pat", "Poster")).toBeUndefined();
  });

  it("won't let a partner make someone else's idea private", async () => {
    await secret("unit", [id("olive")]);
    const edit = { type: "editItem", itemId: (await item("max", "Poster"))!.id, title: "Poster", url: null, price: null, notes: "", favorite: false } as const;
    await expect(doAs("max", { ...edit, audience: "me" })).rejects.toThrow(/Only Olive/);
  });

  it("can think, join and take from the store without signing up a partner", async () => {
    await wish("theo", ["theo"], "Tent");
    const itemId = (await item("olive", "Tent"))!.id;
    await doAs("juno", { type: "claim", itemId, status: "thinking" });
    const c = await claimOf("juno", "Tent");
    await doAs("juno", { type: "editClaim", claimId: c.id, openToJoin: true });
    await doAs("olive", { type: "joinClaim", claimId: c.id });
    expect((await claimOf("max", "Tent")).givers.map((g) => g.memberId).sort()).toEqual([id("juno"), id("olive")].sort());
    await doAs("juno", { type: "editClaim", claimId: c.id, inStore: true });
    await doAs("max", { type: "takeFromStore", claimId: c.id });
    expect((await claimOf("max", "Tent")).givers.map((g) => g.memberId)).toEqual([id("max")]);
  });
});

describe("several groups", () => {
  const siblings = () => [id("olive"), id("juno"), id("theo")];
  const idea = (title: string, more: object) => doAs("olive", { type: "addItems", kind: "idea", recipients: [id("pat")], items: [{ title }], ...more });
  const givers = async (n: Name, title: string) => (await claimOf(n, title)).givers.map((g) => g.memberId).sort();
  let sibs: string;
  beforeEach(async () => {
    await doAs("juno", { type: "saveUnit", unitId: null, name: "Siblings", household: false, memberIds: siblings() });
    sibs = await unit("juno", "Siblings");
  });

  it("lets you be in several, but only one household", async () => {
    expect((await see("olive")).units.filter((u) => u.memberIds.includes(id("olive"))).map((u) => u.name)).toEqual(["Olive & Max", "Siblings"]);
    await expect(doAs("olive", { type: "saveUnit", unitId: sibs, name: "Siblings", household: true, memberIds: siblings() })).rejects.toThrow(/Olive is already in another household/);
    await expect(doAs("max", { type: "saveUnit", unitId: sibs, name: "Siblings", household: false, memberIds: [...siblings(), id("max")] })).rejects.toThrow(/Only an organizer/);
    await expect(doAs("max", { type: "removeUnit", unitId: sibs })).rejects.toThrow(/Only an organizer/);
  });

  it("shares a private idea with the group it was meant for, and not the other one", async () => {
    await idea("For siblings", { audience: "unit", unitId: sibs, claim: { status: "committed", from: [...siblings(), id("max")] } });
    await idea("For us", { audience: "unit", unitId: couple });
    expect(await givers("juno", "For siblings")).toEqual(siblings().sort());
    expect(await item("theo", "For siblings")).toBeDefined();
    for (const n of ["max", "pat", "robin"] as const) expect(await item(n, "For siblings"), n).toBeUndefined();
    expect(await item("max", "For us")).toBeDefined();
    for (const n of ["juno", "theo", "pat"] as const) expect(await item(n, "For us"), n).toBeUndefined();
    await expect(doAs("max", { type: "addItems", kind: "idea", audience: "unit", unitId: sibs, recipients: [id("pat")], items: [{ title: "Nosy" }] })).rejects.toThrow(/your own groups/);
  });

  it("goes back to being private when the group is gone, or whoever added it leaves", async () => {
    await idea("Secret", { audience: "unit", unitId: sibs });
    await doAs("olive", { type: "saveUnit", unitId: sibs, name: "Siblings", household: false, memberIds: [id("juno"), id("theo")] });
    expect(await item("juno", "Secret")).toBeUndefined();
    await doAs("olive", { type: "removeUnit", unitId: sibs });
    expect(await item("olive", "Secret")).toBeDefined();
    expect(await item("juno", "Secret")).toBeUndefined();
  });

  it("claims as the group, tells them, and still treats their money and gifts as their own", async () => {
    await wish("pat", ["pat"], "Kettle");
    let got: Notice[] = [];
    await act(who.olive, Action.parse({ type: "claim", itemId: (await item("olive", "Kettle"))!.id, status: "purchased", from: siblings() }), (n) => { got = n; });
    expect(got.flatMap((n) => n.to).sort()).toEqual([id("juno"), id("theo")].sort());
    expect(JSON.stringify(got)).not.toContain("Kettle");
    const c = await claimOf("juno", "Kettle");
    expect(await givers("juno", "Kettle")).toEqual(siblings().sort());
    // Juno can bow out, but can't take the others off or go back on it for them.
    await expect(doAs("juno", { type: "leaveClaim", claimId: c.id, memberIds: siblings() })).rejects.toThrow(/can take themselves off/);
    await doAs("juno", { type: "leaveClaim", claimId: c.id });
    expect(await givers("max", "Kettle")).toEqual([id("olive"), id("theo")].sort());
    await expect(doAs("max", { type: "leaveClaim", claimId: c.id })).rejects.toThrow(/Only the people/);
    // It was a sibling thing, so taking the gift off the list isn't up to Theo.
    await idea("Trip", { claim: { status: "committed", from: siblings() } });
    await expect(doAs("theo", { type: "removeItem", itemId: (await item("theo", "Trip"))!.id })).rejects.toThrow(/Only whoever added/);
    await expect(doAs("olive", { type: "removeItem", itemId: (await item("olive", "Trip"))!.id })).rejects.toThrow(/Someone else is in/);
  });

  it("still asks before adding just one of them", async () => {
    await idea("Trip", { claim: { status: "committed" } });
    const c = await claimOf("olive", "Trip");
    await doAs("olive", { type: "invite", claimId: c.id, memberId: id("juno") });
    await doAs("olive", { type: "invite", claimId: c.id, memberId: id("max") });
    expect(Object.fromEntries((await claimOf("olive", "Trip")).givers.map((g) => [g.memberId, g.state]))).toEqual({ [id("olive")]: "in", [id("juno")]: "invited", [id("max")]: "in" });
    // Having said yes, it's Juno's own decision to leave.
    await doAs("juno", { type: "answerInvite", claimId: c.id, yes: true });
    await expect(doAs("olive", { type: "leaveClaim", claimId: c.id, memberIds: [id("juno")] })).rejects.toThrow(/Only Juno/);
  });
});

describe("claiming for someone else", () => {
  let itemId: string;
  beforeEach(async () => {
    await wish("theo", ["theo"], "Tent");
    itemId = (await item("olive", "Tent"))!.id;
  });

  it("puts it under their name, and lets either of them run it", async () => {
    await doAs("olive", { type: "claim", itemId, status: "purchased", from: [id("pat")] });
    const c = await claimOf("juno", "Tent");
    expect(c).toMatchObject({ boughtBy: id("pat"), givers: [{ memberId: id("pat"), state: "in", invitedBy: id("olive") }] });
    expect((await item("theo", "Tent"))!.claims).toBeNull();
    await doAs("olive", { type: "editClaim", claimId: c.id, status: "committed" });
    await doAs("olive", { type: "editClaim", claimId: c.id, status: "purchased" });
    expect((await claimOf("juno", "Tent")).boughtBy).toBe(id("pat"));
    await expect(doAs("juno", { type: "editClaim", claimId: c.id, status: "given" })).rejects.toThrow(/Only the people/);
    await doAs("pat", { type: "editClaim", claimId: c.id, note: "Got it" });
    await doAs("olive", { type: "leaveClaim", claimId: c.id, memberIds: [id("pat")] });
    expect((await item("pat", "Tent"))!.claims).toEqual([]);
  });

  it("can't put the recipient, a stranger or the same person twice down for it", async () => {
    await expect(doAs("olive", { type: "claim", itemId, status: "committed", from: [id("theo")] })).rejects.toThrow(/Pick who/);
    await expect(doAs("olive", { type: "claim", itemId, status: "committed", from: [crypto.randomUUID()] })).rejects.toThrow(/isn't in the family/);
    await doAs("olive", { type: "claim", itemId, status: "thinking", from: [id("pat")] });
    await expect(doAs("juno", { type: "claim", itemId, status: "committed", from: [id("pat")] })).rejects.toThrow(/Pat is already down/);
  });
});

describe("how a gift gets there", () => {
  it("is in person unless someone says otherwise, and never shows to its owner", async () => {
    await wish("theo", ["theo"], "Tent");
    await doAs("olive", { type: "claim", itemId: (await item("olive", "Tent"))!.id, status: "committed" });
    const c = await claimOf("olive", "Tent");
    expect(c.delivery).toBe("wrap");
    for (const delivery of ["ship", "printout", "wrap"] as const) {
      await doAs("olive", { type: "editClaim", claimId: c.id, delivery });
      expect((await claimOf("juno", "Tent")).delivery).toBe(delivery);
      expect((await item("theo", "Tent"))!.claims).toBeNull();
    }
  });

  it("can be set to ship ahead from the start", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", recipients: [id("theo")], items: [{ title: "Poster" }], claim: { status: "committed", delivery: "ship" } });
    expect((await claimOf("juno", "Poster")).delivery).toBe("ship");
  });
});

describe("options and gift cards", () => {
  const slippers = (pick: "one" | "any") => doAs("theo", { type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "Slippers", pick, options: [{ title: "Wool", price: 40 }, { title: "Fleece", price: 30, url: "https://shop.example/c" }] }] });
  const opt = async (n: Name, title: string) => (await item(n, "Slippers"))!.options.find((o) => o.title === title)!.id;
  const take = async (n: Name, titles: string[], more: { status?: "thinking" | "committed"; alongside?: boolean } = {}) =>
    doAs(n, { type: "claim", itemId: (await item(n, "Slippers"))!.id, status: "committed", optionIds: await Promise.all(titles.map((t) => opt(n, t))), ...more });
  const edit = async (n: Name, options: { id?: string; title: string }[]) =>
    doAs(n, { type: "editItem", itemId: (await item(n, "Slippers"))!.id, title: "Slippers", url: null, price: null, notes: "", favorite: false, options });

  it("either-or: one buyer covers it, and nobody can tell the owner which", async () => {
    await slippers("one");
    const before = await item("theo", "Slippers");
    await expect(take("juno", ["Wool", "Fleece"])).rejects.toThrow(/just one/);
    await take("juno", ["Wool"]);
    await expect(take("pat", ["Fleece"])).rejects.toThrow(/already has/);
    await take("pat", ["Wool"], { status: "thinking" });
    expect(await item("theo", "Slippers")).toEqual(before);
  });

  it("one or more: the other option stays up for grabs, but not the same one twice", async () => {
    await slippers("any");
    await take("juno", ["Wool"]);
    expect(isTaken((await item("pat", "Slippers"))!)).toBe(false);
    await expect(take("pat", ["Wool"])).rejects.toThrow(/Juno already has Wool/);
    await take("pat", ["Fleece"]);
    expect(isTaken((await item("olive", "Slippers"))!)).toBe(true);
    await expect(take("olive", [])).rejects.toThrow(/already has/);
    const junos = (await item("juno", "Slippers"))!.claims![0];
    await expect(doAs("juno", { type: "editClaim", claimId: junos.id, optionIds: [await opt("juno", "Fleece")] })).rejects.toThrow(/Pat already has Fleece/);
  });

  it("keeps room for someone who hasn't decided which", async () => {
    await slippers("any");
    await take("juno", []);
    await take("pat", ["Wool"]);
    await expect(take("olive", ["Fleece"])).rejects.toThrow(/already has/);
  });

  it("removing an option someone picked tells them and not the owner", async () => {
    await slippers("any");
    await take("juno", ["Wool"]);
    const [wool, fleece] = (await item("theo", "Slippers"))!.options;
    await edit("theo", [{ id: fleece.id, title: "Fleece, size 10" }, { title: "Cork" }]);
    expect((await item("theo", "Slippers"))!.options.map((o) => o.title)).toEqual(["Fleece, size 10", "Cork"]);
    const seen = (await item("juno", "Slippers"))!;
    expect(seen.options.find((o) => o.id === wool.id)).toMatchObject({ title: "Wool", withdrawn: true });
    expect(giftName(seen, seen.claims![0])).toBe("Slippers: Wool");
    // It can't be picked afresh, and one nobody wanted goes away completely.
    await expect(doAs("pat", { type: "claim", itemId: seen.id, status: "committed", optionIds: [wool.id] })).rejects.toThrow(/isn't on the list/);
    await edit("theo", [{ id: fleece.id, title: "Fleece" }]);
    expect((await item("juno", "Slippers"))!.options.map((o) => o.title).sort()).toEqual(["Fleece", "Wool"]);
  });

  it("only takes options from the same gift, and leaves them alone when not mentioned", async () => {
    await slippers("one");
    await wish("theo", ["theo"], "Rug");
    const rug = (await item("juno", "Rug"))!;
    await expect(doAs("juno", { type: "claim", itemId: rug.id, status: "committed", optionIds: [await opt("juno", "Wool")] })).rejects.toThrow(/isn't on the list/);
    await doAs("theo", { type: "editItem", itemId: (await item("theo", "Slippers"))!.id, title: "Slippers", url: null, price: null, notes: "new", favorite: false });
    expect((await item("theo", "Slippers"))!).toMatchObject({ notes: "new", pick: "one", options: [{ title: "Wool" }, { title: "Fleece" }] });
  });

  it("looks up a picture for each option", async () => {
    await slippers("one");
    await fillPictures(who.theo.familyId, async () => ({ title: null, price: null, image: "https://cdn.example/c.jpg" }));
    expect((await item("juno", "Slippers"))!.options.map((o) => o.image)).toEqual([null, "https://cdn.example/c.jpg"]);
  });

  it("lets several people give a gift card, each with their own amount", async () => {
    await doAs("theo", { type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "Bookshop", isCard: true }] });
    const itemId = (await item("juno", "Bookshop"))!.id;
    await doAs("juno", { type: "claim", itemId, status: "committed", amount: 25 });
    await doAs("pat", { type: "claim", itemId, status: "purchased", from: [id("pat"), id("robin")], amount: 40 });
    const card = (await item("olive", "Bookshop"))!;
    expect(isTaken(card)).toBe(false);
    expect(giftName(card)).toBe("Bookshop gift card");
    expect(card.claims!.map((c) => cost(card, c))).toEqual([25, 40]);
    expect((await item("theo", "Bookshop"))!.claims).toBeNull();
  });
});

describe("removing and putting back", () => {
  const remove = async (n: Name, title: string) => { const i = (await item(n, title))!; await doAs(n, { type: "removeItem", itemId: i.id }); return i.id; };
  const restore = (n: Name, itemId: string) => doAs(n, { type: "restoreItem", itemId });

  it("gives an owner their gift back, claims and all, and looks the same either way", async () => {
    await wish("theo", ["theo"], "Kettle");
    await wish("theo", ["theo"], "Lamp");
    await doAs("pat", { type: "claim", itemId: (await item("pat", "Kettle"))!.id, status: "purchased" });
    const kettle = await remove("theo", "Kettle");
    const lamp = await remove("theo", "Lamp");
    const shape = (r: object) => Object.keys(r).sort().join();
    const { removed, items } = await see("theo");
    expect(items).toEqual([]);
    expect(removed.map((r) => r.title).sort()).toEqual(["Kettle", "Lamp"]);
    expect(shape(removed[0])).toBe(shape(removed[1]));
    expect((await item("pat", "Kettle"))).toMatchObject({ withdrawn: true, canRestore: false });
    expect(await item("pat", "Lamp")).toBeUndefined();
    expect((await see("pat")).removed).toEqual([]);
    await expect(restore("pat", kettle)).rejects.toThrow(/not here/);
    await expect(restore("juno", lamp)).rejects.toThrow(/not here/);
    await restore("theo", kettle);
    await restore("theo", lamp);
    await restore("theo", lamp);
    expect((await see("theo")).removed).toEqual([]);
    expect((await item("pat", "Kettle"))).toMatchObject({ withdrawn: false, claims: [{ status: "purchased" }] });
  });

  it("goes away completely when only the remover's household was getting it", async () => {
    await wish("olive", ["theo"], "Mug");
    await doAs("olive", { type: "claim", itemId: (await item("olive", "Mug"))!.id, status: "committed", from: us() });
    const mug = await remove("olive", "Mug");
    for (const n of ["olive", "max", "juno", "theo"] as const) expect(await item(n, "Mug"), n).toBeUndefined();
    await restore("olive", mug);
    expect((await claimOf("max", "Mug")).givers).toHaveLength(2);
  });

  it("stays up, marked, when someone else is getting it", async () => {
    await wish("olive", ["theo"], "Mug");
    await doAs("juno", { type: "claim", itemId: (await item("juno", "Mug"))!.id, status: "committed" });
    await remove("olive", "Mug");
    expect(await item("juno", "Mug")).toMatchObject({ withdrawn: true, canRestore: false });
    expect(await item("olive", "Mug")).toMatchObject({ withdrawn: true, canRestore: true });
  });

  it("still tells an owner's own partner that their gift came off the list", async () => {
    await wish("max", ["max"], "Watch");
    await doAs("olive", { type: "claim", itemId: (await item("olive", "Watch"))!.id, status: "purchased" });
    await remove("max", "Watch");
    expect(await item("olive", "Watch")).toMatchObject({ withdrawn: true, canRestore: false });
  });

  it("keeps a removed surprise a secret, and lets its maker bring it back", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", recipients: [id("theo")], items: [{ title: "Trip" }], claim: { status: "committed", from: us() } });
    const trip = await remove("olive", "Trip");
    for (const n of ["olive", "max", "juno"] as const) expect(await item(n, "Trip"), n).toBeUndefined();
    expect((await see("theo")).removed).toEqual([]);
    await expect(restore("theo", trip)).rejects.toThrow(/not here/);
    await restore("olive", trip);
    expect((await claimOf("max", "Trip")).status).toBe("committed");
  });

  it("is final after 30 days, whether or not someone was getting it", async () => {
    await wish("theo", ["theo"], "Kettle");
    await wish("theo", ["theo"], "Lamp");
    await wish("theo", ["theo"], "Sock");
    await doAs("pat", { type: "claim", itemId: (await item("pat", "Kettle"))!.id, status: "purchased" });
    const old = [await remove("theo", "Kettle"), await remove("theo", "Lamp")];
    await db()`update wishlist.items set withdrawn_at = now() - interval '31 days' where id = any(${old}::uuid[])`;
    expect((await see("theo")).removed).toEqual([]);
    for (const i of old) await expect(restore("theo", i)).rejects.toThrow(/not here/);
    await remove("theo", "Sock");
    expect((await db()`select id from wishlist.items where id = any(${old}::uuid[])`).map((r) => r.id)).toEqual([old[0]]);
  });
});

describe("pictures people add", () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
  const send = (n: Name, body: Buffer) => saveUpload(who[n], new Request("http://x.example/", { method: "POST", body: new Uint8Array(body) }));
  const use = (n: Name, image: string) => doAs(n, { type: "addItems", kind: "wish", recipients: [id(n)], items: [{ title: "Vase", image }] });

  it("keeps them within the family", async () => {
    const image = await send("theo", jpeg);
    await use("theo", image);
    expect((await item("juno", "Vase"))!.image).toBe(image);
    const key = image.split("/").pop()!;
    expect(await readUpload(who.juno, key)).toMatchObject({ type: "image/jpeg", data: jpeg });
    const sam = (await whoIs((await createFamily({ family: "Strangers", you: "Sam", pin: "1357", others: [] })).token))!;
    await expect(readUpload(sam, key)).rejects.toThrow(/isn't here/);
    await expect(act(sam, Action.parse({ type: "addItems", kind: "wish", recipients: [sam.id], items: [{ title: "A", image }] }))).rejects.toThrow(/isn't here/);
    await expect(readUpload(sam, "nonsense")).rejects.toThrow(/isn't here/);
  });

  it("only takes real pictures of a sensible size", async () => {
    await expect(send("theo", Buffer.from("<svg onload=alert(1)>"))).rejects.toThrow(/doesn't look like/);
    await expect(send("theo", Buffer.concat([jpeg, Buffer.alloc(700_000)]))).rejects.toThrow(/too big/);
    expect(() => Action.parse({ type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "A", image: "/api/act" }] })).toThrow();
  });

  it("clears out ones nobody used, and keeps the rest", async () => {
    const [used, unused] = [await send("theo", jpeg), await send("theo", jpeg)];
    await use("theo", used);
    await db()`update wishlist.uploads set created_at = now() - interval '2 days' where family_id = ${who.theo.familyId}`;
    await send("theo", jpeg);
    await readUpload(who.theo, used.split("/").pop()!);
    await expect(readUpload(who.theo, unused.split("/").pop()!)).rejects.toThrow(/isn't here/);
  });
});

describe("events", () => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const add = async (name: string, more: object = {}) => {
    const s = await doAs("olive", { type: "saveEvent", eventId: null, name, day: day(-1), everyone: true, ...more });
    return s.events.find((e) => e.name === name)!.id;
  };
  const claim = async (n: Name, title: string, eventId: string | null, more: object = {}) =>
    doAs(n, { type: "claim", itemId: (await item(n, title))!.id, status: "purchased", eventId, ...more });
  const wrapUp = (eventId: string, claimed: "given" | "back" = "given") => doAs("olive", { type: "closeEvent", eventId, claimed });
  const titles = async (n: Name) => (await see(n)).items.map((i) => i.title).sort();
  const past = async (n: Name) => (await see(n)).history.map((i) => i.title).sort();

  it("are the organizer's to run, and only take gifts for the people they're about", async () => {
    await expect(doAs("theo", { type: "saveEvent", eventId: null, name: "Mine", day: null, everyone: true })).rejects.toThrow(/organizer/);
    const birthday = await add("Birthday", { everyone: false, memberIds: [id("theo")] });
    for (const type of ["removeEvent", "reopenEvent"] as const) await expect(doAs("theo", { type, eventId: birthday })).rejects.toThrow(/organizer/);
    await expect(doAs("theo", { type: "closeEvent", eventId: birthday, claimed: "given" })).rejects.toThrow(/organizer/);
    await wish("juno", ["juno"], "Pen");
    await expect(claim("pat", "Pen", birthday)).rejects.toThrow(/Juno isn't getting gifts/);
    await expect(claim("pat", "Pen", crypto.randomUUID())).rejects.toThrow(/over/);
  });

  it("can take in what's already claimed, whoever can see it", async () => {
    await wish("olive", ["olive"], "Bell");
    await wish("theo", ["theo"], "Tent");
    await claim("pat", "Bell", null);
    await claim("pat", "Tent", null);
    const birthday = await add("Birthday", { everyone: false, memberIds: [id("theo")], adopt: true });
    expect((await claimOf("juno", "Tent")).eventId).toBe(birthday);
    expect((await claimOf("juno", "Bell")).eventId).toBeNull();
    const all = await add("Christmas", { adopt: true });
    expect((await claimOf("juno", "Bell")).eventId).toBe(all);
    expect((await claimOf("juno", "Tent")).eventId).toBe(birthday);
    expect((await item("olive", "Bell"))!.claims).toBeNull();
  });

  it("won't be wrapped up early", async () => {
    await expect(wrapUp(await add("Later", { day: day(5) }))).rejects.toThrow(/hasn't happened/);
  });

  it("clears what was given, keeps the rest, and shows only the givers what they gave", async () => {
    for (const t of ["Bought", "Claimed", "Maybe", "Free", "Shelf"]) await wish("theo", ["theo"], t);
    await doAs("juno", { type: "addItems", kind: "idea", recipients: [id("theo")], items: [{ title: "Surprise" }] });
    const xmas = await add("Christmas");
    await claim("pat", "Bought", xmas);
    await claim("juno", "Claimed", xmas, { status: "committed" });
    await claim("juno", "Maybe", xmas, { status: "thinking" });
    await claim("max", "Surprise", xmas);
    await claim("max", "Shelf", xmas);
    await doAs("max", { type: "editClaim", claimId: (await claimOf("max", "Shelf")).id, inStore: true });
    await wrapUp(xmas);

    expect(await titles("theo")).toEqual(["Free", "Maybe", "Shelf"]);
    expect(await titles("robin")).toEqual(["Free", "Maybe", "Shelf"]);
    expect((await item("robin", "Maybe"))!.claims).toEqual([]);
    expect(await claimOf("robin", "Shelf")).toMatchObject({ inStore: true, eventId: null });
    expect(await past("pat")).toEqual(["Bought"]);
    expect(await past("juno")).toEqual(["Claimed"]);
    expect(await past("max")).toEqual(["Surprise"]);
    for (const n of ["theo", "robin", "olive"] as const) expect(await past(n), n).toEqual([]);
    // Theo hears what came off, but not who from, and nothing about the surprise.
    const { removed } = await see("theo");
    expect(removed.map((r) => [r.title, r.closedEventId]).sort()).toEqual([["Bought", xmas], ["Claimed", xmas]]);
    expect(JSON.stringify(removed)).not.toContain(id("pat"));
    await expect(wrapUp(xmas)).rejects.toThrow(/not here/);
    await expect(claim("juno", "Free", xmas)).rejects.toThrow(/over/);
  });

  it("can leave unbought gifts on the list, but not ones handed over as a card", async () => {
    for (const t of ["Unbought", "Card"]) await wish("theo", ["theo"], t);
    const xmas = await add("Christmas");
    await claim("juno", "Unbought", xmas, { status: "committed" });
    await claim("juno", "Card", xmas, { status: "committed", delivery: "printout" });
    await wrapUp(xmas, "back");
    expect(await titles("theo")).toEqual(["Unbought"]);
    const card = (await see("juno")).history[0];
    // Sending it is still to come. Nothing else about it can change.
    await expect(doAs("juno", { type: "editClaim", claimId: card.claims![0].id, inStore: true })).rejects.toThrow(/over/);
    await expect(doAs("juno", { type: "editItem", itemId: card.id, title: "X", url: null, price: null, notes: "", favorite: false })).rejects.toThrow(/not here/);
    await expect(doAs("theo", { type: "editClaim", claimId: card.claims![0].id, status: "given" })).rejects.toThrow(/not here/);
    await doAs("juno", { type: "editClaim", claimId: card.claims![0].id, status: "given" });
    expect((await see("juno")).history[0].claims![0].status).toBe("given");
  });

  it("keeps a gift on the list while part of it is still wanted", async () => {
    await doAs("theo", { type: "addItems", kind: "wish", recipients: [id("theo")], items: [{ title: "Slippers", pick: "any", options: [{ title: "Wool" }, { title: "Fleece" }] }, { title: "Bookshop", isCard: true }] });
    const [xmas, birthday] = [await add("Christmas"), await add("Birthday", { everyone: false, memberIds: [id("theo")] })];
    const wool = (await item("juno", "Slippers"))!.options[0].id;
    await claim("juno", "Slippers", xmas, { optionIds: [wool] });
    await claim("juno", "Bookshop", xmas, { amount: 20 });
    await claim("pat", "Bookshop", birthday, { amount: 30 });
    await wrapUp(xmas);
    expect((await item("theo", "Slippers"))!.options.map((o) => o.title)).toEqual(["Fleece"]);
    expect((await item("juno", "Bookshop"))!.claims).toMatchObject([{ amount: 30, eventId: birthday }]);
    const given = (await see("juno")).history;
    expect(given.map((i) => giftName(i, i.claims![0])).sort()).toEqual(["Bookshop gift card", "Slippers: Wool"]);
  });

  it("lets an owner ask again, and a giver own up, without doubling anything", async () => {
    for (const t of ["Kettle", "Lamp"]) await wish("theo", ["theo"], t);
    const xmas = await add("Christmas");
    await claim("juno", "Kettle", xmas);
    await claim("juno", "Lamp", xmas);
    await wrapUp(xmas);
    const kettle = (await see("theo")).removed.find((r) => r.title === "Kettle")!.id;
    await expect(doAs("pat", { type: "restoreItem", itemId: kettle })).rejects.toThrow(/not here/);
    await doAs("theo", { type: "restoreItem", itemId: kettle });
    await expect(doAs("theo", { type: "restoreItem", itemId: kettle })).rejects.toThrow(/not here/);
    expect((await item("juno", "Kettle"))!.claims).toEqual([]);
    expect(await past("juno")).toEqual(["Kettle", "Lamp"]);
    for (const i of (await see("juno")).history) await doAs("juno", { type: "notGiven", claimId: i.claims![0].id });
    expect(await titles("theo")).toEqual(["Kettle", "Lamp"]);
    expect(await see("juno")).toMatchObject({ history: [] });
  });

  it("still lets whoever paid be paid back, and can be opened again", async () => {
    await wish("theo", ["theo"], "Tent");
    const xmas = await add("Christmas");
    await claim("pat", "Tent", xmas);
    const claimId = (await claimOf("pat", "Tent")).id;
    await doAs("pat", { type: "editClaim", claimId, inStore: true });
    await doAs("juno", { type: "takeFromStore", claimId, eventId: xmas });
    await wrapUp(xmas);
    expect(await past("pat")).toEqual(["Tent"]);
    await doAs("pat", { type: "settleUp", claimIds: [claimId], withId: id("juno"), on: true });
    await doAs("olive", { type: "reopenEvent", eventId: xmas });
    expect(await claimOf("max", "Tent")).toMatchObject({ eventId: xmas, givers: [{ settled: true }] });
    expect(await titles("theo")).toEqual(["Tent"]);
    // Taking the event away leaves the claim be.
    await doAs("olive", { type: "removeEvent", eventId: xmas });
    expect(await claimOf("max", "Tent")).toMatchObject({ eventId: null, status: "purchased" });
  });
});

describe("settling up", () => {
  const siblings = () => [id("olive"), id("juno"), id("theo")];
  const buy = async (by: Name, title: string, paid: number | null, from = siblings(), to: Name = "pat") => {
    await wish(to, [to], title);
    await doAs(by, { type: "claim", itemId: (await item(by, title))!.id, status: "purchased", from });
    const claimId = (await claimOf(by, title)).id;
    if (paid !== null) await doAs(by, { type: "editClaim", claimId, paid });
    return claimId;
  };
  const nets = async (n: Name) => Object.fromEntries(balances(await see(n)).filter((b) => b.lines.length).map((b) => [b.ids.map((x) => Object.keys(who).find((k) => id(k as Name) === x)).sort().join("+"), b.net]));

  it("adds up both ways, by what it really came to", async () => {
    await buy("olive", "Grill", 100);
    await buy("juno", "Hat", 30);
    expect(await nets("olive")).toEqual({ juno: 23.33, theo: 33.33 });
    expect(await nets("juno")).toEqual({ "max+olive": -23.33, theo: 10 });
    expect(await nets("theo")).toEqual({ "max+olive": -33.33, juno: -10 });
    expect(await nets("max")).toEqual(await nets("olive"));
    expect(paidTogether(await see("theo"))).toMatchObject([{ total: 130, paid: [{ id: id("olive"), total: 100 }, { id: id("juno"), total: 30 }] }]);
    expect(await nets("pat")).toEqual({});
    expect(paidTogether(await see("pat"))).toEqual([]);
  });

  it("settles with one person at a time, and can be undone", async () => {
    const claimIds = [await buy("olive", "Grill", 90), await buy("juno", "Hat", 30)];
    await doAs("juno", { type: "settleUp", claimIds, withId: id("olive"), on: true });
    expect(await nets("olive")).toEqual({ theo: 30 });
    expect(await nets("theo")).toEqual({ "max+olive": -30, juno: -10 });
    await doAs("olive", { type: "settleUp", claimIds: [claimIds[0]], withId: id("juno"), on: false });
    expect(await nets("olive")).toEqual({ juno: 30, theo: 30 });
    // Theo doesn't get to say what's between the other two, and Pat can't tell there's anything there.
    await expect(doAs("max", { type: "settleUp", claimIds, withId: id("olive"), on: true })).rejects.toThrow(/share what you spend/);
    await expect(doAs("robin", { type: "settleUp", claimIds, withId: id("olive"), on: true })).rejects.toThrow(/not here/);
    await expect(doAs("pat", { type: "settleUp", claimIds, withId: id("olive"), on: true })).rejects.toThrow(/not here/);
  });

  it("starts over when it turns out someone else paid", async () => {
    const claimId = await buy("olive", "Grill", 90);
    await doAs("theo", { type: "settleUp", claimIds: [claimId], withId: id("olive"), on: true });
    await doAs("theo", { type: "editClaim", claimId, boughtBy: id("juno") });
    expect(await nets("theo")).toEqual({ juno: -30 });
  });

  it("never lets on about a gift for the person looking", async () => {
    await buy("juno", "Hat", 30);
    const forMax = await buy("juno", "Watch", 80, [id("olive"), id("juno")], "max");
    const forTheo = await buy("olive", "Tent", 200, [id("olive"), id("juno")], "theo");
    expect(await nets("olive")).toEqual({ juno: 50 }); // 100 for the tent, less 40 and 10
    expect(await nets("max")).toEqual({ juno: 90 });
    expect(await nets("theo")).toEqual({ juno: -10 });
    await expect(doAs("max", { type: "settleUp", claimIds: [forMax], withId: id("juno"), on: true })).rejects.toThrow(/not here/);
    await expect(doAs("theo", { type: "settleUp", claimIds: [forTheo], withId: id("juno"), on: true })).rejects.toThrow(/not here/);
  });

  it("lets someone who isn't giving it have paid, without a share of their own", async () => {
    // Pat pays for something private the siblings are giving Robin.
    const sibs = (await doAs("juno", { type: "saveUnit", unitId: null, name: "Siblings", household: false, memberIds: siblings() })).units.find((u) => u.name === "Siblings")!.id;
    await doAs("juno", { type: "addItems", kind: "idea", audience: "unit", unitId: sibs, recipients: [id("robin")], items: [{ title: "Watch" }], claim: { status: "purchased", from: siblings() } });
    const claimId = (await claimOf("juno", "Watch")).id;
    expect(await item("pat", "Watch")).toBeUndefined();
    await doAs("juno", { type: "editClaim", claimId, boughtBy: id("pat"), paid: 90 });
    expect((await claimOf("pat", "Watch")).givers.map((g) => g.memberId).sort()).toEqual(siblings().sort());
    expect(balances(await see("pat"))).toMatchObject([{ net: 30 }, { net: 30 }, { net: 30 }]);
    expect(await nets("theo")).toEqual({ "pat+robin": -30 });
    // Robin shares Pat's money, but it's Robin's gift.
    expect(await item("robin", "Watch")).toBeUndefined();
    expect(await nets("robin")).toEqual({});
    const { lines, ids } = balances(await see("theo"))[0];
    expect(inOnIt(ids, lines)).toEqual([id("pat")]);
    await doAs("pat", { type: "editClaim", claimId, paid: 120 });
    await expect(doAs("juno", { type: "editClaim", claimId, boughtBy: id("robin") })).rejects.toThrow(/own gift/);
    await doAs("pat", { type: "settleUp", claimIds: [claimId], withId: id("theo"), on: true });
    expect(await nets("theo")).toEqual({});
    expect(await nets("juno")).toEqual({ "pat+robin": -40 });
  });

  it("asks who paid when nobody's down for it, even after the event", async () => {
    const xmas = (await doAs("olive", { type: "saveEvent", eventId: null, name: "Christmas", day: null, everyone: true })).events[0].id;
    await wish("pat", ["pat"], "Grill");
    await doAs("olive", { type: "claim", itemId: (await item("olive", "Grill"))!.id, status: "committed", from: siblings(), eventId: xmas });
    const claimId = (await claimOf("olive", "Grill")).id;
    await doAs("olive", { type: "closeEvent", eventId: xmas, claimed: "given" });
    expect(unpaid(await see("juno")).map((r) => r.claim.id)).toEqual([claimId]);
    expect(unpaid(await see("robin"))).toEqual([]);
    await doAs("juno", { type: "editClaim", claimId, boughtBy: id("juno") });
    expect(balances(await see("juno"))).toMatchObject([{ net: 0, lines: [{ share: null }] }, { net: 0 }]);
    await doAs("juno", { type: "editClaim", claimId, paid: 60 });
    expect(await nets("juno")).toEqual({ "max+olive": 20, theo: 20 });
  });
});
