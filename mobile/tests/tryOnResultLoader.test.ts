import assert from "node:assert/strict";
import test from "node:test";
import { createTryOnSession } from "../src/profileSession.ts";
import {
  createTryOnResultImageLease,
  loadAuthenticatedTryOnResult,
  type TryOnResultFile,
} from "../src/photo/tryOnResultLoader.ts";

const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

function configureApi(fetcher: typeof fetch) {
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test";
  globalThis.fetch = fetcher;
}

function restoreApi() {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined)
    delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
}

function fakeFile(onWrite?: () => void) {
  const file = {
    uri: "file:///cache/try-on-result.jpg",
    written: new Uint8Array(),
    deleted: false,
    async write(value: Uint8Array) {
      file.written = value;
      onWrite?.();
    },
    delete() {
      file.deleted = true;
    },
  };
  return file;
}

test("loads a result through authenticated apiFetch and cleans up its cache file", async () => {
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const controller = new AbortController();
  const file = fakeFile();
  const requests: { input: string; init?: RequestInit }[] = [];

  configureApi(async (input, init) => {
    requests.push({ input: String(input), init });
    return new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
  });
  try {
    const loaded = await loadAuthenticatedTryOnResult(
      "job_123",
      controller.signal,
      () => session.current(ticket),
      () => file,
    );

    assert.ok(loaded);
    assert.equal(
      requests[0].input,
      "https://api.example.test/api/try-on/job_123/result",
    );
    assert.equal(requests[0].init?.credentials, "include");
    assert.equal(requests[0].init?.cache, "no-store");
    assert.equal(requests[0].init?.signal, controller.signal);
    assert.deepEqual(file.written, bytes);
    assert.equal(loaded.uri, file.uri);

    await loaded.cleanup();
    assert.equal(file.deleted, true);
  } finally {
    restoreApi();
  }
});

test("failed authenticated requests and unsupported bodies never create cache files", async () => {
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const controller = new AbortController();
  let created = 0;

  try {
    for (const fetcher of [
      async () => new Response(null, { status: 401 }),
      async () =>
        new Response(bytes, {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      async () => {
        throw new Error("network unavailable");
      },
    ]) {
      configureApi(fetcher as typeof fetch);
      await assert.rejects(
        loadAuthenticatedTryOnResult(
          "job_123",
          controller.signal,
          () => session.current(ticket),
          () => {
            created++;
            return fakeFile();
          },
        ),
      );
    }

    assert.equal(created, 0);
  } finally {
    restoreApi();
  }
});

test("account switching after the response prevents writing any result file", async () => {
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const controller = new AbortController();
  let created = 0;

  configureApi(async () => {
    session.bind("account-b");
    return new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
  });
  try {
    const loaded = await loadAuthenticatedTryOnResult(
      "job_123",
      controller.signal,
      () => session.current(ticket),
      () => {
        created++;
        return fakeFile();
      },
    );

    assert.equal(loaded, null);
    assert.equal(created, 0);
  } finally {
    restoreApi();
  }
});

test("account switching during cache writing deletes the temporary file", async () => {
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const controller = new AbortController();
  let file: ReturnType<typeof fakeFile> | undefined;

  configureApi(async () =>
    new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    }),
  );
  try {
    const loaded = await loadAuthenticatedTryOnResult(
      "job_123",
      controller.signal,
      () => session.current(ticket),
      () => {
        file = fakeFile(() => session.bind("account-b"));
        return file;
      },
    );

    assert.equal(loaded, null);
    assert.equal(file?.deleted, true);
  } finally {
    restoreApi();
  }
});

test("failed writes clean up a partially created cache file", async () => {
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const controller = new AbortController();
  const file: TryOnResultFile & { deleted: boolean } = {
    uri: "file:///cache/partial.jpg",
    deleted: false,
    async write() {
      throw new Error("file write failed");
    },
    delete() {
      file.deleted = true;
    },
  };

  configureApi(async () =>
    new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    }),
  );
  try {
    await assert.rejects(
      loadAuthenticatedTryOnResult(
        "job_123",
        controller.signal,
        () => session.current(ticket),
        () => file,
      ),
      /file write failed/,
    );
    assert.equal(file.deleted, true);
  } finally {
    restoreApi();
  }
});

test("an image file is removed only after native load-end and consumer release", async () => {
  let deletes = 0;
  const lease = createTryOnResultImageLease(
    async () => {
      deletes++;
    },
    (error) => {
      throw error;
    },
  );

  lease.onLoadEnd();
  assert.equal(deletes, 0, "keep the file while the Image still owns it");
  lease.release();
  assert.equal(deletes, 1);

  lease.onLoadEnd();
  lease.release();
  assert.equal(deletes, 1, "cleanup is idempotent");
});

test("an image load error releases the consumer but waits for native completion", async () => {
  let deletes = 0;
  const lease = createTryOnResultImageLease(
    async () => {
      deletes++;
    },
    (error) => {
      throw error;
    },
  );

  lease.onLoadError();
  assert.equal(deletes, 0, "do not delete while native loading may continue");
  lease.onLoadEnd();
  await Promise.resolve();

  assert.equal(deletes, 1);
});

test("an unmount during image loading defers deletion until native load-end", async () => {
  let deletes = 0;
  const lease = createTryOnResultImageLease(
    async () => {
      deletes++;
    },
    (error) => {
      throw error;
    },
  );

  lease.release();
  assert.equal(deletes, 0, "leave uncertain files for a later startup sweep");

  lease.onLoadEnd();
  assert.equal(deletes, 1);
});

test("a retry can release an older image while a later image has its own lease", async () => {
  const deleted: string[] = [];
  const oldImage = createTryOnResultImageLease(
    async () => {
      deleted.push("old");
    },
    (error) => {
      throw error;
    },
  );
  const retriedImage = createTryOnResultImageLease(
    async () => {
      deleted.push("retry");
    },
    (error) => {
      throw error;
    },
  );

  oldImage.release();
  retriedImage.onLoadEnd();
  retriedImage.release();
  assert.deepEqual(deleted, ["retry"]);

  oldImage.onLoadEnd();
  assert.deepEqual(deleted, ["retry", "old"]);
});

test("cleanup failures after image load errors are reported", async () => {
  const errors: unknown[] = [];
  const lease = createTryOnResultImageLease(
    async () => {
      throw Error("delete failed");
    },
    (error) => errors.push(error),
  );

  lease.onLoadError();
  lease.onLoadEnd();
  await Promise.resolve();

  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /delete failed/);
});
