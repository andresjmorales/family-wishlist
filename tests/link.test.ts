import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchPage, isPublicAddress, lookUp, readProduct } from "@/server/link";

const ld = (o: unknown) => `<html><head><title>Shop | thing</title><script type="application/ld+json">${JSON.stringify(o)}</script></head></html>`;

describe("reading a shop page", () => {
  it.each([
    ["a plain product", ld({ "@type": "Product", name: "Wool &amp; Cotton Shirt", offers: { "@type": "Offer", price: "45.00", priceCurrency: "USD" } }), "Wool & Cotton Shirt", 45],
    ["a product inside a graph", ld({ "@graph": [{ "@type": "WebSite", name: "Shop" }, { "@type": ["Product"], name: "Tent", offers: [{ price: 1299.99, priceCurrency: "USD" }] }] }), "Tent", 1299.99],
    ["a range of offers", ld([{ "@type": "Product", name: "Pan", offers: { "@type": "AggregateOffer", lowPrice: "1,030.5", highPrice: "2000" } }]), "Pan", 1030.5],
    ["variants", ld({ "@type": "ProductGroup", name: "Shoes", hasVariant: [{ "@type": "Product", offers: { priceSpecification: { price: 98, priceCurrency: "USD" } } }] }), "Shoes", 98],
    ["social tags", `<meta property="og:title" content="Rain &#39;Shell&#39;"><meta content="90.00" property="product:price:amount"><meta property="product:price:currency" content="USD">`, "Rain 'Shell'", 90],
    ["another currency", ld({ "@type": "Product", name: "Teapot", offers: { price: 30, priceCurrency: "GBP" } }), "Teapot", null],
    ["broken data with a normal title", `<title>\n Mug </title><script type="application/ld+json">{oops</script>`, "Mug", null],
    ["a robot check", "<title>Just a moment...</title>", null, null],
  ])("handles %s", (_, html, title, price) => {
    expect(readProduct(html)).toEqual({ title, price });
  });
});

describe("fetching", () => {
  let server: http.Server;
  let base: string;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/go") return res.writeHead(302, { location: "/page" }).end();
      if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end();
      if (req.url === "/file") return res.writeHead(302, { location: "file:///etc/passwd" }).end();
      if (req.url === "/big") { res.writeHead(200, { "content-type": "text/html" }); return res.end("x".repeat(5_000_000)); }
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(zlib.gzipSync("<title>Hello</title>"));
    });
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());
  const anywhere = () => true;

  it("follows redirects, unzips, and stops at a sensible size", async () => {
    expect(await fetchPage(`${base}/go`, anywhere)).toBe("<title>Hello</title>");
    expect((await fetchPage(`${base}/big`, anywhere)).length).toBeLessThan(3_100_000);
    await expect(fetchPage(`${base}/loop`, anywhere)).rejects.toThrow(/redirects/);
    await expect(fetchPage(`${base}/file`, anywhere)).rejects.toThrow(/not a web link/);
  });

  it("never touches private addresses", async () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["93.184.215.14", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
    await expect(fetchPage("http://localhost/")).rejects.toThrow(/private address/);
    for (const bad of [base, "http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://user:pw@shop.example/"]) await expect(fetchPage(bad)).rejects.toThrow(/not a/);
    expect(await lookUp("http://localhost/")).toEqual({ title: null, price: null });
  });
});
