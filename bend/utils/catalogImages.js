const { createHash, randomUUID } = require("node:crypto");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const WIDTHS = [160, 320, 480, 640, 800, 1200, 1600];
const VERSION = "v1";
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;
const FORMAT_OPTIONS = { webp: { quality: 82 }, avif: { quality: 56, effort: 3 } };
const REMOTE_HOSTS = new Set(["cf.cjdropshipping.com", "oss-cf.cjdropshipping.com"]);
const root = path.resolve(process.env.CATALOG_IMAGE_STORAGE_DIR || path.join(__dirname, "..", "catalog-image-storage"));
const uploads = path.join(__dirname, "..", "public", "uploads");
const publicDir = path.join(root, "variants");
const publicPath = "/uploads/catalog-images";
const originalPath = `${publicPath}/source`;
const variantFile = /^v1-[a-f0-9]{64}-[1-9]\d{0,3}\.(avif|webp)$/;
const sourceKey = /^[a-f0-9]{64}$/;
const imageTypes = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heif: "image/heif", gif: "image/gif", tiff: "image/tiff" };

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function sourceId(source) {
  return sha256(`${VERSION}:${source.key}`);
}

function imageSource(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  const source = value.trim();
  const upload = /^\/(?:api\/)?uploads\/(cj-[a-z\d-]+\.(?:jpe?g|png|webp|avif))$/i.exec(source);
  if (upload) return { key: `/uploads/${upload[1]}`, file: path.join(uploads, upload[1]) };
  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || !REMOTE_HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
    url.hash = "";
    return { key: url.href, url };
  } catch {
    return null;
  }
}

