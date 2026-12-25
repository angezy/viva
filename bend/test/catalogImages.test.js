const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const sharp = require("sharp");

test("CJ image processing bounds downloads, publishes responsive assets, and resumes by source and content", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "viva-catalog-images-"));
  process.env.CATALOG_IMAGE_STORAGE_DIR = directory;
  const {
    enqueueCatalogImages, findCatalogImage, findStorefrontImage, imageSource, optimizeCatalogImage, originalPath, publicDir,
    readStorefrontOriginal, startCatalogImageWorker, variantFile,
  } = require("../utils/catalogImages");
  const originalFetch = global.fetch;
  t.after(async () => {
    delete process.env.CATALOG_IMAGE_STORAGE_DIR;
    global.fetch = originalFetch;
    await fs.rm(directory, { recursive: true, force: true });
  });

  const bytes = await sharp({ create: { width: 280, height: 400, channels: 3, background: "#469acf" } }).png().toBuffer();
  let fetchCount = 0;
  global.fetch = async (url, options) => {
    fetchCount += 1;
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    if (url.pathname === "/oversized.png") {
      return new Response(bytes, { headers: { "Content-Type": "image/png", "Content-Length": "13000000" } });
    }
    if (url.pathname === "/wrong-type") return new Response("not an image", { headers: { "Content-Type": "text/plain" } });
    if (url.pathname === "/animated.gif") return new Response("invalid encoded image", { headers: { "Content-Type": "image/gif" } });
    return new Response(bytes, { headers: { "Content-Type": "image/png" } });
  };

  assert.equal(imageSource("http://cf.cjdropshipping.com/cover.jpg"), null);
  assert.equal(imageSource("https://example.org/cover.jpg"), null);
  assert.equal(imageSource("/uploads/support/private.png"), null);
  const cover = "https://oss-cf.cjdropshipping.com/cover.png";
  await enqueueCatalogImages([cover, cover]);
  assert.equal(fetchCount, 0);
  const worker = startCatalogImageWorker();
  let asset;
  try {
    for (let i = 0; i < 100 && !asset; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      asset = await findCatalogImage(cover);
    }
  } finally {
    await worker.stop();
  }
  assert.ok(asset);
  const [one, two] = await Promise.all([optimizeCatalogImage(cover), optimizeCatalogImage(cover)]);
  assert.deepEqual(one, asset);
  assert.deepEqual(two, asset);
  assert.equal(fetchCount, 1);
  assert.deepEqual(asset.widths, [160, 280]);
  assert.equal(asset.width, 280);
  assert.equal(asset.height, 400);
  assert.equal(await findStorefrontImage(cover), `${asset.base}-280.webp`);
  const uncached = "https://cf.cjdropshipping.com/uncached.jpg";
  const fallback = await findStorefrontImage(uncached);
  assert.ok(fallback.startsWith(`${originalPath}/`));
  assert.equal(await findStorefrontImage(uncached), fallback);
  assert.equal(fetchCount, 1);
  assert.equal(await findStorefrontImage("https://track.cjpacket.com/unsupported.jpg"), null);
  assert.equal(await findStorefrontImage("/images/store.jpg"), "/images/store.jpg");
  const files = await fs.readdir(publicDir);
  assert.equal(files.length, 4);
  assert.ok(files.every((name) => variantFile.test(name)));
  const small = files.find((name) => name.endsWith("-160.avif"));
  const metadata = await sharp(path.join(publicDir, small)).metadata();
  assert.deepEqual([metadata.width, metadata.height], [160, 229]);
  assert.equal((await fs.readdir(path.join(directory, "originals"))).length, 1);

  assert.deepEqual(await optimizeCatalogImage("https://cf.cjdropshipping.com/same-bytes.png"), asset);
  assert.equal(fetchCount, 2);
  assert.deepEqual(await fs.readdir(publicDir), files);
  assert.equal(await readStorefrontOriginal("a".repeat(64)), null);
  assert.equal(await readStorefrontOriginal("../sources/invalid"), null);
  const fallbackId = fallback.split("/").at(-1);
  const [original, concurrentOriginal] = await Promise.all([readStorefrontOriginal(fallbackId), readStorefrontOriginal(fallbackId)]);
  assert.deepEqual(original, { bytes, contentType: "image/png" });
  assert.equal(concurrentOriginal, original);
  assert.equal(fetchCount, 3);
  assert.deepEqual(await fs.readdir(path.join(directory, "jobs")), [`${fallbackId}.json`]);
  assert.deepEqual(await optimizeCatalogImage(uncached), asset);
  assert.equal(await findStorefrontImage(uncached), `${asset.base}-280.webp`);
  await assert.rejects(optimizeCatalogImage("https://cf.cjdropshipping.com/oversized.png"), /unsupported image response/);
  await assert.rejects(optimizeCatalogImage("https://cf.cjdropshipping.com/wrong-type"), /unsupported image response/);
  await assert.rejects(optimizeCatalogImage("https://cf.cjdropshipping.com/animated.gif"));
  assert.equal(await findCatalogImage("https://cf.cjdropshipping.com/animated.gif"), null);
});
