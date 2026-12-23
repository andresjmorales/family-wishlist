import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5433/test";

import { Action, act, type ActionInput } from "@/server/actions";
import { db } from "@/server/db";
import { createFamily, enterAs, lookupInvite, whoIs } from "@/server/identity";
import { readMessages } from "@/server/messages";
import { readState, type Me } from "@/server/state";

// Olive & Max are a couple; Juno and Theo are siblings; Pat and Robin are the parents.
type Name = "olive" | "max" | "juno" | "theo" | "pat" | "robin";
let who: Record<Name, Me>;
let code: string;

const doAs = (n: Name, a: ActionInput) => act(who[n], Action.parse(a));
const see = (n: Name) => readState(who[n]);
const id = (n: Name) => who[n].id;
const item = async (n: Name, title: string) => (await see(n)).items.find((i) => i.title === title);
const claimOf = async (n: Name, title: string) => (await item(n, title))!.claims![0];

const wish = (from: Name, to: Name[], title: string) =>
  doAs(from, { type: "addItems", kind: "wish", recipients: to.map(id), items: [{ title }] });

beforeAll(() => {
  execFileSync("node", ["scripts/migrate.mjs"], { env: process.env });
});
afterAll(() => db().end());

beforeEach(async () => {
  const made = await createFamily({ family: "Testers", you: "Olive", others: ["Max", "Juno", "Theo", "Pat", "Robin"] });
  code = made.code;
  const olive = (await whoIs(made.token))!;
  const { members } = await readState(olive);
  who = Object.fromEntries(members.map((m) => [m.name.toLowerCase(), { id: m.id, familyId: olive.familyId }])) as typeof who;
  await doAs("olive", { type: "saveUnit", unitId: null, name: "Olive & Max", memberIds: [id("olive"), id("max")] });
  await doAs("olive", { type: "saveUnit", unitId: null, name: "Mom & Dad", memberIds: [id("pat"), id("robin")] });
});