async function readManifest(folder, key) {
  try {
    return JSON.parse(await fs.readFile(path.join(root, folder, `${key}.json`), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writeAtomic(directory, filename, data) {
  const temporary = path.join(directory, `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, data, { flag: "wx" });
    await fs.rename(temporary, path.join(directory, filename));
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function imageBytes(source) {
  const signal = AbortSignal.timeout(10_000);
  let input;
  if (source.url) {
    const response = await fetch(source.url, { redirect: "error", signal });
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES ||
        !/^image\/(?:jpeg|png|webp|avif|gif|tiff)(?:\s*;|$)/i.test(response.headers.get("content-type") || "") ||
        !response.body) {
      await response.body?.cancel();
      throw new Error("Supplier returned an unsupported image response");
    }
    input = Readable.fromWeb(response.body);
  } else {
    if (!(await fs.lstat(source.file)).isFile()) throw new Error("Catalog upload must be a regular file");
    input = createReadStream(source.file);
  }
  let length = 0;
  const chunks = [];
  const collector = new Transform({
    transform(chunk, _encoding, callback) {
      length += chunk.length;
      if (length > MAX_BYTES) return callback(new Error("Catalog image exceeds the byte limit"));
      chunks.push(chunk);
      callback();
    },
  });
  await pipeline(input, collector, { signal });
  return Buffer.concat(chunks, length);
}

async function downloadCatalogImage(value) {
  const source = imageSource(value);
  if (!source?.url) throw new Error("Catalog image host is not approved");
  return (await readValidatedImage(source)).bytes;
}

async function readValidatedImage(source) {
  const bytes = await imageBytes(source);
  const metadata = await require("sharp")(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  const contentType = metadata.format === "heif" && metadata.compression === "av1" ? "image/avif" : imageTypes[metadata.format];
  if (!contentType || !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_PIXELS) {
    throw new Error("Unsupported catalog image");
  }
  return { bytes, contentType };
}

async function convert(source, sourceId) {
  const existing = await readManifest("sources", sourceId);
  if (existing) return existing;

  const sharp = require("sharp");
  const bytes = await imageBytes(source);
  const hash = sha256(bytes);
  const contentId = `${VERSION}-${hash}`;
  let asset = await readManifest("content", contentId);
  if (!asset) {
    const original = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error" });
    const metadata = await original.metadata();
    if (!["jpeg", "png", "webp", "heif", "gif", "tiff"].includes(metadata.format) ||
        !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_PIXELS) {
      throw new Error("Unsupported catalog image");
    }
    await writeAtomic(path.join(root, "originals"), hash, bytes);
    if ((metadata.pages || 1) > 1) {
      asset = { originalOnly: true };
    } else {
      const { width, height } = metadata.autoOrient;
      const largest = Math.min(width, WIDTHS.at(-1));
      const widths = [...WIDTHS.filter((size) => size < largest), largest];
      for (const size of widths) {
        for (const [format, options] of Object.entries(FORMAT_OPTIONS)) {
          const output = await original.clone().autoOrient().resize({ width: size, withoutEnlargement: true })
            .toFormat(format, options).toBuffer();
          await writeAtomic(publicDir, `${contentId}-${size}.${format}`, output);
        }
      }
      asset = { base: `${publicPath}/${contentId}`, width, height, widths };
    }
    await writeAtomic(path.join(root, "content"), `${contentId}.json`, JSON.stringify(asset));
  }
  await writeAtomic(path.join(root, "sources"), `${sourceId}.json`, JSON.stringify(asset));
  return asset;
}

let writer = Promise.resolve();
const pending = new Map();

function optimizeCatalogImage(value) {
  const source = imageSource(value);
  if (!source) return Promise.resolve(null);
  const id = sourceId(source);
  if (pending.has(id)) return pending.get(id);
  const work = writer.then(async () => {
    for (const directory of [publicDir, ...["originals", "sources", "content"].map((name) => path.join(root, name))]) {
      await fs.mkdir(directory, { recursive: true });
    }
    return convert(source, id);
  }).finally(() => pending.delete(id));
  pending.set(id, work);
  writer = work.catch(() => {});
  return work;
}

const jobs = path.join(root, "jobs");

async function enqueueCatalogImages(values) {
  const sources = new Map(values.flatMap((value) => {
    const source = imageSource(value);
    return source ? [[sourceId(source), source.key]] : [];
  }));
  if (!sources.size) return;
  await fs.mkdir(jobs, { recursive: true });
  for (const [id, source] of sources) {
    if (await readManifest("sources", id) || await readManifest("jobs", id)) continue;
    await writeAtomic(jobs, `${id}.json`, JSON.stringify({ source, failures: 0, retryAt: 0 }));
  }
}

function startCatalogImageWorker() {
  if (process.env.CATALOG_IMAGE_WORKER_ENABLED === "false") return { stop() {} };
  let stopped = false;
  let active = Promise.resolve();
  let timer;

  async function run() {
    await fs.mkdir(jobs, { recursive: true });
    const files = await fs.opendir(jobs);
    let processed = 0;
    for await (const file of files) {
      if (stopped || processed >= 12) break;
      if (!file.isFile() || !/^[a-f0-9]{64}\.json$/.test(file.name)) continue;
      const id = file.name.slice(0, -5);
      const job = await readManifest("jobs", id);
      if (!job || job.retryAt > Date.now()) continue;
      processed += 1;
      try {
        await optimizeCatalogImage(job.source);
        await fs.rm(path.join(jobs, file.name), { force: true });
      } catch (error) {
        const failures = job.failures + 1;
        const retryAt = Date.now() + Math.min(3_600_000, 30_000 * 2 ** Math.min(failures, 7));
        await writeAtomic(jobs, file.name, JSON.stringify({ ...job, failures, retryAt }));
        console.warn("Catalog image optimization will retry:", error.code || error.message);
      }
    }
  }

  function poll() {
    active = run().catch((error) => {
      console.warn("Catalog image queue unavailable:", error.code || error.name);
    }).finally(() => {
      if (!stopped) {
        timer = setTimeout(poll, 15_000);
        timer.unref();
      }
    });
  }
  poll();
  return { stop() { stopped = true; clearTimeout(timer); return active; } };
}

async function findCatalogImage(value) {
  const source = imageSource(value);
  if (!source) return null;
  try {
    const asset = await readManifest("sources", sourceId(source));
    return asset?.base ? asset : null;
  } catch {
    return null;
  }
}

async function storefrontImage(value, asset) {
  if (!value || !/(?:cjdropshipping|cjpacket)\.[a-z]+|\/uploads\/cj-/i.test(value)) return value;
  if (asset) return `${asset.base}-${asset.widths.at(-1)}.webp`;

  const source = imageSource(value);
  if (!source) return null;
  const id = sourceId(source);
  const directory = path.join(root, "references");
  try {
    if (!await readManifest("references", id)) {
      await fs.mkdir(directory, { recursive: true });
      await writeAtomic(directory, `${id}.json`, JSON.stringify({ source: source.key }));
    }
    return `${originalPath}/${id}`;
  } catch (error) {
    console.warn("Unable to register catalog image fallback:", error.code || error.name);
    return null;
  }
}

async function findStorefrontImage(value) {
  return storefrontImage(value, await findCatalogImage(value));
}

const originalReads = new Map();

async function readRegisteredOriginal(id) {
  const reference = await readManifest("references", id);
  const source = imageSource(reference?.source);
  if (!source || sourceId(source) !== id) return null;
  const image = await readValidatedImage(source);
  await enqueueCatalogImages([source.key]).catch((error) => {
    console.warn("Unable to queue storefront catalog image:", error.code || error.name);
  });
  return image;
}

async function readStorefrontOriginal(id) {
  if (!sourceKey.test(id)) return null;
  if (originalReads.has(id)) return originalReads.get(id);
  const read = readRegisteredOriginal(id).finally(() => originalReads.delete(id));
  originalReads.set(id, read);
  return read;
}

module.exports = { downloadCatalogImage, enqueueCatalogImages, findCatalogImage, findStorefrontImage, imageSource, optimizeCatalogImage, originalPath, publicDir, publicPath, readStorefrontOriginal, startCatalogImageWorker, storefrontImage, variantFile };
