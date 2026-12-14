import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../src/app/sitemap.js", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/gm, "")
  .replace("export default async function sitemap()", "async function sitemap()");

function runSitemap(fetch) {
  return vm.runInNewContext(`${source}\nsitemap();`, {
    blogContent: { posts: [{ slug: "news" }, { slug: "news" }] },
    process: { env: { BACKEND_URL: "https://api.example.test" } },
    getSiteSettingsServer: async () => ({ siteUrl: "https://shop.example.test" }),
    siteUrlFor: (site) => site.siteUrl,
    fetch,
  });
}

test("sitemap keeps public routes when catalog transport fails", async () => {
  const rows = await runSitemap(async () => { throw new Error("upstream unavailable"); });
  const paths = rows.map((row) => new URL(row.url).pathname);
  assert.ok(paths.includes("/shop"));
  assert.ok(paths.includes("/blog/news"));
  assert.ok(!paths.includes("/order-confirmation"));
  assert.ok(!paths.some((path) => path.startsWith("/product/")));
});

test("sitemap deduplicates catalog URLs, ignores malformed rows and omits false dates", async () => {
  const rows = await runSitemap(async () => ({ ok: true, json: async () => [
    null, "bad", { slug: "Desk", category: "Office" }, { slug: "desk", category: "Office" },
  ] }));
  const paths = rows.map((row) => new URL(row.url).pathname);
  assert.equal(paths.filter((path) => path === "/product/desk").length, 1);
  assert.equal(paths.filter((path) => path === "/category/office").length, 1);
  assert.equal(paths.filter((path) => path === "/blog/news").length, 1);
  assert.ok(rows.every((row) => !Object.hasOwn(row, "lastModified")));
});
