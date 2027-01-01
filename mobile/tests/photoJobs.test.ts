import assert from "node:assert/strict";
import test from "node:test";
import {
  hasPendingSubmission,
  releaseSubmission,
  reserveSubmission,
  pollJob,
  pollJobOnce,
  validJobId,
  tryOnFailure,
  tryOnLimitMessage,
} from "../src/photo/jobs.ts";
import { createTryOnSession, verifyProfileAccount } from "../src/profileSession.ts";
const sleep = async () => {};
test("poll success uses fixed backend status path and never submits", async () => {
  const paths: string[] = [];
  assert.equal(
    await pollJob({
      id: "test-1",
      active: () => true,
      sleep,
      read: async (p) => {
        paths.push(p);
        return {
          ok: true,
          json: async () => ({
            status: paths.length === 2 ? "succeeded" : "processing",
          }),
        };
      },
    }),
    "succeeded",
  );
  assert.deepEqual(paths, ["/api/try-on/test-1", "/api/try-on/test-1"]);
});
test("polling is bounded and surfaces failure", async () => {
  let calls = 0;
  assert.equal(
    await pollJob({
      id: "id",
      active: () => true,
      sleep,
      read: async () => {
        calls++;
        return { ok: true, json: async () => ({ status: "processing" }) };
      },
    }),
    "timeout",
  );
  assert.equal(calls, 60);
  assert.equal(
    await pollJob({
      id: "id",
      active: () => true,
      sleep,
      read: async () => ({
        ok: true,
        json: async () => ({ status: "failed" }),
      }),
    }),
    "failed",
  );
  assert.equal(
    await pollJob({
      id: "id",
      active: () => true,
      sleep,
      read: async () => ({
        ok: true,
        json: async () => ({ status: "canceled" }),
      }),
    }),
    "failed",
  );
});
test("overlapping polls for the same account/product/job share one Worker status poll", async () => {
  let calls = 0;
  const options = {
    id: "shared-job",
    active: () => true,
    sleep,
    read: async (path: string) => {
      calls++;
      assert.equal(path, "/api/try-on/shared-job");
      return {
        ok: true,
        json: async () => ({ status: "succeeded" }),
      };
    },
  };

  assert.deepEqual(
    await Promise.all([
      pollJobOnce("account-a", "product-a", options),
      pollJobOnce("account-a", "product-a", options),
    ]),
    ["succeeded", "succeeded"],
  );
  assert.equal(calls, 1);
});
test("leaving prevents requests and ignores late status", async () => {
  let active = false;
  assert.equal(
    await pollJob({
      id: "id",
      active: () => active,
      sleep,
      read: async () => {
        throw Error("must not read");
      },
    }),
    "stopped",
  );
  active = true;
  assert.equal(
    await pollJob({
      id: "id",
      active: () => active,
      sleep,
      read: async () => {
        active = false;
        return { ok: true, json: async () => ({ status: "succeeded" }) };
      },
    }),
    "stopped",
  );
});
test("untrusted identifiers fail before any read and pending submissions remain in memory", async () => {
  assert.equal(validJobId("../private"), false);
  await assert.rejects(
    pollJob({
      id: "../private",
      active: () => true,
      sleep,
      read: async () => {
        throw Error("must not read");
      },
    }),
    /Invalid job/,
  );
  assert.equal(reserveSubmission("account-a", "garment"), true);
  assert.equal(hasPendingSubmission("account-a", "garment"), true);
  releaseSubmission("account-a", "garment");
});

test("submission locks are isolated by verified account and product", async () => {
  assert.equal(reserveSubmission("account-a", "same-garment"), true);
  assert.equal(reserveSubmission("account-a", "same-garment"), false);
  await Promise.resolve();
  assert.equal(reserveSubmission("account-a", "same-garment"), false);
  assert.equal(reserveSubmission("account-b", "same-garment"), true);
  assert.equal(hasPendingSubmission("account-a", "same-garment"), true);
  assert.equal(hasPendingSubmission("account-b", "same-garment"), true);
  releaseSubmission("account-b", "same-garment");
  assert.equal(hasPendingSubmission("account-a", "same-garment"), true);
  releaseSubmission("account-a", "same-garment");
});

