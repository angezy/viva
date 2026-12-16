import test from "node:test";
import assert from "node:assert/strict";
import { proxyRequest } from "../src/app/lib/backendProxy.js";

function backend(t) {
  const previous = process.env.BACKEND_URL;
  process.env.BACKEND_URL = "http://backend.test";
  t.after(() => {
    if (previous === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = previous;
  });
}

test("catalog deadline returns 504 without retrying", async (t) => {
  backend(t);
  const signal = AbortSignal.abort(new DOMException("Deadline", "TimeoutError"));
  const timeout = t.mock.method(AbortSignal, "timeout", () => signal);
  t.mock.method(console, "error", () => {});
  const transport = t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(init.signal, signal);
    init.signal.throwIfAborted();
  });
  const res = await proxyRequest(new Request("http://store.test/api/shop"), ["api", "shop"]);
  assert.equal(res.status, 504);
  assert.equal(transport.mock.callCount(), 1);
  assert.equal(timeout.mock.callCount(), 1);
  assert.equal(timeout.mock.calls[0].arguments[0], 8_000);
});

test("ordinary backend connection failures stay 502", async (t) => {
  backend(t);
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("connection reset"); });
  assert.equal((await proxyRequest(new Request("http://store.test/api/shop"), ["api", "shop"])).status, 502);
});

test("catalog keeps query, cookies, cache policy, upstream status and body", async (t) => {
  backend(t);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "http://backend.test/api/shop/catalog?after=2");
    assert.equal(init.headers.get("cookie"), "session=example");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    return new Response("upstream message", { status: 503 });
  });
  const req = new Request("http://store.test/api/shop/catalog?after=2", { headers: { cookie: "session=example" } });
  const res = await proxyRequest(req, ["api", "shop", "catalog"]);
  assert.equal(res.status, 503);
  assert.equal(await res.text(), "upstream message");
});

test("non-catalog GETs and mutations do not get the deadline", async (t) => {
  backend(t);
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(init.signal, undefined);
    return new Response(null, { status: 204 });
  });
  const otherGet = new Request("http://store.test/api/shop/detail");
  const mutation = new Request("http://store.test/api/shop", { method: "POST", body: "{}" });
  assert.equal((await proxyRequest(otherGet, ["api", "shop", "detail"])).status, 204);
  assert.equal((await proxyRequest(mutation, ["api", "shop"])).status, 204);
});

test("a deadline after catalog headers interrupts the response stream", async (t) => {
  backend(t);
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => controller.signal);
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = new ReadableStream({
      start(stream) {
        init.signal.addEventListener("abort", () => stream.error(init.signal.reason), { once: true });
      },
    });
    return new Response(body, { status: 200 });
  });
  const response = await proxyRequest(new Request("http://store.test/api/shop"), ["api", "shop"]);
  assert.equal(response.status, 200);
  const read = response.text();
  controller.abort(new DOMException("Catalog deadline", "TimeoutError"));
  await assert.rejects(read, { name: "TimeoutError" });
});
