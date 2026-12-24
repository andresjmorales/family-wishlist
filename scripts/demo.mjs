// Fills a running local copy with a made-up family, to click around in.
//   npm run dev        (in one terminal)
//   npm run db:demo    (in another)
const base = process.argv[2] ?? "http://localhost:3000";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)) {
  console.error("This only makes demo data on your own machine.");
  process.exit(1);
}

async function call(path, body, cookie = "") {
  const res = await fetch(base + path, body
    ? { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }
    : { headers: { cookie } });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error}`);
  const jar = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { data, jar };
}

const start = await call("/api/enter", { family: "The Juniper family", you: "Olive", pin: "1234", others: ["Max", "Juno", "Theo", "Mom", "Dad"], setupCode: process.env.SETUP_CODE });
const first = (await call("/api/state", null, start.jar)).data;
const code = first.family.inviteCode;
const id = Object.fromEntries(first.members.map((m) => [m.name, m.id]));
const jar = { Olive: start.jar };
for (const n of ["Max", "Juno", "Theo", "Mom", "Dad"]) jar[n] = (await call("/api/enter", { code, memberId: id[n] })).jar;

const as = async (n, action) => (await call("/api/act", action, jar[n])).data;
const add = (by, to, kind, items, extra = {}) => as(by, { type: "addItems", kind, recipients: to.map((n) => id[n]), items, ...extra });
const state = async (n) => (await call("/api/state", null, jar[n])).data;
const find = async (n, title) => (await state(n)).items.find((i) => i.title === title);
const claim = async (n, title, status, from = [n]) => {
  await as(n, { type: "claim", itemId: (await find(n, title)).id, status, from: from.map((x) => id[x]), eventId });
  return (await find(n, title)).claims.at(-1).id;
};

await as("Olive", { type: "saveUnit", unitId: null, name: "Olive & Max", household: true, memberIds: [id.Olive, id.Max] });
await as("Olive", { type: "saveUnit", unitId: null, name: "Mom & Dad", household: true, memberIds: [id.Mom, id.Dad] });
await as("Olive", { type: "saveUnit", unitId: null, name: "The siblings", household: false, memberIds: [id.Olive, id.Juno, id.Theo] });

const couple = (await state("Olive")).units.find((u) => u.name === "Olive & Max").id;

const days = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const events = (await as("Olive", { type: "saveEvent", eventId: null, name: "Holidays", day: days(9), everyone: true })).events;
await as("Olive", { type: "saveEvent", eventId: null, name: "Theo's birthday", day: days(40), everyone: false, memberIds: [id.Theo] });
const eventId = events[0].id;

// Something to settle up.
await add("Dad", ["Dad"], "wish", [{ title: "Bird feeder", price: 40 }, { title: "Camp stove", price: 75 }]);
const sibs = ["Olive", "Juno", "Theo"];
await as("Olive", { type: "editClaim", claimId: await claim("Olive", "Bird feeder", "purchased", sibs), paid: 46.5 });
await claim("Juno", "Camp stove", "purchased", sibs);

const soon = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
const details = [
  ["Theo", "12 Example Street\nApt 3\nSpringfield, 00000", soon, "Shirts M, shoes 10. No wool."],
  ["Juno", "48 Sample Avenue\nShelbyville, 00000", soon, ""],
  ["Mom", "7 Placeholder Lane\nOgdenville, 00000", null, ""],
  ["Dad", "7 Placeholder Lane\nOgdenville, 00000", null, "Has enough mugs"],
];
for (const [n, address, homeFrom, about] of details) {
  const wrap = first.members.find((m) => m.name === n).wrap;
  await as(n, { type: "editMember", memberId: id[n], name: n, address, homeFrom, about, wrap });
}

await add("Theo", ["Theo"], "wish", [
  { title: "Two-person tent", price: 180, url: "https://shop.example/tent", favorite: true, notes: "The green one" },
  { title: "Flannel shirt", price: 45, notes: "Size M" },
  { title: "Cast iron pan", price: 30 },
  { title: "Headlamp", price: 25 },
  { title: "Slippers", pick: "any", notes: "Happy with either or both", options: [{ title: "Wool", price: 40 }, { title: "Fleece", price: 30 }] },
  { title: "The Corner Grocer", isCard: true },
]);
await add("Juno", ["Juno"], "wish", [{ title: "Pottery class", price: 120, favorite: true }, { title: "Fountain pen", price: 35 }, { title: "Rain jacket", price: 90 }]);
await add("Olive", ["Olive"], "wish", [{ title: "Bike bell", price: 20 }]);
await add("Mom", ["Mom"], "wish", [{ title: "Garden shears", price: 40 }]);
await add("Dad", ["Mom", "Dad"], "wish", [{ title: "Bird feeder", price: 55, notes: "For the back window" }]);

const tent = await claim("Olive", "Two-person tent", "committed", ["Olive", "Max"]);
await as("Olive", { type: "editClaim", claimId: tent, delivery: "printout" });
await as("Olive", { type: "invite", claimId: tent, memberId: id.Juno });
for (const t of ["Flannel shirt", "Headlamp"]) {
  const c = await claim("Mom", t, "purchased");
  await as("Mom", { type: "editClaim", claimId: c, inStore: true });
}
const pen = await claim("Mom", "Fountain pen", "purchased");
await as("Mom", { type: "editClaim", claimId: pen, inStore: true });
await as("Olive", { type: "takeFromStore", claimId: pen, from: [id.Olive, id.Max] });
await claim("Theo", "Garden shears", "thinking");
await add("Olive", ["Mom", "Dad"], "idea", [{ title: "Weekend at a cabin", price: 300 }], { claim: { eventId, status: "committed", delivery: "printout", from: [id.Olive, id.Max] } });
await add("Max", ["Theo"], "idea", [{ title: "Enamel mug", price: 12 }], { audience: "unit", unitId: couple, claim: { eventId, status: "purchased", from: [id.Olive, id.Max] } });
await add("Juno", ["Theo"], "idea", [{ title: "Trail map of the state park", price: 15 }]);

const sansTheo = { type: "say", kind: "sans", memberIds: [id.Theo] };
await as("Mom", { ...sansTheo, body: "I bought a few things off the list already. Store is open!" });
await as("Juno", { ...sansTheo, body: "How big is the tent? I could go in on it", itemId: (await find("Juno", "Two-person tent")).id });
await as("Dad", { ...sansTheo, body: "Is anyone doing the pan?" });
await as("Juno", { type: "say", kind: "dm", memberIds: [id.Olive, id.Juno], body: "Want to split something for Mom & Dad?" });

console.log(`Demo family ready. Open this and pick anyone. Olive, the organizer, has the PIN 1234.\n${base}/join/${code}`);
