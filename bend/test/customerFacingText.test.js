const test = require("node:test");
const assert = require("node:assert/strict");
const { hideSupplierBranding, publicShippingOption, matchesShippingService } = require("../utils/customerFacingText");

test("customer shipping quotes round trip without revealing the carrier service name", () => {
  const option = {
    logisticName: "CJPacket Express", label: "CJPacket Express", cost: 5.75,
    window: "4–6 business days", currency: "USD", fromCountryCode: "US",
  };
  const quote = publicShippingOption(option);
  assert.match(quote.logisticName, /^service-[a-f0-9]{64}$/);
  assert.equal(quote.label, "Express");
  assert.equal(quote.cost, 5.75);
  assert.equal(quote.window, "4–6 business days");
  assert.equal(quote.method, quote.logisticName);
  assert.ok(matchesShippingService(option.logisticName, quote.method));
  assert.ok(matchesShippingService(option.logisticName, "cjpacket express"));
  assert.ok(!matchesShippingService("CJPacket Standard", quote.method));
});

test("supplier links and tracking labels are removed while other carriers still appear", () => {
  assert.equal(hideSupplierBranding("CJ Logistics", "Carrier assigned at dispatch"), "Carrier assigned at dispatch");
  assert.equal(hideSupplierBranding("CJ Drop-Shipping UPS"), "UPS");
  assert.equal(hideSupplierBranding("In transit https://track.cjpacket.com/parcel"), "In transit");
  assert.equal(hideSupplierBranding("USPS"), "USPS");
});
