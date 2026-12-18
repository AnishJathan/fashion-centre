import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyStylePreferences,
  parseStylePreferences,
  validateStylePreferences,
} from "../src/styleAnalysis.ts";

test("creates valid default style preferences", () => {
  const preferences = emptyStylePreferences();

  assert.equal(preferences.version, 1);
  assert.deepEqual(preferences.occasions, []);
  assert.deepEqual(preferences.styles, []);
  assert.equal(preferences.comfortVsLooks, 3);
  assert.equal(validateStylePreferences(preferences), true);
});

test("parses valid saved style preferences", () => {
  const preferences = emptyStylePreferences();

  assert.deepEqual(
    parseStylePreferences(JSON.stringify(preferences)),
    preferences,
  );
});

test("rejects invalid or corrupted style preferences", () => {
  assert.equal(parseStylePreferences("{invalid json"), null);
  assert.equal(parseStylePreferences(null), null);
  assert.equal(validateStylePreferences({ version: 2 }), false);
});
