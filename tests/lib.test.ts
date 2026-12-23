import { describe, expect, it } from "vitest";
import { parseList, unwrapGoogle } from "@/lib/parse-list";
import { label } from "@/lib/people";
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
    expect(got).toEqual([
      { title: "Flannel shirt, size M", url: null, price: 45 },
      { title: "Tent", url: "https://shop.example/tent?x=1", price: 1299.99 },
      { title: "Wool socks", url: "https://shop.example/socks", price: null },
      { title: "Something from other.example", url: "https://www.other.example/thing", price: null },
      { title: "3 candles", url: null, price: null },
      { title: "Headphones $50-$80", url: null, price: null },
      { title: "Boots $90 - $120", url: null, price: null },
    ]);
  });
  it("unwraps Google's redirect links", () => {
    expect(unwrapGoogle("https://www.google.com/url?q=https://shop.example/a?b%3D1&sa=D")).toBe("https://shop.example/a?b=1");
    expect(unwrapGoogle("https://shop.example/url?q=x")).toBe("https://shop.example/url?q=x");
  });
});

describe("label", () => {
  const m = (id: string, unitId: string | null) => ({ id, name: id, unitId, archived: false });
  const s = { me: "Olive", units: [{ id: "u", name: "Olive & Max" }, { id: "p", name: "Mom & Dad" }], members: [m("Olive", "u"), m("Max", "u"), m("Pat", "p"), m("Robin", "p"), m("Theo", null)] } as unknown as State;
  it("folds whole units and says You when asked", () => {
    expect(label(s, ["Pat", "Robin", "Theo"])).toBe("Theo and Mom & Dad");
    expect(label(s, ["Pat"])).toBe("Pat");
    expect(label(s, ["Olive", "Max"])).toBe("Olive & Max");
    expect(label(s, ["Olive", "Max", "Theo"], { you: true })).toBe("You, Max and Theo");
  });
});
