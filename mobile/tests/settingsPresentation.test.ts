import assert from "node:assert/strict";
import test from "node:test";
import {
  parseMerchantReadiness,
  shopifyDomain,
  stackSettingsControls,
} from "../src/settingsPresentation.ts";

test("settings controls stack on narrow screens and at larger text sizes", () => {
  assert.equal(stackSettingsControls(320, 1), true);
  assert.equal(stackSettingsControls(359, 1), true);
  assert.equal(stackSettingsControls(390, 1.3), true);
  assert.equal(stackSettingsControls(768, 2), true);
  assert.equal(stackSettingsControls(390, 1), false);
  assert.equal(stackSettingsControls(768, 1), false);
  assert.equal(stackSettingsControls(0, 1), true);
  assert.equal(stackSettingsControls(Number.NaN, Number.NaN), false);
});

test("merchant domain checks remain format-only and accept canonical Shopify hosts", () => {
  assert.deepEqual(shopifyDomain("  MY-BRAND.myshopify.com  "), {
    host: "my-brand.myshopify.com",
    valid: true,
  });
  assert.equal(shopifyDomain("a.myshopify.com").valid, true);
  assert.equal(shopifyDomain(`${"a".repeat(63)}.myshopify.com`).valid, true);
  for (const host of [
    "",
    "https://a.myshopify.com",
    "a.myshopify.com/",
    "a.myshopify.com:443",
    "a.myshopify.com.evil.com",
    "a.b.myshopify.com",
    "-a.myshopify.com",
    "a-.myshopify.com",
    "my-brand.com",
    `${"a".repeat(64)}.myshopify.com`,
  ]) {
    assert.equal(shopifyDomain(host).valid, false, host);
  }
});

test("merchant readiness validates the Worker response", () => {
  const blocked = { ready: false, connected: false, published: false, blockers: ["Configure OAuth"] };
  const published = { ready: true, connected: true, published: true, blockers: [] };
  assert.deepEqual(parseMerchantReadiness(blocked), blocked);
  assert.deepEqual(parseMerchantReadiness(published), published);
  for (const response of [
    null,
    [],
    "ready",
    {},
    { ...blocked, connected: 0 },
    { ...blocked, published: undefined },
    { ...blocked, blockers: [1] },
    { ...blocked, blockers: undefined },
    { ...blocked, ready: "false" },
  ]) {
    assert.throws(
      () => parseMerchantReadiness(response),
      /Invalid readiness response/,
    );
  }
});
