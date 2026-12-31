import {
  NativeStorage,
  type StorageAdapter,
} from "../core/storage.ts";
import { validJobId } from "./jobs.ts";

export const TRY_ON_JOB_STORAGE_KEY = "fc.try-on-jobs.v1";

export class TryOnJobStorageRecoveryError extends Error {
  constructor() {
    super(
      "Saved Try-On job records are invalid or unsupported. No new try-on request will be sent until the records can be recovered.",
    );
    this.name = "TryOnJobStorageRecoveryError";
  }
}

type SubmittingRecord = {
  accountId: string;
  productId: string;
  state: "submitting";
  timestamp: number;
};

type RunningRecord = {
  accountId: string;
  productId: string;
  state: "running";
  jobId: string;
  timestamp: number;
};

export type TryOnJobRecord = SubmittingRecord | RunningRecord;

type Envelope = {
  version: 1;
  records: TryOnJobRecord[];
};

export type TryOnJobStore = ReturnType<typeof createTryOnJobStore>;

const emptyEnvelope = (): Envelope => ({ version: 1, records: [] });

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: string[]) {
  const actual = Object.keys(value).sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

function validIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 500 &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function parseRecord(value: unknown): TryOnJobRecord {
  if (!isObject(value)) throw new Error("Invalid Try-On job record.");

  if (
    !validIdentifier(value.accountId) ||
    !validIdentifier(value.productId) ||
    typeof value.timestamp !== "number" ||
    !Number.isSafeInteger(value.timestamp) ||
    value.timestamp < 0
  ) {
    throw new Error("Invalid Try-On job record.");
  }

  if (
    value.state === "submitting" &&
    hasExactKeys(value, ["accountId", "productId", "state", "timestamp"])
  ) {
    return {
      accountId: value.accountId,
      productId: value.productId,
      state: "submitting",
      timestamp: value.timestamp,
    };
  }

  if (
    value.state === "running" &&
    hasExactKeys(value, [
      "accountId",
      "jobId",
      "productId",
      "state",
      "timestamp",
    ]) &&
    validJobId(value.jobId)
  ) {
    return {
      accountId: value.accountId,
      productId: value.productId,
      state: "running",
      jobId: value.jobId,
      timestamp: value.timestamp,
    };
  }

  throw new Error("Invalid Try-On job record.");
}

function parseEnvelope(raw: string | null): Envelope {
  if (raw === null) return emptyEnvelope();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isObject(parsed) ||
      !hasExactKeys(parsed, ["records", "version"]) ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.records)
    ) {
      throw new Error("Unsupported or invalid Try-On job storage.");
    }

    const records = parsed.records.map(parseRecord);
    const identities = new Set<string>();
    for (const record of records) {
      const identity = record.accountId + "\u0000" + record.productId;
      if (identities.has(identity))
        throw new Error("Duplicate Try-On job record.");
      identities.add(identity);
    }

    return { version: 1, records };
  } catch {
    throw new TryOnJobStorageRecoveryError();
  }
}

function assertIdentifiers(accountId: string, productId?: string): void {
  if (!validIdentifier(accountId))
    throw new Error("A verified account ID is required.");
  if (productId !== undefined && !validIdentifier(productId))
    throw new Error("A valid product ID is required.");
}

export function createTryOnJobStore(adapter: StorageAdapter) {
  const storage = new NativeStorage(adapter);

  async function readAll(): Promise<Envelope> {
    return storage.readStrict(TRY_ON_JOB_STORAGE_KEY, parseEnvelope);
  }

  async function replaceRecord(record: TryOnJobRecord): Promise<void> {
    await storage.run(async () => {
      const current = await readAll();
      const records = current.records.filter(
        (existing) =>
          existing.accountId !== record.accountId ||
          existing.productId !== record.productId,
      );
      records.push(record);
      await storage.write(TRY_ON_JOB_STORAGE_KEY, {
        version: 1,
        records,
      });
    });
  }

  return {
    async saveSubmitting(
      verifiedAccountId: string,
      productId: string,
    ): Promise<void> {
      assertIdentifiers(verifiedAccountId, productId);
      await replaceRecord({
        accountId: verifiedAccountId,
        productId,
        state: "submitting",
        timestamp: Date.now(),
      });
    },

    async saveRunning(
      verifiedAccountId: string,
      productId: string,
      jobId: string,
    ): Promise<void> {
      assertIdentifiers(verifiedAccountId, productId);
      if (!validJobId(jobId)) throw new Error("Invalid Try-On job ID.");
      await replaceRecord({
        accountId: verifiedAccountId,
        productId,
        state: "running",
        jobId,
        timestamp: Date.now(),
      });
    },

    async readForAccount(
      verifiedAccountId: string,
    ): Promise<TryOnJobRecord[]> {
      assertIdentifiers(verifiedAccountId);
      return storage.run(async () => {
        const current = await readAll();
        return current.records.filter(
          (record) => record.accountId === verifiedAccountId,
        );
      });
    },

    async remove(
      verifiedAccountId: string,
      productId: string,
    ): Promise<void> {
      assertIdentifiers(verifiedAccountId, productId);
      await storage.run(async () => {
        const current = await readAll();
        const records = current.records.filter(
          (record) =>
            record.accountId !== verifiedAccountId ||
            record.productId !== productId,
        );
        await storage.write(TRY_ON_JOB_STORAGE_KEY, {
          version: 1,
          records,
        });
      });
    },

    async clearAccount(verifiedAccountId: string): Promise<void> {
      assertIdentifiers(verifiedAccountId);
      await storage.run(async () => {
        const current = await readAll();
        const records = current.records.filter(
          (record) => record.accountId !== verifiedAccountId,
        );
        await storage.write(TRY_ON_JOB_STORAGE_KEY, {
          version: 1,
          records,
        });
      });
    },
  };
}

const asyncStorageAdapter: StorageAdapter = {
  async getItem(key) {
    const storage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    return storage.getItem(key);
  },
  async setItem(key, value) {
    const storage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    await storage.setItem(key, value);
  },
  async getAllKeys() {
    const storage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    return storage.getAllKeys();
  },
};

const persistentStore = createTryOnJobStore(asyncStorageAdapter);

export const saveTryOnSubmitting = persistentStore.saveSubmitting;
export const saveTryOnRunning = persistentStore.saveRunning;
export const readTryOnJobsForAccount = persistentStore.readForAccount;
export const removeTryOnJob = persistentStore.remove;
export const clearTryOnJobsForAccount = persistentStore.clearAccount;
