import { describe, expect, it } from "vitest";
import { parseList, settle, unwrapGoogle } from "@/lib/parse-list";
import { label, usualWay, waysToGive } from "@/lib/people";
import type { State } from "@/lib/types";

describe("parseList", () => {
  it("reads the ways people actually write wishlists", () => {
    const got = parseList(`
      • Flannel shirt, size M - $45
      2. Tent https://shop.example/tent?x=1 ($1,299.99)
      Wool socks
      https://shop.example/socks
      https://www.other.example/thing
      * 3 candles
      Headphones $50-$80
      Boots $90 - $120
    `);
    expect(got.map(({ title, url, price }) => ({ title, url, price }))).toEqual([
      { title: "Flannel shirt, size M", url: null, price: 45 },
      { title: "Tent", url: "https://shop.example/tent?x=1", price: 1299.99 },
      { title: "Wool socks", url: "https://shop.example/socks", price: null },
      { title: "Something from other.example", url: "https://www.other.example/thing", price: null },
      { title: "3 candles", url: null, price: null },
      { title: "Headphones $50-$80", url: null, price: null },
      { title: "Boots $90 - $120", url: null, price: null },
    ]);
  });
  // The shape of a real list, with the shops swapped out.
  const real = `Slippers:

* [Wool](https://shop.example/wool)
* [Fleece](https://shop.example/fleece)
* either or both would be great


[Magazine subscription](https://mag.example/gift?ref=abc_)

* The yearly plan goes on sale for $50


[Blanket](https://home.example/blanket)

* big enough for the couch
* “Forest Green”


Backpack

* Still picking a color


Gift cards:

* The Corner Grocer
* Trowel (garden store)`;
  it("tells options, notes and gift cards apart", () => {
    const got = parseList(real);
    expect(got.map((g) => [g.title, g.as, g.pick, g.lines.length])).toEqual([
      ["Slippers", "options", "any", 3], ["Magazine subscription", "notes", "one", 1], ["Blanket", "notes", "one", 2], ["Backpack", "notes", "one", 1], ["Gift cards", "gifts", "one", 2],
    ]);
    expect(got[0].lines.map((l) => [l.title, l.url, l.remark])).toEqual([
      ["Wool", "https://shop.example/wool", false], ["Fleece", "https://shop.example/fleece", false], ["either or both would be great", null, true],
    ]);
    expect(got[1].price).toBeNull();
    expect(got[1].lines[0].raw).toBe("The yearly plan goes on sale for $50");
    expect(got[4].lines.map((l) => [l.title, l.notes, l.isCard])).toEqual([["The Corner Grocer", "", true], ["Trowel", "garden store", true]]);
  });
  it("turns each reading into the gifts that get saved", () => {
    const [slippers, , blanket, , cards] = parseList(real);
    expect(settle(slippers)).toMatchObject([{ title: "Slippers", pick: "any", notes: "either or both would be great", options: [{ title: "Wool" }, { title: "Fleece" }] }]);
    expect(settle({ ...slippers, as: "gifts" })).toHaveLength(3);
    expect(settle(blanket)).toMatchObject([{ title: "Blanket", notes: "big enough for the couch\n“Forest Green”", options: [] }]);
    expect(settle(cards)).toMatchObject([{ title: "The Corner Grocer", isCard: true }, { title: "Trowel", isCard: true, notes: "garden store" }]);
  });
  const shape = (t: string) => parseList(t).map((g) => (g.lines.length ? [g.title, g.as, g.pick, ...g.lines.map((l) => l.title)] : g.title));
  it("follows the other ways people nest things", () => {
    expect(shape("- Tent\n  - the green one\n- Socks")).toEqual([["Tent", "notes", "one", "the green one"], "Socks"]);
    expect(shape("Clothes:\n* Socks\n* Hat")).toEqual([["Clothes", "gifts", "one", "Socks", "Hat"]]);
    expect(shape("My wishlist\n* Socks\n* Hat\n  * wool\n* Mug:\n  * Red\n  * Blue\n  * just one of these")).toEqual(["Socks", ["Hat", "notes", "one", "wool"], ["Mug", "options", "one", "Red", "Blue", "just one of these"]]);
    expect(shape("Kitchen\n* Pan https://a.example/1\n* Knife https://a.example/2")).toEqual([["Kitchen", "gifts", "one", "Pan", "Knife"]]);
    expect(parseList("Mug\n* https://a.example/1")).toMatchObject([{ title: "Mug", url: "https://a.example/1", lines: [] }]);
  });
  it("spots gift cards wherever they're written", () => {
    const cards = parseList("$25 Target gift card\nGift card to the bookshop\nGift cards: Bakery, Cinema\nA nice card game\nGift wrap");
    expect(cards.map((c) => [c.title, c.price, c.isCard])).toEqual([["Target", 25, true], ["the bookshop", null, true], ["Bakery", null, true], ["Cinema", null, true], ["A nice card game", null, false], ["Gift wrap", null, false]]);
  });
  it("unwraps Google's redirect links", () => {
    expect(unwrapGoogle("https://www.google.com/url?q=https://shop.example/a?b%3D1&sa=D")).toBe("https://shop.example/a?b=1");
    expect(unwrapGoogle("https://shop.example/url?q=x")).toBe("https://shop.example/url?q=x");
  });
});

describe("label", () => {
  const s = { me: "Olive", members: ["Olive", "Max", "Pat", "Robin", "Theo", "Juno"].map((id) => ({ id, name: id, archived: false })), units: [
    { id: "u", name: "Olive & Max", household: true, memberIds: ["Olive", "Max"] },
    { id: "p", name: "Mom & Dad", household: true, memberIds: ["Pat", "Robin"] },
    { id: "s", name: "The siblings", household: false, memberIds: ["Olive", "Juno", "Theo"] },
  ] } as unknown as State;
  it("folds whole units and says You when asked", () => {
    expect(label(s, ["Pat", "Robin", "Theo"])).toBe("Theo and Mom & Dad");
    expect(label(s, ["Pat"])).toBe("Pat");
    expect(label(s, ["Olive", "Max"])).toBe("Olive & Max");
    expect(label(s, ["Olive", "Max", "Theo"], { you: true })).toBe("You, Max and Theo");
  });
  it("copes with people being in several", () => {
    expect(label(s, ["Theo", "Olive", "Juno"])).toBe("The siblings");
    expect(label(s, ["Olive", "Max", "Juno", "Theo"])).toBe("Theo, Juno and Olive & Max");
  });
  it("offers each group I'm in, without whoever it's for", () => {
    expect(waysToGive(s, ["Pat"]).map((w) => w.id)).toEqual(["u", "s"]);
    expect(waysToGive(s, ["Theo"])[1].ids).toEqual(["Olive", "Juno"]);
    expect(waysToGive(s, ["Max"]).map((w) => w.id)).toEqual(["s"]);
    // Siblings have to be picked; a household is assumed.
    expect(usualWay(s, waysToGive(s, ["Pat"]))).toBe("u");
    expect(usualWay(s, waysToGive(s, ["Max"]))).toBe("me");
  });
});
