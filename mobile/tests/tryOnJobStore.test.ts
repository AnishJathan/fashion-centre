import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NativeStorage,
  type StorageAdapter,
} from "../src/core/storage.ts";
import {
  createTryOnJobStore,
  TRY_ON_JOB_STORAGE_KEY,
  TryOnJobStorageRecoveryError,
} from "../src/photo/tryOnJobStore.ts";

class MemoryStorage implements StorageAdapter {
  data = new Map<string, string>();
  failWrites = false;

  async getItem(key: string) {
    return this.data.get(key) ?? null;
  }

  async setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("write failed");
    this.data.set(key, value);
  }

  async getAllKeys() {
    return [...this.data.keys()];
  }
}

function decode(adapter: MemoryStorage) {
  return JSON.parse(adapter.data.get(TRY_ON_JOB_STORAGE_KEY) ?? "null");
}

test("persists and reads back submitting records", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await store.saveSubmitting("account-a", "product-a");

  const records = await store.readForAccount("account-a");
  assert.equal(records.length, 1);
  assert.deepEqual(Object.keys(records[0]).sort(), [
    "accountId",
    "productId",
    "state",
    "timestamp",
  ]);
  assert.equal(records[0].accountId, "account-a");
  assert.equal(records[0].productId, "product-a");
  assert.equal(records[0].state, "submitting");
  assert.ok(Number.isSafeInteger(records[0].timestamp));
});

test("persists running records with a valid Worker job ID", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await store.saveRunning("account-a", "product-a", "worker_job-123");

  assert.deepEqual(await store.readForAccount("account-a"), [
    {
      accountId: "account-a",
      productId: "product-a",
      state: "running",
      jobId: "worker_job-123",
      timestamp: (await store.readForAccount("account-a"))[0].timestamp,
    },
  ]);
  assert.deepEqual(Object.keys(decode(adapter)), ["version", "records"]);
  assert.equal(decode(adapter).version, 1);
});

test("rejects invalid job IDs without writing", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  for (const jobId of ["", "../private", "has space", "x".repeat(201)]) {
    await assert.rejects(
      store.saveRunning("account-a", "product-a", jobId),
      /Invalid Try-On job ID/,
    );
  }
  assert.equal(adapter.data.has(TRY_ON_JOB_STORAGE_KEY), false);
});

test("reads records only for the requested account", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await store.saveSubmitting("account-a", "product-a");
  await store.saveRunning("account-b", "product-a", "job-b");

  assert.deepEqual(
    (await store.readForAccount("account-a")).map((record) => record.accountId),
    ["account-a"],
  );
  assert.deepEqual(
    (await store.readForAccount("account-b")).map((record) => record.accountId),
    ["account-b"],
  );
});

test("removes one account/product record without affecting other records", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await store.saveSubmitting("account-a", "product-a");
  await store.saveSubmitting("account-a", "product-b");
  await store.saveSubmitting("account-b", "product-a");
  await store.remove("account-a", "product-a");

  assert.deepEqual(
    (await store.readForAccount("account-a")).map((record) => record.productId),
    ["product-b"],
  );
  assert.equal((await store.readForAccount("account-b")).length, 1);
});

test("failed record deletion rejects and preserves the existing record", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);
  await store.saveRunning("account-a", "product-a", "job-a");
  const prior = adapter.data.get(TRY_ON_JOB_STORAGE_KEY);

  adapter.failWrites = true;
  await assert.rejects(
    store.remove("account-a", "product-a"),
    /write failed/,
  );
  assert.equal(adapter.data.get(TRY_ON_JOB_STORAGE_KEY), prior);
  assert.equal((await store.readForAccount("account-a")).length, 1);
});

test("clears one account without affecting another", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await store.saveSubmitting("account-a", "product-a");
  await store.saveRunning("account-a", "product-b", "job-a");
  await store.saveSubmitting("account-b", "product-a");
  await store.clearAccount("account-a");

  assert.deepEqual(await store.readForAccount("account-a"), []);
  assert.equal((await store.readForAccount("account-b")).length, 1);
});

test("malformed Try-On job storage fails closed and cannot be overwritten", async () => {
  const invalidRecords = [
    "{not-json",
    JSON.stringify({
      version: 2,
      records: [
        {
          accountId: "account-a",
          productId: "product-a",
          state: "submitting",
          timestamp: 100,
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      records: [
        {
          accountId: "account-a",
          productId: "product-a",
          state: "submitting",
          timestamp: 100,
          garmentUrl: "https://example.test/garment.png",
        },
      ],
    }),
  ];

  for (const invalid of invalidRecords) {
    const adapter = new MemoryStorage();
    adapter.data.set(TRY_ON_JOB_STORAGE_KEY, invalid);
    const store = createTryOnJobStore(adapter);

    await assert.rejects(
      store.readForAccount("account-a"),
      (error) => error instanceof TryOnJobStorageRecoveryError,
    );
    await assert.rejects(
      store.saveSubmitting("account-a", "product-b"),
      (error) => error instanceof TryOnJobStorageRecoveryError,
    );
    await assert.rejects(
      store.remove("account-a", "product-a"),
      (error) => error instanceof TryOnJobStorageRecoveryError,
    );

    assert.equal(adapter.data.get(TRY_ON_JOB_STORAGE_KEY), invalid);
    assert.deepEqual([...adapter.data.keys()], [TRY_ON_JOB_STORAGE_KEY]);
  }
});

test("concurrent saves preserve every account/product record", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);

  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      store.saveSubmitting("account-a", "product-" + index),
    ),
  );

  assert.equal((await store.readForAccount("account-a")).length, 20);
});

test("failed writes reject and leave prior records intact", async () => {
  const adapter = new MemoryStorage();
  const store = createTryOnJobStore(adapter);
  await store.saveSubmitting("account-a", "product-a");
  const prior = adapter.data.get(TRY_ON_JOB_STORAGE_KEY);

  adapter.failWrites = true;
  await assert.rejects(
    store.saveSubmitting("account-a", "product-b"),
    /write failed/,
  );
  assert.equal(adapter.data.get(TRY_ON_JOB_STORAGE_KEY), prior);

  adapter.failWrites = false;
  await store.saveSubmitting("account-a", "product-b");
  assert.equal((await store.readForAccount("account-a")).length, 2);
});

test("Try-On job records remain excluded from native backups", async () => {
  const adapter = new MemoryStorage();
  adapter.data.set(TRY_ON_JOB_STORAGE_KEY, '{"version":1,"records":[]}');
  const backup = await new NativeStorage(adapter).backup();

  assert.deepEqual(backup.records, {});
});
