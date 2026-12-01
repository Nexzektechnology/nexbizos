import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeReceiptConfig,
  receiptPresets,
  receiptPrintStyles,
  renderReceipt,
} from "../public/receipt.js";

test("receipt formats, custom dimensions and bounded print styles", () => {
  assert.equal(normalizeReceiptConfig({format:'a4',orientation:'landscape'}).width,297);
  for (const [format, preset] of Object.entries(receiptPresets)) {
    const config = normalizeReceiptConfig({ format, width: 100, height: 150 });
    assert.equal(config.width, format === "custom" ? 100 : preset.width);
    assert.equal(config.height, format === "custom" ? 150 : preset.height || 0);
    assert.ok(
      receiptPrintStyles(config).includes(
        `width:${config.width - 2 * config.margin}mm`,
      ),
    );
  }
  const hostile = normalizeReceiptConfig({
    format: "<script>",
    width: "80;display:none",
    height: Infinity,
    margin: 1000,
    fontSize: 0,
  });
  assert.equal(hostile.format, "thermal80");
  assert.equal(hostile.width, 80);
  assert.equal(hostile.margin, 2);
  assert.equal(hostile.fontSize, 11);
  assert.equal(
    normalizeReceiptConfig({ format: "custom", width: 40, margin: 30 }).margin,
    5,
  );
});

test("receipt rendering escapes configurable text and preserves sale amounts", () => {
  const sale = {
    id: "abcdefgh-test",
    created: "2026-12-01T10:00:00Z",
    status: "completed",
    total: 1000,
    paid: 1000,
    tendered: 1500,
    change: 500,
    items: [{ name: "Test item", sku: "SCAN-1", quantity: 2, price: 500 }],
  };
  const input = {
    sale,
    business: { name: "Test shop", currency: "NGN" },
    customer: "Test customer",
    outstanding: 0,
    refunded: 0,
  };
  const receipt = renderReceipt({
    ...input,
    config: {
      format: "a4",
      heading: "<img src=x onerror=alert(1)>",
      footer: "<script>bad</script>",
      showSku: true,
    },
  });
  assert.ok(receipt.includes("&lt;img"));
  assert.ok(!receipt.includes("<script>"));
  assert.ok(receipt.includes("SCAN-1"));
  assert.ok(receipt.includes("Change given"));
  const minimal = renderReceipt({
    ...input,
    config: {
      showLogo: false,
      showCustomer: false,
      showSku: false,
      footer: "",
    },
  });
  assert.ok(!minimal.includes("receipt-logo"));
  assert.ok(!minimal.includes("Test customer"));
  assert.ok(!minimal.includes("SCAN-1"));
});
