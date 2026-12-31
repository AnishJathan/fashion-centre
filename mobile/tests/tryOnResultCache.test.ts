import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanupStaleTryOnResultFiles,
  createOnceCleanup,
  type StaleTryOnResultFile,
} from "../src/photo/tryOnResultCache.ts";

function fakeFile(name: string, exists = true, failDelete = false) {
  return {
    name,
    exists,
    deleted: false,
    delete() {
      if (failDelete) throw Error("delete failed");
      this.deleted = true;
    },
  };
}

test("startup cleanup deletes only existing files with the exact result prefix", () => {
  const stale = fakeFile("fc-try-on-result-old.jpg");
  const unrelated = fakeFile("fc-profile-photo.jpg");
  const missing = fakeFile("fc-try-on-result-gone.jpg", false);
  const directory = fakeFile("fc-try-on-result-folder", true);
  const errors: string[] = [];

  cleanupStaleTryOnResultFiles(
    [stale, unrelated, missing, directory],
    (entry): entry is StaleTryOnResultFile =>
      entry === stale || entry === unrelated || entry === missing,
    (name) => errors.push(name),
  );

  assert.equal(stale.deleted, true);
  assert.equal(unrelated.deleted, false);
  assert.equal(missing.deleted, false);
  assert.equal(directory.deleted, false);
  assert.deepEqual(errors, []);
});

test("a failed deletion is reported without stopping cleanup of other result files", () => {
  const failed = fakeFile("fc-try-on-result-failed.jpg", true, true);
  const broken = {
    name: "fc-try-on-result-stat-failed.jpg",
    get exists(): boolean {
      throw Error("stat failed");
    },
    delete() {
      throw Error("must not delete after failed stat");
    },
  };
  const next = fakeFile("fc-try-on-result-next.jpg");
  const errors: string[] = [];

  cleanupStaleTryOnResultFiles(
    [failed, broken, next],
    (entry): entry is StaleTryOnResultFile =>
      entry === failed || entry === broken || entry === next,
    (name) => errors.push(name),
  );

  assert.deepEqual(errors, [failed.name, broken.name]);
  assert.equal(next.deleted, true);
});

test("startup cleanup runs once for concurrent callers and contains cleanup errors", async () => {
  let calls = 0;
  const errors: unknown[] = [];
  const prepare = createOnceCleanup(
    () => {
      calls++;
      throw Error("cache unavailable");
    },
    (error) => errors.push(error),
  );

  await Promise.all([prepare(), prepare(), prepare()]);
  await prepare();

  assert.equal(calls, 1);
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /cache unavailable/);
});
