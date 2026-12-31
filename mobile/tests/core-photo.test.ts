import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validatePhotoHeader,
  resolutionWarning,
  MAX_PHOTO_BYTES,
} from "../src/photo/validation.ts";
test("photo type and actual signature must agree", () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.doesNotThrow(() => validatePhotoHeader("image/png", 100, png));
  assert.throws(() => validatePhotoHeader("image/jpeg", 100, png));
  assert.equal(validatePhotoHeader("image/svg+xml", 100, png), "image/png");
  assert.throws(() =>
    validatePhotoHeader("image/png", 100, new Uint8Array([1, 2, 3])),
  );
  assert.doesNotThrow(() =>
    validatePhotoHeader("image/jpeg", 100, new Uint8Array([255, 216, 255])),
  );
  assert.doesNotThrow(() =>
    validatePhotoHeader(
      "image/webp",
      100,
      new TextEncoder().encode("RIFF0000WEBP"),
    ),
  );
});
test("picker photos use their file signatures when the label is untrusted", () => {
  const jpeg = new Uint8Array([255, 216, 255]);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const webp = new TextEncoder().encode("RIFF0000WEBP");
  assert.equal(validatePhotoHeader(undefined, jpeg.length, jpeg), "image/jpeg");
  assert.equal(validatePhotoHeader(undefined, png.length, png), "image/png");
  assert.equal(validatePhotoHeader(undefined, webp.length, webp), "image/webp");
  assert.throws(() => validatePhotoHeader(undefined, 12, new TextEncoder().encode("<svg/>")), /JPEG, PNG or WebP/);
  assert.throws(() => validatePhotoHeader("image/png", jpeg.length, jpeg), /do not match/);
});
test("local size limits and resolution warnings are explicit", () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.throws(() => validatePhotoHeader("image/png", 0, png));
  assert.throws(() =>
    validatePhotoHeader("image/png", MAX_PHOTO_BYTES + 1, png),
  );
  assert.match(resolutionWarning(300, 900), /not a Pruna requirement/);
  assert.equal(resolutionWarning(1000, 1200), "");
});