describe("surprises stay surprises", () => {
  it("never tells a recipient that their wish was claimed", async () => {
    await wish("theo", ["theo"], "Flannel");
    const before = await item("theo", "Flannel");
    await doAs("olive", { type: "claim", itemId: before!.id, status: "purchased", withUnit: true });
    expect(await item("theo", "Flannel")).toEqual(before);
    expect(JSON.stringify((await see("theo")).items)).not.toContain(id("olive"));
    expect((await item("juno", "Flannel"))!.claims).toHaveLength(1);
  });

  it("hides ideas from every recipient, even from a partner in the same unit", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", recipients: [id("pat"), id("robin")], items: [{ title: "Trip" }], claim: { status: "committed", withUnit: true } });
    await doAs("olive", { type: "addItems", kind: "idea", audience: "unit", recipients: [id("max")], items: [{ title: "Watch" }], claim: { status: "purchased", withUnit: true } });
    expect(await item("pat", "Trip")).toBeUndefined();
    expect(await item("robin", "Trip")).toBeUndefined();
    expect(await item("theo", "Trip")).toBeDefined();
    expect(await item("max", "Watch")).toBeUndefined();
    // "Us" quietly leaves out the partner the gift is for.
    expect((await claimOf("olive", "Watch")).givers.map((g) => g.memberId)).toEqual([id("olive")]);
  });

  it("shows a unit-only idea to the unit and nobody else", async () => {
    await doAs("olive", { type: "addItems", kind: "idea", audience: "unit", recipients: [id("theo")], items: [{ title: "Socks" }] });
    expect(await item("max", "Socks")).toBeDefined();
    expect(await item("juno", "Socks")).toBeUndefined();
  });

  it("gives a recipient poking at ids the same answer as a made-up id", async () => {
    await wish("theo", ["theo"], "Lamp");
    const lamp = (await item("theo", "Lamp"))!;
    await doAs("juno", { type: "claim", itemId: lamp.id, status: "committed", withUnit: false });
    const claim = await claimOf("juno", "Lamp");
    const real = await doAs("theo", { type: "joinClaim", claimId: claim.id, withUnit: false }).catch((e) => e.message);
    const fake = await doAs("theo", { type: "joinClaim", claimId: crypto.randomUUID(), withUnit: false }).catch((e) => e.message);
    expect(real).toBe(fake);
    await expect(doAs("theo", { type: "claim", itemId: lamp.id, status: "committed", withUnit: false })).rejects.toThrow(/for you/);
  });

  it("lets an owner remove a claimed wish without learning anything, and tells the giver", async () => {
    await wish("theo", ["theo"], "Kettle");
    const kettle = (await item("theo", "Kettle"))!;
    await doAs("pat", { type: "claim", itemId: kettle.id, status: "purchased", withUnit: false });
    const after = await doAs("theo", { type: "removeItem", itemId: kettle.id });
    expect(after.items).toEqual([]);
    expect((await item("pat", "Kettle"))!.withdrawn).toBe(true);
  });

  it("doesn't let families see each other", async () => {
    await wish("theo", ["theo"], "Private thing");
    const thing = (await item("theo", "Private thing"))!;
    const other = await createFamily({ family: "Strangers", you: "Sam", others: [] });
    const sam = (await whoIs(other.token))!;
    expect((await readState(sam)).items).toEqual([]);
    await expect(act(sam, Action.parse({ type: "claim", itemId: thing.id, status: "committed", withUnit: false }))).rejects.toThrow(/not here/);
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
      doAs("juno", { type: "claim", itemId: tent.id, status: "committed", withUnit: false }),
      doAs("pat", { type: "claim", itemId: tent.id, status: "committed", withUnit: false }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await doAs("olive", { type: "claim", itemId: tent.id, status: "committed", withUnit: true, alongside: true });
    expect((await item("juno", "Tent"))!.claims).toHaveLength(2);
  });

  it("invites, accepts and declines", async () => {
    const tent = (await item("juno", "Tent"))!;
    await doAs("olive", { type: "claim", itemId: tent.id, status: "committed", withUnit: false });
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
    await doAs("juno", { type: "claim", itemId: tent.id, status: "committed", withUnit: false });
    const claimId = (await claimOf("juno", "Tent")).id;
    await expect(doAs("olive", { type: "joinClaim", claimId, withUnit: true })).rejects.toThrow(/not looking/);
    await doAs("juno", { type: "editClaim", claimId, openToJoin: true });
    await doAs("olive", { type: "joinClaim", claimId, withUnit: true });
    expect((await claimOf("pat", "Tent")).givers).toHaveLength(3);
    await doAs("juno", { type: "leaveClaim", claimId, withUnit: false });
    await doAs("max", { type: "leaveClaim", claimId, withUnit: true });
    expect((await item("pat", "Tent"))!.claims).toEqual([]);
  });

  it("won't turn a giver into a recipient", async () => {
    const tent = (await item("juno", "Tent"))!;
    await doAs("juno", { type: "claim", itemId: tent.id, status: "committed", withUnit: false });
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
    await doAs("pat", { type: "claim", itemId: (await item("pat", "Flannel"))!.id, status: "purchased", withUnit: false });
    const claimId = (await claimOf("pat", "Flannel")).id;
    await doAs("pat", { type: "editClaim", claimId, inStore: true });

    await expect(doAs("theo", { type: "takeFromStore", claimId, withUnit: false })).rejects.toThrow(/not here/);
    await doAs("olive", { type: "takeFromStore", claimId, withUnit: true });
    await expect(doAs("juno", { type: "takeFromStore", claimId, withUnit: false })).rejects.toThrow(/Too late/);

    const c = await claimOf("juno", "Flannel");
    expect(c).toMatchObject({ status: "purchased", inStore: false, boughtBy: id("pat"), settled: false });
    expect(c.givers.map((g) => g.memberId).sort()).toEqual([id("olive"), id("max")].sort());

    // Pat isn't giving it any more, but can still tick off the money, and only that.
    await expect(doAs("pat", { type: "editClaim", claimId, status: "thinking" })).rejects.toThrow(/Only the people/);
    await doAs("pat", { type: "editClaim", claimId, settled: true });
    expect((await claimOf("olive", "Flannel")).settled).toBe(true);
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
    expect(await whoIs(token)).toEqual(who.pat);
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
    await expect(createFamily({ family: "X", you: "Y", others: [] })).rejects.toThrow(/setup code/);
    await createFamily({ family: "X", you: "Y", others: [], setupCode: "open sesame" });
    delete process.env.SETUP_CODE;
  });

  it("only stores links that are links", () => {
    const bad = { type: "addItems", kind: "wish", recipients: [crypto.randomUUID()], items: [{ title: "x", url: "javascript:alert(1)" }] };
    expect(Action.safeParse(bad).success).toBe(false);
  });
});
