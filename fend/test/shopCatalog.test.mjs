import test from "node:test";
import assert from "node:assert/strict";
import { validateShopCatalog } from "../src/app/lib/shopCatalog.mjs";

test("shop accepts real empty catalogs and legacy product field names", () => {
  assert.deepEqual(validateShopCatalog([]), []);
  const rows = [{ PID: 5, Name: "Desk", Description: "Oak" }, { id: "d2", name: "Chair" }];
  assert.equal(validateShopCatalog(rows), rows);
});

test("shop rejects malformed rows before search or rendering can crash", () => {
  for (const rows of [{}, [null], [42], [{ name: 7 }], [{ description: {} }], [{ PID: {} }]]) {
    assert.throws(() => validateShopCatalog(rows), /Unexpected catalog response/);
  }
});