// Execute the screen's real submission coordinator with all native/network
// boundaries injected. No account, file, provider or timer delay is exercised.
import fs from "node:fs";
import ts from "typescript";
function submissionHarness(
  outcome: "succeeded" | "failed" | "timeout" | "local-error" | "download-error" | "unauthorized" | "upload-error" | "duplicate-409" | "other-409",
  contentType?: string,
) {
  const source = ts.createSourceFile(
    "AccountScreens.tsx",
    fs.readFileSync(
      new URL("../src/AccountScreens.tsx", import.meta.url),
      "utf8",
    ),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const screen = source.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) && node.name?.text === "SavedTryOn",
  );
  assert.ok(screen && ts.isFunctionDeclaration(screen) && screen.body);
  const run = screen.body.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "run",
  );
  assert.ok(run);
  const code = ts.transpile(run.getText(source), {
    target: ts.ScriptTarget.ES2022,
  });
  const product = {
    id: "retry-" + outcome,
    image: "https://cdn.shopify.com/example.jpg",
    name: "A real garment",
    brandName: "A real brand",
  };
  let posts = 0;
  const events: string[] = [];
  let message = "";
  let inspectedHeader: string | undefined;
  let appendedPhoto: { name: string; type: string } | undefined;
  const session = createTryOnSession();
  const ticket = session.bind("account-a");
  const env: Record<string, any> = {
    accountTicket: { current: ticket },
    tryOnSession: session,
    verifyProfileAccount: (read: any, active: any) => verifyProfileAccount(read, active, session),
    product,
    ready: true,
    consent: true,
    submitted: { current: null },
    alive: { current: true },
    resultTicket: { current: null },
    abort: { current: new AbortController() },
    temporary: { current: null },
    download: { current: null },
    hasPendingSubmission,
    reserveSubmission,
    releaseSubmission,
    tryOnFailure,
    tryOnLimitMessage,
    validJobId,
    saveTryOnSubmitting: async (accountId: string, productId: string) => {
      assert.equal(accountId, ticket.accountId);
      assert.equal(productId, product.id);
      events.push("marker");
    },
    saveTryOnRunning: async (
      accountId: string,
      productId: string,
      jobId: string,
    ) => {
      assert.equal(accountId, ticket.accountId);
      assert.equal(productId, product.id);
      assert.equal(jobId, "fake-job");
      events.push("running");
    },
    removeTryOnJob: async (accountId: string, productId: string) => {
      assert.equal(accountId, ticket.accountId);
      assert.equal(productId, product.id);
      events.push("remove");
    },
    MAX_PHOTO_BYTES: 10 * 1024 * 1024,
    setBusy: () => {},
    setResult: () => {},
    setMessage: (text: string) => { message = text; },
    setStatusError: () => {},
    setPreviewError: () => {},
    errorText: (e: Error) => e.message,
    safeGarmentUrl: (uri: string) => uri,
    apiUrl: (path: string) => "https://app.example" + path,
    FS: {
      cacheDirectory: "file:///test/",
      FileSystemSessionType: { FOREGROUND: 1 },
      createDownloadResumable: (_uri: string, _target: string, options: { sessionType: number }) => {
        assert.equal(options.sessionType, 1);
        return {
          downloadAsync: async () => {
            if (outcome === "download-error") throw Error("Native download implementation details");
            return {
              status: 200,
              headers: contentType === undefined ? {} : { "content-type": contentType },
            };
          },
          cancelAsync: async () => {},
        };
      },
      deleteAsync: async () => {},
    },
    inspectFile: async (_target: string, header?: string) => {
      inspectedHeader = header;
      if (outcome === "local-error") throw Error("Local validation failure");
      return { width: 10, height: 10, type: "image/jpeg" };
    },
    appendPhoto: (_form: FormData, _key: string, photo: { name: string; type: string }) => {
      appendedPhoto = photo;
    },
    apiFetch: async (path: string) => {
      if (path === "/api/auth/me") return { ok: true, status: 200, json: async () => ({ id: "account-a" }) };
      if (path === "/api/try-on/me") {
        posts++;
        events.push("post");
      }
      if (outcome === "upload-error") return Response.json({
        code: "try_on_upload_failed",
        message: "Image upload failed before generation. Please try again.",
      }, {status:503});
      if (outcome === "duplicate-409") return Response.json({
        code: "try_on_already_submitted",
        message: "An identical try-on is starting or its outcome is unknown. Check again later.",
      }, {status:409});
      if (outcome === "other-409") return Response.json({message:"Add a photo first."}, {status:409});
      return {
        ok: outcome !== "unauthorized",
        status: outcome === "unauthorized" ? 401 : 200,
        json: async () => ({ id: "fake-job" }),
      };
    },
    pollJobOnce: async () => {
      events.push("poll");
      return outcome;
    },
  };
  env.clearResult = () => {
    env.resultTicket.current = null;
    env.setResult("");
  };
  env.displayResult = (jobId: string, ticket: { accountId: string }) => {
    env.resultTicket.current = ticket;
    env.setResult(jobId);
  };
  const execute = new Function("env", `with(env){${code};return run;}`)(
    env,
  ) as () => Promise<void>;
  return {
    env,
    execute,
    posts: () => posts,
    events: () => events,
    message: () => message,
    inspectedHeader: () => inspectedHeader,
    appendedPhoto: () => appendedPhoto,
  };
}
test("a garment download error is recoverable without starting a job", async () => {
  const h = submissionHarness("download-error");
  await h.execute();
  assert.equal(h.posts(), 0);
  assert.equal(hasPendingSubmission("account-a", h.env.product.id), false);
  assert.equal(h.env.submitted.current, null);
  assert.match(h.message(), /Check your connection and try again/);
  assert.doesNotMatch(h.message(), /implementation details/);
});
test("screen enables explicit retry only after definite safe outcomes", async () => {
  for (const outcome of [
    "succeeded",
    "failed",
    "local-error",
    "upload-error",
    "unauthorized",
  ] as const) {
    const h = submissionHarness(outcome);
    await h.execute();
    assert.equal(h.env.submitted.current, null, outcome);
    assert.equal(hasPendingSubmission("account-a", h.env.product.id), false, outcome);
    await h.execute();
    assert.equal(h.posts(), outcome === "local-error" ? 0 : outcome === "unauthorized" ? 1 : 2, outcome);
  }
});
test("screen timeout retains uncertainty lock and blocks another paid submission", async () => {
  const h = submissionHarness("timeout");
  await h.execute();
  assert.equal(h.env.submitted.current, "account-a");
  assert.equal(hasPendingSubmission("account-a", h.env.product.id), true);
  assert.equal(reserveSubmission("account-b", h.env.product.id), true);
  assert.equal(hasPendingSubmission("account-a", h.env.product.id), true);
  releaseSubmission("account-b", h.env.product.id);
  await h.execute();
  assert.equal(h.posts(), 1);
  releaseSubmission("account-a", h.env.product.id);
});

test("duplicate 409 retains the submission lock while other 409 responses remain retryable", async () => {
  const duplicate = submissionHarness("duplicate-409");
  await duplicate.execute();
  assert.deepEqual(duplicate.events(), ["marker", "post"]);
  assert.equal(duplicate.env.submitted.current, "account-a");
  assert.equal(hasPendingSubmission("account-a", duplicate.env.product.id), true);
  assert.match(duplicate.message(), /outcome is unknown/);
  await duplicate.execute();
  assert.equal(duplicate.posts(), 1);
  releaseSubmission("account-a", duplicate.env.product.id);

  const other = submissionHarness("other-409");
  await other.execute();
  assert.equal(other.env.submitted.current, null);
  assert.equal(hasPendingSubmission("account-a", other.env.product.id), false);
  assert.match(other.message(), /Save your full-body photo first/);
});

test("missing and generic garment content types use the validated image type in multipart data", async () => {
  for (const header of [undefined, "application/octet-stream", "application/x-image"]) {
    const h = submissionHarness("succeeded", header);
    await h.execute();
    assert.equal(h.inspectedHeader(), header);
    assert.equal(h.appendedPhoto()?.name, "garment.jpg");
    assert.equal(h.appendedPhoto()?.type, "image/jpeg");
    releaseSubmission("account-a", h.env.product.id);
  }
});

test("503 pre-generation upload errors show the backend message and allow retry", async () => {
  const h = submissionHarness("upload-error");
  await h.execute();
  assert.match(
    h.message(),
    /^Image upload failed before generation\. Please try again\./,
  );
  assert.equal(h.env.submitted.current, null);
  assert.equal(hasPendingSubmission("account-a", h.env.product.id), false);
});

test("only confirmed success enters the account-scoped session gallery", async () => {
  for (const outcome of ["succeeded", "failed", "timeout", "local-error", "unauthorized"] as const) {
    const h = submissionHarness(outcome);
    await h.execute();
    const looks = h.env.tryOnSession.read(h.env.accountTicket.current);
    assert.equal(looks.length, outcome === "succeeded" ? 1 : 0, outcome);
    if (outcome === "succeeded")
      assert.deepEqual(h.events(), ["marker", "post", "running", "poll", "remove"]);
    if (looks.length) {
      assert.equal(looks[0].jobId, "fake-job");
      assert.equal(looks[0].productName, "A real garment");
      assert.deepEqual(Object.keys(looks[0]).sort(), ["brandName", "completedAt", "jobId", "productId", "productName"]);
    }
    releaseSubmission("account-a", h.env.product.id);
  }
});

test("account switch after success hides the result instead of attributing it to another account", async () => {
  const h = submissionHarness("succeeded");
  const original = h.env.apiFetch;
  let checks = 0;
  h.env.apiFetch = async (path: string) => {
    if (path === "/api/auth/me" && ++checks > 1)
      return { ok: true, status: 200, json: async () => ({ id: "account-b" }) };
    return original(path);
  };
  let displayed = 0;
  h.env.setResult = () => { displayed++; };
  await h.execute();
  assert.equal(h.posts(), 1);
  assert.equal(h.env.tryOnSession.read(h.env.accountTicket.current).length, 0);
  assert.equal(displayed, 1, "only the initial result reset, never a result URL");
  assert.equal(hasPendingSubmission("account-a", h.env.product.id), true);
  assert.ok(!h.events().includes("remove"));
  releaseSubmission("account-a", h.env.product.id);
});

test("leaving during final identity verification never records or displays a result", async () => {
  const h = submissionHarness("succeeded");
  const original = h.env.apiFetch;
  let checks = 0;
  h.env.apiFetch = async (path: string) => {
    if (path === "/api/auth/me" && ++checks > 1) h.env.alive.current = false;
    return original(path);
  };
  let displayed = 0;
  h.env.setResult = () => { displayed++; };
  await h.execute();
  assert.equal(h.env.tryOnSession.read(h.env.accountTicket.current).length, 0);
  assert.equal(displayed, 1);
});


test("compact saved-photo screen keeps every generation gate before any request", async () => {
  const blockers = [
    (env: any) => { env.product = undefined; },
    (env: any) => { env.ready = false; },
    (env: any) => { env.consent = false; },
    (env: any) => { env.submitted.current = "account-a"; },
    (env: any) => { env.alive.current = false; },
    (env: any) => { reserveSubmission("account-a", env.product.id); },
  ];
  for (const block of blockers) {
    const h = submissionHarness("succeeded");
    const id = h.env.product.id;
    let reads = 0;
    const original = h.env.apiFetch;
    h.env.apiFetch = async (path: string) => { reads++; return original(path); };
    block(h.env);
    await h.execute();
    assert.equal(reads, 0);
    assert.equal(h.posts(), 0);
    assert.equal(h.env.tryOnSession.read(h.env.accountTicket.current).length, 0);
    releaseSubmission("account-a", id);
  }
});
