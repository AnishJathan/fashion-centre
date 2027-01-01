import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { defaultCountry } from "../src/phoneCountries.ts";
import { phoneCoverAspect } from "../src/editorial.ts";
import { metrics, pageLayout } from "../src/design.ts";
import { normalisePhone, resolutionWarning, safeGarmentUrl } from "../src/photo/validation.ts";
import { otpFieldMetrics } from "../src/photo/layout.ts";
import { createTryOnSession, verifyProfileAccount } from "../src/profileSession.ts";
import {
  tryOnFailure,
  validJobId,
} from "../src/photo/jobs.ts";
import { TryOnJobStorageRecoveryError } from "../src/photo/tryOnJobStore.ts";

type Element = { type: any; props: Record<string, any>; children: any[] };
type HarnessSavedJob =
  | {
      accountId: string;
      productId: string;
      state: "submitting";
    }
  | {
      accountId: string;
      productId: string;
      state: "running";
      jobId: string;
    };

// Real event handlers with inert native elements and injected account/photo IO.
function componentHarness(
  file: string,
  name: string,
  dependencies: Record<string, any>,
  props: Record<string, any>,
) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const component = source.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name,
  );

  const signedInAccount = source.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "SignedInAccount",
  );

  assert.ok(component, `Component ${name} was not found in ${file}`);

  const componentCode = component.getText(source).replace(/^export\s+/, "");
  const signedInAccountCode = signedInAccount
    ? signedInAccount.getText(source).replace(/^export\s+/, "")
    : "";

  const code = ts.transpileModule(
    `${componentCode}\n${signedInAccountCode}`,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        module: ts.ModuleKind.None,
      },
    },
  ).outputText;

  const values: any[] = [];
  const refs: any[] = [];
  const effects: (() => (() => void) | void)[] = [];
  let valueIndex = 0;
  let refIndex = 0;

  const env = {
    require: (asset: string) => {
      assert.equal(asset, "../assets/editorial/field-wide.jpg");
      return 1;
    },
    metrics,
    phoneCoverAspect,
    defaultCountry,
    pageLayout,
    displayFont: "DMSerifText",

    React: {
      Fragment: "Fragment",
      createElement: (
        type: any,
        props: any,
        ...children: any[]
      ): Element => {
        const elementProps = props || {};
        const elementChildren = children.flat(Infinity);

        if (typeof type === "function") {
          return type({
            ...elementProps,
            children: elementChildren,
          });
        }

        return {
          type,
          props: elementProps,
          children: elementChildren,
        };
      },
    },

    useState: (initial: any) => {
      const index = valueIndex++;
      if (!(index in values)) values[index] = initial;

      return [
        values[index],
        (next: any) => {
          values[index] =
            typeof next === "function" ? next(values[index]) : next;
        },
      ];
    },

    useRef: (initial: any) => {
      const index = refIndex++;
      return (refs[index] ||= { current: initial });
    },

    useEffect: (effect: () => (() => void) | void) => {
      effects.push(effect);
    },

    usePalette: () => ({}),

    ...Object.fromEntries(
      [
        "Screen",
        "View",
        "ScrollView",
        "Pressable",
        "Svg",
        "Path",
        "Heading",
        "Text",
        "Badge",
        "Title",
        "Body",
        "Card",
        "CountryPicker",
        "InlineCountryPicker",
        "GoogleSignInButton",
        "Field",
        "Button",
        "AccountNotice",
        "AccountSection",
        "PhotoPreview",
        "PhotoEditor",
        "ConsentRow",
        "Icon",
        "CameraScanner",
        "SelectedGarment",
        "ActivityIndicator",
        "Image",
        "Modal",
      ].map((value) => [value, value]),
    ),

    ...dependencies,
  };

  const renderComponent = new Function(
    "env",
    `with(env){${code};return ${name};}`,
  )(env);

  const render = () => {
    valueIndex = 0;
    refIndex = 0;
    effects.length = 0;
    return renderComponent(props) as Element;
  };

  return {
    render,
    effects,
    setState: (index: number, value: any) => {
      values[index] = value;
    },
    setRef: (index: number, value: any) => {
      refs[index] = { current: value };
    },
  };
}

function all(tree: Element, type: string): Element[] {
  return [
    tree.type === type ? tree : null,
    ...tree.children.flatMap((child) =>
      child && typeof child === "object" ? all(child, type) : [],
    ),
  ].filter(Boolean) as Element[];
}

function find(tree: Element, type: string, label?: string) {
  const found = all(tree, type).find(
    (node) => label === undefined || node.props.label === label,
  );

  assert.ok(found, `${type}: ${label || "any"}`);
  return found;
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

const content = (tree: Element): string =>
  tree.children
    .map((child) =>
      child && typeof child === "object"
        ? content(child)
        : String(child ?? ""),
    )
    .join(" ");

function modalOpen(tree: Element) {
  return all(tree, "Modal").some((m) => m.props.visible);
}

function modalButton(tree: Element, label: string) {
  const modal = all(tree, "Modal").find((m) => m.props.visible);
  assert.ok(modal, "confirmation modal is open");
  return find(modal, "Button", label);
}

function loginHarness(simulation: boolean) {
  const requests: string[] = [];
  let cleared = 0;

  return {
    requests,
    cleared: () => cleared,

    ...componentHarness(
      "AccountScreens.tsx",
      "Login",
      {
        tryOnSession: {
          clear: () => {
            cleared++;
          },
        },

        useApp: () => ({
          clearStylePreferences: () => {},
        }),

        appleSignInAvailable: async () => false,
        normalisePhone,
        otpFieldMetrics,

        useWindowDimensions: () => ({
          width: 320,
          height: 568,
          fontScale: 1,
        }),

        configuredUrl: (path: string) => path,
        errorText: (error: Error) => error.message,
        setInterval: () => 1,
        clearInterval: () => {},

        apiFetch: async (path: string) => {
          requests.push(path);

          return {
            ok: path !== "/api/auth/me",
            json: async () => ({
              expiresInSeconds: 120,
              resendInSeconds: 30,
              hasPhoto: false,
            }),
          };
        },
      },

      {
        simulation,
        browse: () => {},
        openMerchant: () => {},
      },
    ),
  };
}

test("OTP simulation stays offline through validation, verification and restart", async () => {
  const h = loginHarness(true);
  let screen = h.render();
  const cleanup = h.effects[0]();

  assert.equal(
    find(screen, "Field", "WhatsApp number").props.autoComplete,
    "off",
  );

  assert.equal(find(screen, "Button", "Start demo").props.disabled, true);

  find(screen, "Field", "WhatsApp number").props.onChangeText("123456789");
  find(h.render(), "Button", "Start demo").props.onPress();

  await flush();

  screen = h.render();

  assert.equal(find(screen, "Button", "Verify code").props.disabled, true);

  assert.equal(
    find(screen, "Field", "Six-digit code").props.autoComplete,
    "off",
  );

  find(screen, "Field", "Six-digit code").props.onChangeText("12a3456");
  find(h.render(), "Button", "Verify code").props.onPress();

  await flush();

  screen = h.render();

  assert.equal(all(screen, "PhotoEditor").length, 0);

  find(screen, "Button", "Restart demo").props.onPress();

  assert.ok(find(h.render(), "Field", "WhatsApp number"));
  assert.deepEqual(h.requests, []);

  cleanup?.();
});

test("simulation starts the demo account without a session", async () => {
  const h = loginHarness(true);

  find(h.render(), "Field", "WhatsApp number").props.onChangeText("12");
  find(h.render(), "Button", "Start demo").props.onPress();

  await flush();

  assert.ok(
    all(h.render(), "AccountNotice").some(
      (notice) =>
        notice.props.error && /7–12/.test(notice.props.message),
    ),
  );

  find(h.render(), "Field", "WhatsApp number").props.onChangeText("123456789");
  find(h.render(), "Button", "Start demo").props.onPress();

  await flush();

  assert.ok(
    all(h.render(), "Field", "Six-digit code").length > 0,
    "valid demo number should open the verification step",
  );

  assert.deepEqual(h.requests, []);

  find(h.render(), "Button", "Use a different number").props.onPress();

  assert.ok(
    all(h.render(), "Field", "WhatsApp number").length > 0,
    "changing the number should return to the phone step",
  );

  assert.deepEqual(h.requests, []);
});

test("real sign-in enables native autofill and prevents repeated send taps", async () => {
  const h = loginHarness(false);
  let screen = h.render();

  assert.equal(
    find(screen, "Field", "WhatsApp number").props.textContentType,
    "telephoneNumber",
  );

  find(screen, "Field", "WhatsApp number").props.onChangeText("0412345678");

  const send = find(h.render(), "Button", "Send WhatsApp code");

  send.props.onPress();
  send.props.onPress();

  await flush();

  screen = h.render();

  assert.deepEqual(h.requests, ["/api/auth/request-code"]);

  assert.equal(
    find(screen, "Field", "Six-digit code").props.textContentType,
    "oneTimeCode",
  );

  assert.equal(
    find(screen, "Field", "Six-digit code").props.autoComplete,
    "one-time-code",
  );

  find(screen, "Field", "Six-digit code").props.onChangeText("654321");
  find(h.render(), "Button", "Verify code").props.onPress();

  await flush();

  assert.equal(all(h.render(), "PhotoEditor").length, 1);

  assert.deepEqual(h.requests, [
    "/api/auth/request-code",
    "/api/auth/verify-code",
  ]);
});

function photoHarness() {
  const uploads: string[] = [];

  const photo = {
    uri: "file:///private/test.jpg",
    width: 1000,
    height: 1600,
    warning: "",
  };
  const discarded: typeof photo[] = [];
  let saves = 0;

  return {
    uploads,
    discarded,
    photo,
    saves: () => saves,

    ...componentHarness(
      "photo/PhotoEditor.tsx",
      "PhotoEditor",
      {
        hasNativeVision: true,
        visionUnavailableMessage: "Unavailable",
        discard: async (candidate: typeof photo | null) => {
          if (candidate) discarded.push(candidate);
        },
        appendPhoto: () => {},

        apiFetch: async (path: string) => {
          uploads.push(path);
          return { ok: true };
        },
      },

      {
        onSaved: () => {
          saves++;
        },
      },
    ),
  };
}

function acceptScan(h: ReturnType<typeof photoHarness>) {
  find(h.render(), "Button", "Scan full body automatically").props.onPress();
  const onAccepted = find(h.render(), "CameraScanner").props.onAccepted;
  onAccepted(h.photo);
  return onAccepted;
}
function keepImage(h: ReturnType<typeof photoHarness>) {
  find(h.render(), "Button", "Keep this image").props.onPress();
}

test("account-photo save requires consent, then confirmation, and blocks duplicate uploads", async () => {
  const h = photoHarness();

  acceptScan(h);
  await flush();
  assert.ok(find(h.render(), "PhotoPreview"));
  assert.equal(all(h.render(), "ConsentRow").length, 0);
  assert.equal(all(h.render(), "Button").some(button => button.props.label === "Save photo to account"), false);
  assert.deepEqual(h.uploads, []);
  keepImage(h);
  assert.equal(all(h.render(), "ConsentRow").length, 1);
  assert.deepEqual(h.uploads, [], "keeping the image does not upload it");
  const save = find(h.render(), "Button", "Save photo to account");

  assert.equal(
    save.props.disabled,
    false,
    "save stays tappable so the consent reason can be shown",
  );

  save.props.onPress();

  assert.match(
    content(h.render()),
    /Tick the consent box above to save this photo\./,
  );

  assert.equal(modalOpen(h.render()), false);
  assert.deepEqual(h.uploads, []);

  find(h.render(), "ConsentRow").props.onChange(true);

  find(h.render(), "Button", "Save photo to account").props.onPress();

  assert.equal(modalOpen(h.render()), true);
  assert.deepEqual(h.uploads, []);

  const confirm = modalButton(h.render(), "Save photo").props.onPress;

  confirm();
  confirm();

  await flush();

  assert.deepEqual(h.uploads, ["/api/users/me/photo"]);
  assert.equal(h.saves(), 1);
  assert.equal(all(h.render(), "PhotoPreview").length, 0);
});

test("retained upload confirmation cannot submit after the photo editor unmounts", async () => {
  const h = photoHarness();

  h.render();
  const cleanup = h.effects[0]();

  acceptScan(h);
  await flush();
  keepImage(h);
  find(h.render(), "ConsentRow").props.onChange(true);

  find(h.render(), "Button", "Save photo to account").props.onPress();

  const retainedConfirm = modalButton(h.render(), "Save photo").props.onPress;

  cleanup?.();

  retainedConfirm();
  await flush();

  assert.deepEqual(h.uploads, []);
  assert.equal(h.saves(), 0);
});

test("consent note clears once the box is ticked and the modal closes on cancel", async () => {
  const h = photoHarness();

  acceptScan(h);
  await flush();
  keepImage(h);
  find(h.render(), "Button", "Save photo to account").props.onPress();

  assert.match(content(h.render()), /Tick the consent box/);

  find(h.render(), "ConsentRow").props.onChange(true);

  assert.doesNotMatch(content(h.render()), /Tick the consent box/);

  find(h.render(), "Button", "Save photo to account").props.onPress();

  modalButton(h.render(), "Cancel").props.onPress();

  assert.equal(modalOpen(h.render()), false);
  assert.deepEqual(h.uploads, []);
});

test("account photos support scanning with explicit save consent and no gallery button", async () => {
  const h = photoHarness();

  assert.ok(find(h.render(), "Button", "Scan full body automatically"));

  acceptScan(h);
  await flush();

  assert.ok(find(h.render(), "PhotoPreview"));
  assert.ok(!all(h.render(), "Button").some(b => b.props.label === "Choose from photos"));
  assert.ok(find(h.render(), "Button", "Keep this image"));
  assert.ok(find(h.render(), "Button", "Discard & rescan"));
  assert.equal(all(h.render(), "ConsentRow").length, 0);
  assert.equal(all(h.render(), "Button").some(b => b.props.label === "Save photo to account"), false);
  assert.deepEqual(h.uploads, []);
  keepImage(h);
  assert.equal(all(h.render(), "ConsentRow").length, 1);
  assert.equal(find(h.render(), "Button", "Save photo to account").props.disabled, false);
  assert.deepEqual(h.uploads, []);
});

test("discarding a scan deletes its candidate and restarts scanning; stale scan callbacks stay inert", async () => {
  const h = photoHarness();
  const staleAcceptance = acceptScan(h);
  await flush();
  const staleKeep = find(h.render(), "Button", "Keep this image").props.onPress;
  find(h.render(), "Button", "Discard & rescan").props.onPress();
  await flush();
  assert.deepEqual(h.discarded, [h.photo]);
  staleAcceptance(h.photo);
  staleKeep();
  const screen = h.render();
  assert.ok(find(screen, "CameraScanner"));
  assert.equal(all(screen, "PhotoPreview").length, 0);
  assert.equal(all(screen, "ConsentRow").length, 0);
  assert.equal(all(screen, "Button").some(button => button.props.label === "Save photo to account"), false);
  assert.deepEqual(h.uploads, []);
});

test("a discarded candidate cannot upload through a retained save confirmation callback", async () => {
  const h = photoHarness();
  acceptScan(h);
  keepImage(h);
  find(h.render(), "ConsentRow").props.onChange(true);
  find(h.render(), "Button", "Save photo to account").props.onPress();
  const staleConfirm = modalButton(h.render(), "Save photo").props.onPress;
  modalButton(h.render(), "Cancel").props.onPress();
  find(h.render(), "Button", "Remove local photo").props.onPress();
  staleConfirm();
  await flush();
  assert.deepEqual(h.discarded, [h.photo]);
  assert.deepEqual(h.uploads, []);
  assert.equal(h.saves(), 0);
});


function savedTryOnHarness(
  options: {
    accountId?: string;
    signedOut?: boolean;
    photoStatus?: number;
    offline?: boolean;
    missingProduct?: boolean;
    wrongStore?: boolean;
    deferPhoto?: boolean;
    recoveryReadFailure?: boolean;
    markerFailure?: boolean;
    switchAfterMarker?: boolean;
    postSuccess?: boolean;
    postFailureStatus?: number;
    postNetworkFailure?: boolean;
    deferPost?: boolean;
    runningFailure?: boolean;
    deferRunning?: boolean;
    savedJobs?: HarnessSavedJob[];
    deferPoll?: boolean;
    pollOutcome?: "succeeded" | "failed" | "timeout";
    failFinalAuth?: boolean;
    finalAccountId?: string;
    pollFailure?: boolean;
    removeFailure?: boolean;
  } = {},
) {
  const requests: { path: string; method: string }[] = [];
  const events: string[] = [];
  const recoveryReads: string[] = [];
  const cleanupSequence: string[] = [];
  const resultLoads: { jobId: string; accountId: string | null }[] = [];
  const resultLoadEnd = () => {};
  let resultLoadErrors = 0;
  const resultLoadError = () => {
    resultLoadErrors++;
  };
  const markerCalls: { accountId: string; productId: string }[] = [];
  const runningCalls: {
    accountId: string;
    productId: string;
    jobId: string;
  }[] = [];
  const removeCalls: { accountId: string; productId: string }[] = [];
  const persistedJobs = new Map<
    string,
    | { accountId: string; productId: string; state: "submitting" }
    | {
        accountId: string;
        productId: string;
        state: "running";
        jobId: string;
      }
  >();
  const routes: any[] = [];
  const session = createTryOnSession();
  const pending = new Map<string, Set<string>>();
  for (const record of options.savedJobs ?? []) {
    persistedJobs.set(
      record.accountId + "\u0000" + record.productId,
      record,
    );
  }

  const product = {
    id: "brand:piece",
    brandId: "brand",
    brandName: "A brand",
    name: "The finishing touch",
    image: "https://cdn.shopify.com/garment.jpg",
  };

  let releasePhoto = () => {};
  let releasePost = () => {};
  let releaseRunning = () => {};
  let releasePoll = () => {};
  let background = () => {};
  let photoStatus = options.photoStatus || 200;
  const jobRecordKey = (accountId: string, productId: string) =>
    accountId + "\u0000" + productId;

  const h = componentHarness(
    "AccountScreens.tsx",
    "SavedTryOn",
    {
      useApp: () => ({ products: [product] }),
      isPickingLibraryPhoto: () => false,
      safeGarmentUrl,

      apiUrl: (path: string) => "https://configured.example" + path,
      configuredUrl: (path: string) => "https://configured.example" + path,
      errorText: (error: Error) => error.message,
      useAuthenticatedTryOnResult: (
        jobId: string | null,
        ticket: { accountId: string } | null,
      ) => {
        if (jobId)
          resultLoads.push({ jobId, accountId: ticket?.accountId ?? null });
        return {
          uri: jobId ? "file:///cache/try-on-result.jpg" : null,
          loading: false,
          error: null,
          onLoadEnd: resultLoadEnd,
          onLoadError: resultLoadError,
        };
      },

      tryOnSession: session,

      verifyProfileAccount: (read: any, active: any) =>
        verifyProfileAccount(read, active, session),

      hasPendingSubmission: (accountId: string, productId: string) =>
        pending.get(accountId)?.has(productId) ?? false,
      reserveSubmission: (accountId: string, productId: string) => {
        if (pending.get(accountId)?.has(productId)) return false;
        const products = pending.get(accountId) ?? new Set<string>();
        products.add(productId);
        pending.set(accountId, products);
        return true;
      },
      releaseSubmission: (accountId: string, productId: string) => {
        const products = pending.get(accountId);
        if (!products) return;
        products.delete(productId);
        if (!products.size) pending.delete(accountId);
      },
      saveTryOnSubmitting: async (accountId: string, productId: string) => {
        events.push("marker");
        markerCalls.push({ accountId, productId });
        if (options.markerFailure) throw Error("simulated storage failure");
        persistedJobs.set(jobRecordKey(accountId, productId), {
          accountId,
          productId,
          state: "submitting",
        });
        if (options.switchAfterMarker) session.bind("account-b");
      },
      saveTryOnRunning: async (
        accountId: string,
        productId: string,
        jobId: string,
      ) => {
        events.push("running");
        runningCalls.push({ accountId, productId, jobId });
        if (options.runningFailure) throw Error("simulated storage failure");
        persistedJobs.set(jobRecordKey(accountId, productId), {
          accountId,
          productId,
          state: "running",
          jobId,
        });
        if (options.deferRunning) {
          await new Promise<void>((resolve) => {
            releaseRunning = resolve;
          });
        }
      },
      readTryOnJobsForAccount: async (accountId: string) => {
        recoveryReads.push(accountId);
        if (options.recoveryReadFailure)
          throw new TryOnJobStorageRecoveryError();
        return [...persistedJobs.values()].filter(
          (record) => record.accountId === accountId,
        );
      },
      removeTryOnJob: async (accountId: string, productId: string) => {
        events.push("remove");
        cleanupSequence.push("remove");
        removeCalls.push({ accountId, productId });
        if (options.removeFailure)
          throw Error("simulated storage deletion failure");
        persistedJobs.delete(jobRecordKey(accountId, productId));
      },
      tryOnFailure,
      validJobId,
      TryOnJobStorageRecoveryError,
      inspectFile: async () => ({ type: "image/jpeg" }),
      appendPhoto: () => {},
      pollJobOnce: async (
        _accountId: string,
        _productId: string,
        {
        id,
        active,
        read,
      }: {
        id: string;
        active: () => boolean;
        read: (path: string) => Promise<{ ok: boolean }>;
        },
      ) => {
        events.push("poll");
        if (!active()) return "stopped";
        const response = await read(
          "/api/try-on/" + encodeURIComponent(id),
        );
        if (!response.ok) throw Error("Status read failed.");
        if (options.deferPoll) {
          await new Promise<void>((resolve) => {
            releasePoll = resolve;
          });
        }
        return active() ? options.pollOutcome ?? "timeout" : "stopped";
      },

      apiFetch: async (path: string, init: any = {}) => {
        requests.push({
          path,
          method: init.method || "GET",
        });

        if (options.offline) {
          throw Error("Connection unavailable.");
        }

        if (path === "/api/auth/me") {
          cleanupSequence.push("auth");
          const authChecks = requests.filter(
            (request) => request.path === "/api/auth/me",
          ).length;
          const unauthorized =
            options.signedOut ||
            (options.failFinalAuth && authChecks > 1);
          return {
            ok: !unauthorized,
            status: unauthorized ? 401 : 200,
            json: async () => ({
              id:
                options.finalAccountId && authChecks > 1
                  ? options.finalAccountId
                  : options.accountId || "account-a",
            }),
          };
        }

        if (path === "/api/try-on/me") {
          events.push("post");
          assert.equal(init.method, "POST");
          if (options.deferPost) {
            await new Promise<void>((resolve) => {
              releasePost = resolve;
            });
            if (init.signal?.aborted) throw Error("request interrupted");
          }
          if (options.postNetworkFailure)
            throw Error("connection interrupted after submission began");
          if (options.postSuccess) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ id: "worker-job-123" }),
            };
          }
          if (options.postFailureStatus)
            return {
              ok: false,
              status: options.postFailureStatus,
              json: async () => ({ message: "definite rejection" }),
            };
          return {
            ok: false,
            status: 409,
            json: async () => ({
              code: "try_on_already_submitted",
              message:
                "An identical try-on is starting or its outcome is unknown.",
            }),
          };
        }

        if (path.startsWith("/api/try-on/")) {
          events.push("status");
          if (options.pollFailure) throw Error("Status read failed.");
          return {
            ok: true,
            json: async () => ({ status: "processing" }),
          };
        }

        assert.equal(path, "/api/users/me/photo");
        assert.equal(init.method, "HEAD");

        if (options.deferPhoto) {
          await new Promise<void>((resolve) => {
            releasePhoto = resolve;
          });
        }

        return {
          ok: photoStatus === 200,
          status: photoStatus,
        };
      },

      AppState: {
        addEventListener: (
          _: string,
          listener: (state: string) => void,
        ) => {
          background = () => listener("background");
          return { remove() {} };
        },
      },

      FS: {
        cacheDirectory: "file:///cache/",
        FileSystemSessionType: { FOREGROUND: "foreground" },
        createDownloadResumable: (_uri: string, target: string) => ({
          downloadAsync: async () => ({
            status: 200,
            headers: { "content-type": "image/jpeg" },
            uri: target,
          }),
          cancelAsync: async () => {},
        }),
        deleteAsync: async () => {},
      },
    },

    {
      route: {
        name: "try-on",
        productId: options.missingProduct ? "missing" : product.id,
        brandId: options.wrongStore ? "other-store" : product.brandId,
      },

      navigate: (route: any) => routes.push(route),
    },
  );

  return {
    ...h,
    requests,
    events,
    recoveryReads,
    cleanupSequence,
    resultLoads,
    resultLoadEnd,
    resultLoadErrors: () => resultLoadErrors,
    markerCalls,
    runningCalls,
    removeCalls,
    persistedJobs,
    routes,
    session,
    pending,
    product,
    releasePhoto: () => releasePhoto(),
    releasePost: () => releasePost(),
    releaseRunning: () => releaseRunning(),
    releasePoll: () => releasePoll(),
    background: () => background(),
    setPhotoStatus: (status: number) => {
      photoStatus = status;
    },
    setAccountId: (accountId: string) => {
      options.accountId = accountId;
    },
    setState: h.setState,
    setRef: h.setRef,
    setMarkerFailure: (failed: boolean) => {
      options.markerFailure = failed;
    },
  };
}

function mountSaved(h: ReturnType<typeof savedTryOnHarness>) {
  h.render();
  return h.effects[0]();
}

async function submitSavedTryOn(h: ReturnType<typeof savedTryOnHarness>) {
  const cleanup = mountSaved(h);
  await flush();
  find(h.render(), "ConsentRow").props.onChange(true);
  find(h.render(), "Button", "Generate with saved photo").props.onPress();
  modalButton(h.render(), "Generate once").props.onPress();
  for (let attempt = 0; attempt < 4; attempt++) await flush();
  return cleanup;
}

async function mountAndSettleSavedTryOn(
  h: ReturnType<typeof savedTryOnHarness>,
) {
  const cleanup = mountSaved(h);
  for (let attempt = 0; attempt < 4; attempt++) await flush();
  return cleanup;
}

test("SavedTryOn blocks generation when persisted job records need recovery", async () => {
  const h = savedTryOnHarness({ recoveryReadFailure: true });
  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.match(
    find(h.render(), "AccountNotice").props.message,
    /Saved Try-On job records are invalid or unsupported/,
  );
  assert.deepEqual(h.markerCalls, []);
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/me"),
  );
  assert.ok(h.recoveryReads.includes("account-a"));

  cleanup?.();
});

test("saved-photo Try On treats sign-in as a calm prerequisite with exact actions", async () => {
  const h = savedTryOnHarness({ signedOut: true });

  let screen = h.render();

  assert.equal(all(screen, "SelectedGarment").length, 1);
  assert.equal(find(screen, "SelectedGarment").props.uri, h.product.image);
  assert.match(content(screen), /Getting your try-on ready/);
  assert.equal(all(screen, "PhotoPreview").length, 0);
  assert.equal(all(screen, "ConsentRow").length, 0);

  mountSaved(h);
  await flush();

  screen = h.render();

  assert.match(content(screen), /See it on you/);

  assert.doesNotMatch(
    content(screen),
    /Something needs attention|Picture your next look/,
  );

  assert.equal(all(screen, "Badge").length, 0);

  assert.equal(
    all(screen, "AccountNotice").length,
    0,
    "sign-in must not be presented as an error",
  );

  assert.equal(all(screen, "PhotoPreview").length, 0);
  assert.equal(all(screen, "ConsentRow").length, 0);

  find(screen, "Button", "Sign in to continue").props.onPress();
  find(screen, "Button", "Prepare a photo locally").props.onPress();

  assert.deepEqual(h.routes, [
    {
      name: "login",
      productId: h.product.id,
      brandId: "brand",
    },
    {
      name: "prepare",
      productId: h.product.id,
      brandId: "brand",
    },
  ]);

  assert.deepEqual(h.requests, [
    {
      path: "/api/auth/me",
      method: "GET",
    },
  ]);
});

test("missing saved photo shows a calm next step; expired authentication asks to sign in", async () => {
  for (const photoStatus of [404, 401]) {
    const h = savedTryOnHarness({ photoStatus });

    mountSaved(h);
    await flush();

    const screen = h.render();

    assert.equal(all(screen, "PhotoPreview").length, 0);
    assert.equal(all(screen, "ConsentRow").length, 0);

    if (photoStatus === 404) {
      assert.equal(
        all(screen, "PhotoEditor").length,
        1,
        "try-on embeds the existing approved account-photo uploader",
      );

      assert.equal(
        all(screen, "Button").some(
          (b) => b.props.label === "Sign in to continue",
        ),
        false,
      );

      assert.deepEqual(h.routes, []);

      h.setPhotoStatus(200);
      find(screen, "PhotoEditor").props.onSaved();
      mountSaved(h);
      await flush();

      const readyScreen = h.render();
      assert.equal(all(readyScreen, "PhotoEditor").length, 0);
      assert.equal(
        find(readyScreen, "PhotoPreview").props.label,
        "Saved account photo",
      );
      assert.equal(
        h.requests.at(-1)?.method,
        "HEAD",
        "saving a photo triggers the existing account-photo check",
      );
    } else {
      assert.equal(all(screen, "AccountNotice").length, 0);

      find(screen, "Button", "Sign in to continue").props.onPress();

      assert.deepEqual(h.routes, [
        {
          name: "login",
          productId: h.product.id,
          brandId: "brand",
        },
      ]);
    }

    assert.deepEqual(
      h.requests.map((request) => request.method),
      photoStatus === 404 ? ["GET", "HEAD", "GET", "HEAD"] : ["GET", "HEAD"],
    );
  }
});

test("failed account or photo checks offer only a read-only retry and hide private previews", async () => {
  for (const options of [{ offline: true }, { photoStatus: 500 }]) {
    const h = savedTryOnHarness(options);

    let cleanup = mountSaved(h);
    await flush();

    let screen = h.render();

    assert.equal(all(screen, "PhotoPreview").length, 0);
    assert.equal(all(screen, "ConsentRow").length, 0);
    assert.equal(find(screen, "AccountNotice").props.error, true);
    assert.equal(find(screen, "AccountNotice").props.compact, true);

    find(screen, "Button", "Retry account check").props.onPress();

    cleanup?.();

    cleanup = mountSaved(h);
    await flush();

    screen = h.render();

    assert.ok(find(screen, "Button", "Open account"));

    assert.ok(
      h.requests.every(
        (request) =>
          request.method === "GET" || request.method === "HEAD",
      ),
    );

    assert.equal(
      h.requests.filter(
        (request) => request.path === "/api/auth/me",
      ).length,
      2,
    );

    cleanup?.();
  }
});

test("ready saved-photo Try On preserves explicit consent, native confirmation and uncertainty lock", async () => {
  const h = savedTryOnHarness();

  const cleanup = mountSaved(h);
  await flush();

  let screen = h.render();

  assert.equal(
    find(screen, "PhotoPreview").props.label,
    "Saved account photo",
  );

  assert.equal(find(screen, "PhotoPreview").props.compact, true);

  assert.equal(
    find(screen, "Button", "Generate with saved photo").props.disabled,
    true,
  );

  find(screen, "ConsentRow").props.onChange(true);

  screen = h.render();

  assert.equal(
    find(screen, "Button", "Generate with saved photo").props.disabled,
    false,
  );

  find(screen, "Button", "Generate with saved photo").props.onPress();

  assert.equal(modalOpen(h.render()), true);

  assert.match(content(h.render()), /Send image for try-on\?/);

  assert.match(
    content(h.render()),
    /one look from your saved photo and this garment/,
  );

  const generateOnce = modalButton(
    h.render(),
    "Generate once",
  ).props.onPress;

  assert.ok(h.requests.every((request) => request.method !== "POST"));

  h.pending.set("account-a", new Set([h.product.id]));

  assert.equal(
    find(h.render(), "Button", "Generate with saved photo").props.disabled,
    true,
  );

  h.pending.clear();

  find(h.render(), "PhotoPreview").props.onError();

  screen = h.render();

  assert.equal(all(screen, "PhotoPreview").length, 0);

  find(screen, "Button", "Reload preview").props.onPress();

  assert.equal(all(h.render(), "PhotoPreview").length, 1);

  cleanup?.();

  generateOnce();
  await flush();

  assert.deepEqual(
    h.requests.map((request) => request.method),
    ["GET", "HEAD"],
    "retained confirmation must not submit after leaving",
  );
});

test("late saved-photo checks cannot reveal private images after leaving or an account switch", async () => {
  for (const interrupt of ["unmount", "background", "switch"] as const) {
    const h = savedTryOnHarness({ deferPhoto: true });

    const cleanup = mountSaved(h);
    await flush();

    assert.equal(h.requests.at(-1)?.method, "HEAD");

    if (interrupt === "unmount") {
      cleanup?.();
    } else if (interrupt === "background") {
      h.background();
    } else {
      h.session.bind("account-b");
    }

    h.releasePhoto();
    await flush();

    assert.equal(all(h.render(), "PhotoPreview").length, 0);
    assert.equal(all(h.render(), "ConsentRow").length, 0);
  }
});

test("missing or mismatched-store garments show a useful empty state without generation controls", async () => {
  for (const options of [
    { missingProduct: true },
    { wrongStore: true },
  ]) {
    const h = savedTryOnHarness(options);

    mountSaved(h);
    await flush();

    const screen = h.render();

    assert.equal(all(screen, "SelectedGarment").length, 0);
    assert.equal(all(screen, "PhotoPreview").length, 0);
    assert.equal(all(screen, "ConsentRow").length, 0);

    assert.ok(find(screen, "Button", "Choose a garment"));

    assert.ok(
      h.requests.every((request) => request.method !== "POST"),
    );
  }
});

test("selected-garment artwork has a quiet fallback and naturally wrapping compact text", () => {
  const h = componentHarness(
    "AccountUI.tsx",
    "SelectedGarment",
    {},
    {
      name: "A long selected garment name",
      brand: "A brand",
      uri: "https://cdn.shopify.com/garment.jpg",
    },
  );

  let screen = h.render();

  assert.equal(screen.props.style.padding, metrics.gap);

  assert.equal(
    find(screen, "Image").props.resizeMode,
    "contain",
  );

  assert.equal(
    find(screen, "Image").props.accessibilityLabel,
    "Selected garment: A long selected garment name",
  );

  assert.ok(
    all(screen, "View").some(
      (view) => view.props.style?.minWidth === 0,
    ),
  );

  for (const text of all(screen, "Text")) {
    assert.equal(text.props.allowFontScaling, undefined);
    assert.equal(text.props.numberOfLines, undefined);
  }

  find(screen, "Image").props.onError();

  screen = h.render();

  assert.equal(all(screen, "Image").length, 0);
  assert.ok(find(screen, "Icon"));
});

test("compact notices retain announced errors without a large alert panel", () => {
  const screen = componentHarness(
    "AccountUI.tsx",
    "AccountNotice",
    {},
    {
      compact: true,
      error: true,
      message: "Check your connection.",
    },
  ).render();

  assert.equal(screen.props.accessibilityRole, "alert");
  assert.equal(screen.props.accessibilityLiveRegion, "polite");
  assert.equal(screen.props.style.backgroundColor, undefined);
  assert.equal(
    screen.props.style.paddingVertical,
    metrics.compactGap,
  );

  assert.equal(all(screen, "Status").length, 0);

  assert.match(content(screen), /Check your connection/);
});

test("compact consent rows keep 48px targets, readable labels and disabled semantics", () => {
  const changes: boolean[] = [];

  const row = componentHarness(
    "AccountUI.tsx",
    "ConsentRow",
    {},
    {
      checked: false,
      disabled: false,
      label: "I agree to this specific upload.",
      onChange: (value: boolean) => changes.push(value),
    },
  ).render();

  assert.equal(row.props.accessibilityRole, "checkbox");

  assert.deepEqual(row.props.accessibilityState, {
    checked: false,
    disabled: false,
  });

  const style = row.props.style({ pressed: false });

  assert.equal(style.minHeight, 48);
  assert.equal(style.padding, metrics.gap);
  assert.equal(style.height, undefined);

  const label = all(row, "Text")[0];

  assert.equal(label.props.style.fontSize, 14);
  assert.equal(label.props.numberOfLines, undefined);
  assert.equal(label.props.allowFontScaling, undefined);

  row.props.onPress();

  assert.deepEqual(changes, [true]);

  const disabled = componentHarness(
    "AccountUI.tsx",
    "ConsentRow",
    {},
    {
      checked: true,
      disabled: true,
      label: "Permission",
      onChange() {},
    },
  ).render();

  assert.equal(disabled.props.disabled, true);

  assert.deepEqual(disabled.props.accessibilityState, {
    checked: true,
    disabled: true,
  });
});

test("prepare screen is compact, opens try-on from a chosen garment, and retries a failed garment check", () => {
  const product = {
    id: "brand:piece",
    brandId: "brand",
    brandName: "A brand",
    name: "A long garment name that can wrap",
    image: "https://cdn.shopify.com/garment.jpg",
  };

  const routes: any[] = [];

  const h = componentHarness(
    "AccountScreens.tsx",
    "ActiveAccountScreen",
    {
      useApp: () => ({ products: [product] }),
      isPickingLibraryPhoto: () => false,
      safeGarmentUrl,
      resolutionWarning,

      Image: {
        getSize: (
          _: string,
          success: (width: number, height: number) => void,
        ) => success(1000, 1600),
      },
    },

    {
      route: {
        name: "prepare",
        productId: product.id,
      },
      navigate: (route: any) => routes.push(route),
    },
  );

  let screen = h.render();

  assert.deepEqual(
    screen.props.contentContainerStyle,
    {
      maxWidth: 704,
      gap: 12,
    },
  );

  const piece = all(screen, "Pressable")[0];
  const style = piece.props.style({ pressed: false });

  assert.equal(style.width, 144);
  assert.equal(style.minHeight, 64);
  assert.equal(style.padding, 10);

  assert.equal(
    style.height,
    undefined,
    "long garment names must grow rather than clip",
  );

  for (const text of all(piece, "Text")) {
    assert.equal(text.props.allowFontScaling, undefined);
    assert.equal(text.props.numberOfLines, undefined);
  }

  assert.equal(all(screen, "PhotoEditor").length, 1);

  h.effects[0]();

  screen = h.render();

  assert.equal(find(screen, "PhotoPreview").props.compact, true);

  assert.ok(find(screen, "Button", "Continue to try-on"));

  find(screen, "PhotoPreview").props.onError();

  screen = h.render();

  assert.ok(find(screen, "Button", "Retry garment check"));

  piece.props.onPress();

  assert.deepEqual(routes, [
    {
      name: "prepare",
      productId: product.id,
      brandId: undefined,
    },
  ]);
});

test("backgrounding a ready try-on hides private UI and rechecking never clears an unknown submission", async () => {
  const h = savedTryOnHarness();

  let cleanup = mountSaved(h);
  await flush();

  find(h.render(), "ConsentRow").props.onChange(true);

  find(h.render(), "Button", "Generate with saved photo").props.onPress();

  const retainedConfirmation = modalButton(
    h.render(),
    "Generate once",
  ).props.onPress;

  h.pending.set("account-a", new Set([h.product.id]));

  h.background();

  let screen = h.render();

  assert.equal(all(screen, "PhotoPreview").length, 0);
  assert.equal(all(screen, "ConsentRow").length, 0);
  assert.equal(find(screen, "AccountNotice").props.error, false);

  find(screen, "Button", "Retry account check").props.onPress();

  cleanup?.();

  cleanup = mountSaved(h);
  await flush();

  screen = h.render();

  assert.equal(find(screen, "ConsentRow").props.checked, false);

  assert.equal(
    find(screen, "Button", "Generate with saved photo").props.disabled,
    true,
  );

  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);

  retainedConfirmation();
  await flush();

  assert.deepEqual(
    h.requests.map((request) => request.method),
    ["GET", "HEAD", "GET", "HEAD"],
  );

  assert.equal(all(h.render(), "PhotoPreview").length, 1);

  cleanup?.();
});

test("remount restores the saved job ID, resumes status polling and never POSTs", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-789",
  };

  for (let mount = 0; mount < 2; mount++) {
    const h = savedTryOnHarness({ savedJobs: [savedJob] });
    const cleanup = await mountAndSettleSavedTryOn(h);

    assert.deepEqual(h.recoveryReads, ["account-a"]);
    assert.ok(
      h.requests.some(
        (request) => request.path === "/api/try-on/saved-job-789",
      ),
    );
    assert.ok(
      h.requests.every((request) => request.path !== "/api/try-on/me"),
    );
    assert.ok(h.events.includes("poll"));
    cleanup?.();
  }
});

test("failed final account verification keeps a recovered success locked", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-verified-late",
  };
  const h = savedTryOnHarness({
    savedJobs: [savedJob],
    pollOutcome: "succeeded",
    failFinalAuth: true,
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.equal(
    h.requests.filter((request) => request.path === "/api/auth/me").length,
    2,
    "recovery must perform the final account check",
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.ok(
    [...h.persistedJobs.values()].some(
      (record) =>
        record.accountId === savedJob.accountId &&
        record.productId === savedJob.productId &&
        record.state === "running" &&
        record.jobId === savedJob.jobId,
    ),
    "the saved running record must remain available",
  );
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/me"),
    "recovery must not submit another generation",
  );
  assert.ok(
    all(h.render(), "PhotoPreview").every(
      (preview) => preview.props.label !== "Generated try-on result",
    ),
    "the recovered result must not be attributed to an unverified account",
  );

  cleanup?.();
});

test("verified recovered success removes its record only after result handling", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-success-cleanup",
  };
  const h = savedTryOnHarness({
    savedJobs: [savedJob],
    pollOutcome: "succeeded",
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.ok(
    h.cleanupSequence.lastIndexOf("auth") <
      h.cleanupSequence.indexOf("remove"),
    "record removal must follow final account verification",
  );
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.equal(
    find(h.render(), "PhotoPreview").props.label,
    "Generated try-on result",
  );
  assert.equal(
    find(h.render(), "PhotoPreview").props.source.uri,
    "file:///cache/try-on-result.jpg",
  );
  assert.equal(
    find(h.render(), "PhotoPreview").props.onLoadEnd,
    h.resultLoadEnd,
  );
  find(h.render(), "PhotoPreview").props.onError();
  assert.equal(h.resultLoadErrors(), 1);
  assert.ok(
    h.resultLoads.some(
      (load) => load.jobId === savedJob.jobId && load.accountId === "account-a",
    ),
  );

  cleanup?.();
});

test("SavedTryOn clears a prior result before loading after an account ticket change", async () => {
  const h = savedTryOnHarness({ accountId: "account-a" });
  const cleanup = await mountAndSettleSavedTryOn(h);

  h.setRef(3, h.session.bind("account-a"));
  h.setState(8, "account-a-private-result");
  h.setState(0, false);
  h.setState(4, true);
  h.setState(10, null);
  find(h.render(), "Button", "Retry account check").props.onPress();

  h.setAccountId("account-b");
  h.session.bind("account-b");
  cleanup?.();
  h.render();
  const nextCleanup = h.effects[0]();
  await flush();

  const screen = h.render();
  assert.ok(
    h.resultLoads.some(
      (load) =>
        load.jobId === "account-a-private-result" &&
        load.accountId === "account-a",
    ),
  );
  assert.ok(
    h.resultLoads.every(
      (load) =>
        load.jobId !== "account-a-private-result" ||
        load.accountId !== "account-b",
    ),
    "the previous account's result must never be requested under the new ticket",
  );
  assert.equal(find(screen, "PhotoPreview").props.label, "Saved account photo");

  nextCleanup?.();
});

test("confirmed failed recovery removes its record and releases its lock", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-failed-cleanup",
  };
  const h = savedTryOnHarness({
    savedJobs: [savedJob],
    pollOutcome: "failed",
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.ok(h.requests.every((request) => request.path !== "/api/try-on/me"));

  cleanup?.();
});

test("recovery timeout and polling errors retain records and locks", async () => {
  for (const options of [
    { pollOutcome: "timeout" as const },
    { pollFailure: true },
  ]) {
    const savedJob = {
      accountId: "account-a",
      productId: "brand:piece",
      state: "running" as const,
      jobId: options.pollFailure
        ? "saved-job-poll-error"
        : "saved-job-timeout",
    };
    const h = savedTryOnHarness({ ...options, savedJobs: [savedJob] });
    const cleanup = await mountAndSettleSavedTryOn(h);

    assert.deepEqual(h.removeCalls, []);
    assert.equal(
      h.persistedJobs.has("account-a\u0000" + h.product.id),
      true,
    );
    assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
    assert.ok(
      h.requests.every((request) => request.path !== "/api/try-on/me"),
    );

    cleanup?.();
  }
});

test("account switching during final verification retains recovered records and locks", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-account-switch",
  };
  const h = savedTryOnHarness({
    savedJobs: [savedJob],
    pollOutcome: "succeeded",
    finalAccountId: "account-b",
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.removeCalls, []);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    true,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.ok(
    all(h.render(), "PhotoPreview").every(
      (preview) => preview.props.label !== "Generated try-on result",
    ),
  );
  assert.ok(h.requests.every((request) => request.path !== "/api/try-on/me"));

  cleanup?.();
});

test("record deletion failure keeps the recovered job blocked", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "saved-job-delete-error",
  };
  const h = savedTryOnHarness({
    savedJobs: [savedJob],
    pollOutcome: "succeeded",
    removeFailure: true,
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    true,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /recovery record could not be cleared.*remains blocked/i.test(
        notice.props.message,
      ),
    ),
  );
  assert.ok(h.requests.every((request) => request.path !== "/api/try-on/me"));

  cleanup?.();
});

test("recovered cleanup is scoped to the verified account and product", async () => {
  const h = savedTryOnHarness({
    pollOutcome: "succeeded",
    savedJobs: [
      {
        accountId: "account-a",
        productId: "brand:piece",
        state: "running",
        jobId: "account-a-current-job",
      },
      {
        accountId: "account-a",
        productId: "brand:other-piece",
        state: "submitting",
      },
      {
        accountId: "account-b",
        productId: "brand:piece",
        state: "running",
        jobId: "account-b-job",
      },
    ],
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(
    h.persistedJobs.has("account-a\u0000brand:other-piece"),
    true,
  );
  assert.equal(h.persistedJobs.has("account-b\u0000" + h.product.id), true);
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/account-b-job"),
  );

  cleanup?.();
});

test("recovery loads only the verified account's records", async () => {
  const h = savedTryOnHarness({
    accountId: "account-b",
    savedJobs: [
      {
        accountId: "account-a",
        productId: "brand:piece",
        state: "running",
        jobId: "account-a-job",
      },
      {
        accountId: "account-b",
        productId: "brand:piece",
        state: "running",
        jobId: "account-b-job",
      },
    ],
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.recoveryReads, ["account-b"]);
  assert.ok(
    h.requests.some(
      (request) => request.path === "/api/try-on/account-b-job",
    ),
  );
  assert.ok(
    h.requests.every(
      (request) => request.path !== "/api/try-on/account-a-job",
    ),
  );
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/me"),
  );
  cleanup?.();
});

test("submitting records are held as uncertain and never automatically retried", async () => {
  const h = savedTryOnHarness({
    savedJobs: [
      {
        accountId: "account-a",
        productId: "brand:piece",
        state: "submitting",
      },
    ],
  });

  const cleanup = await mountAndSettleSavedTryOn(h);

  assert.deepEqual(h.recoveryReads, ["account-a"]);
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.equal(
    find(h.render(), "Button", "Generate with saved photo").props.disabled,
    true,
  );
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /outcome is uncertain; it will not be submitted again automatically/i.test(
        notice.props.message,
      ),
    ),
  );
  assert.ok(h.events.every((event) => event !== "post" && event !== "poll"));
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/me"),
  );
  cleanup?.();
});

test("backgrounding, unmounting or switching accounts stops recovered polling", async () => {
  const savedJob = {
    accountId: "account-a",
    productId: "brand:piece",
    state: "running" as const,
    jobId: "interruptible-job",
  };

  for (const interruption of ["background", "unmount", "switch"] as const) {
    const h = savedTryOnHarness({
      savedJobs: [savedJob],
      deferPoll: true,
    });
    const cleanup = await mountAndSettleSavedTryOn(h);
    assert.deepEqual(h.events, ["poll", "status"]);

    if (interruption === "background") h.background();
    else if (interruption === "unmount") cleanup?.();
    else h.session.bind("account-b");

    h.releasePoll();
    for (let attempt = 0; attempt < 4; attempt++) await flush();

    assert.deepEqual(h.events, ["poll", "status"]);
    assert.equal(
      h.requests.filter(
        (request) => request.path === "/api/try-on/interruptible-job",
      ).length,
      1,
    );
    assert.ok(
      h.requests.every((request) => request.path !== "/api/try-on/me"),
    );
    assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
    assert.deepEqual(h.removeCalls, []);
    assert.equal(
      h.persistedJobs.has("account-a\u0000" + h.product.id),
      true,
    );
    if (interruption !== "unmount") cleanup?.();
  }
});

test("persists the verified submitting marker before POST and retains duplicate locks", async () => {
  const h = savedTryOnHarness();

  await submitSavedTryOn(h);

  assert.deepEqual(h.markerCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.deepEqual(h.events, ["marker", "post"]);
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.deepEqual(h.removeCalls, []);
  assert.equal(
    h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
    "submitting",
  );
  assert.equal(
    find(h.render(), "Button", "Generate with saved photo").props.disabled,
    true,
  );
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /outcome is unknown/.test(notice.props.message),
    ),
  );
});

test("a submitting marker is removed when account switching prevents the POST from starting", async () => {
  const h = savedTryOnHarness({ switchAfterMarker: true });
  const otherAccountRecord = {
    accountId: "account-b",
    productId: "another-product",
    state: "submitting" as const,
  };
  const otherProductRecord = {
    accountId: "account-a",
    productId: "another-product",
    state: "submitting" as const,
  };
  h.persistedJobs.set(
    "account-b\u0000another-product",
    otherAccountRecord,
  );
  h.persistedJobs.set("account-a\u0000another-product", otherProductRecord);

  await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker", "remove"]);
  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.deepEqual(
    h.persistedJobs.get("account-b\u0000another-product"),
    otherAccountRecord,
  );
  assert.deepEqual(
    h.persistedJobs.get("account-a\u0000another-product"),
    otherProductRecord,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.equal(
    h.requests.some((request) => request.path === "/api/try-on/me"),
    false,
  );
});

test("a definite POST rejection removes only its submitting marker and releases the lock", async () => {
  const h = savedTryOnHarness({ postFailureStatus: 400 });

  await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker", "post", "remove"]);
  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.equal(h.pending.get("account-b")?.has(h.product.id) ?? false, false);
});

test("failure to clear a definite rejection's marker keeps the lock and blocks retry", async () => {
  const h = savedTryOnHarness({
    postFailureStatus: 400,
    removeFailure: true,
  });

  await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker", "post", "remove"]);
  assert.equal(
    h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
    "submitting",
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.equal(h.requests.filter((request) => request.path === "/api/try-on/me").length, 1);
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /pending record could not be cleared.*remains blocked/i.test(
        notice.props.message,
      ),
    ),
  );
});

test("a network failure after POST begins retains the submitting marker and lock", async () => {
  const h = savedTryOnHarness({ postNetworkFailure: true });

  await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker", "post"]);
  assert.deepEqual(h.removeCalls, []);
  assert.equal(
    h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
    "submitting",
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.equal(h.requests.filter((request) => request.path === "/api/try-on/me").length, 1);
});

test("interruption after POST begins retains the submitting marker and lock", async () => {
  const h = savedTryOnHarness({ deferPost: true });
  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker", "post"]);
  h.background();
  h.releasePost();
  await flush();

  assert.deepEqual(h.removeCalls, []);
  assert.equal(
    h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
    "submitting",
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.equal(h.requests.filter((request) => request.path === "/api/try-on/me").length, 1);

  cleanup?.();
});

test("persists a successful job ID before the first status GET", async () => {
  const h = savedTryOnHarness({ postSuccess: true });

  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.markerCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.deepEqual(h.runningCalls, [
    {
      accountId: "account-a",
      productId: h.product.id,
      jobId: "worker-job-123",
    },
  ]);
  assert.deepEqual(h.events, [
    "marker",
    "post",
    "running",
    "poll",
    "status",
  ]);
  assert.deepEqual(
    h.persistedJobs.get("account-a\u0000" + h.product.id),
    {
      accountId: "account-a",
      productId: h.product.id,
      state: "running",
      jobId: "worker-job-123",
    },
  );
  assert.equal(
    h.requests.filter((request) => request.path === "/api/try-on/me").length,
    1,
  );
  cleanup?.();
});

test("confirmed normal success removes its record after verification and result handling", async () => {
  const h = savedTryOnHarness({
    postSuccess: true,
    pollOutcome: "succeeded",
  });

  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.ok(
    h.cleanupSequence.lastIndexOf("auth") <
      h.cleanupSequence.indexOf("remove"),
  );
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.equal(
    find(h.render(), "PhotoPreview").props.label,
    "Generated try-on result",
  );
  assert.equal(
    find(h.render(), "PhotoPreview").props.source.uri,
    "file:///cache/try-on-result.jpg",
  );
  assert.ok(
    h.resultLoads.some(
      (load) => load.jobId === "worker-job-123" && load.accountId === "account-a",
    ),
  );

  cleanup?.();
});

test("confirmed normal failure removes its record and releases its lock", async () => {
  const h = savedTryOnHarness({
    postSuccess: true,
    pollOutcome: "failed",
  });

  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    false,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id) ?? false, false);
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /Try-on did not complete/.test(notice.props.message),
    ),
  );

  cleanup?.();
});

test("normal polling timeout and network failure retain records and locks", async () => {
  for (const options of [
    { pollOutcome: "timeout" as const },
    { pollFailure: true },
  ]) {
    const h = savedTryOnHarness({ postSuccess: true, ...options });
    const cleanup = await submitSavedTryOn(h);

    assert.deepEqual(h.removeCalls, []);
    assert.equal(
      h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
      "running",
    );
    assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
    assert.equal(
      h.requests.filter((request) => request.path === "/api/try-on/me").length,
      1,
    );

    cleanup?.();
  }
});

test("normal success retains its lock and record when cleanup fails", async () => {
  const h = savedTryOnHarness({
    postSuccess: true,
    pollOutcome: "succeeded",
    removeFailure: true,
  });

  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.removeCalls, [
    { accountId: "account-a", productId: h.product.id },
  ]);
  assert.equal(
    h.persistedJobs.has("account-a\u0000" + h.product.id),
    true,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /recovery record could not be cleared.*remains blocked/i.test(
        notice.props.message,
      ),
    ),
  );

  cleanup?.();
});

test("running-record persistence failure keeps the submitting marker and submission lock", async () => {
  const h = savedTryOnHarness({
    postSuccess: true,
    runningFailure: true,
  });

  const cleanup = await submitSavedTryOn(h);

  assert.deepEqual(h.events, [
    "marker",
    "post",
    "running",
    "poll",
    "status",
  ]);
  assert.equal(
    h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
    "submitting",
  );
  assert.equal(
    h.requests.filter((request) => request.path === "/api/try-on/me").length,
    1,
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /restart recovery could not be saved/i.test(notice.props.message),
    ),
  );
  assert.ok(
    all(h.render(), "AccountNotice").every(
      (notice) => !/No try-on request was sent/.test(notice.props.message),
    ),
  );
  cleanup?.();
});

test("unmount or account switch after running persistence prevents polling and preserves the job ID", async () => {
  for (const interruption of ["unmount", "switch"] as const) {
    const h = savedTryOnHarness({
      postSuccess: true,
      deferRunning: true,
    });

    const cleanup = await submitSavedTryOn(h);
    assert.deepEqual(h.events, ["marker", "post", "running"]);
    assert.equal(
      h.persistedJobs.get("account-a\u0000" + h.product.id)?.state,
      "running",
    );

    if (interruption === "unmount") cleanup?.();
    else h.session.bind("account-b");

    h.releaseRunning();
    await flush();

    assert.deepEqual(h.events, ["marker", "post", "running"]);
    assert.deepEqual(
      h.persistedJobs.get("account-a\u0000" + h.product.id),
      {
        accountId: "account-a",
        productId: h.product.id,
        state: "running",
        jobId: "worker-job-123",
      },
    );
    assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  }
});

test("marker persistence failure prevents POST and releases the in-memory lock for retry", async () => {
  const h = savedTryOnHarness({ markerFailure: true });

  await submitSavedTryOn(h);

  assert.deepEqual(h.events, ["marker"]);
  assert.ok(
    h.requests.every((request) => request.path !== "/api/try-on/me"),
  );
  assert.equal(h.pending.get("account-a")?.has(h.product.id), undefined);
  assert.equal(
    find(h.render(), "Button", "Generate with saved photo").props.disabled,
    false,
  );
  assert.ok(
    all(h.render(), "AccountNotice").some((notice) =>
      /No try-on request was sent, so it is safe to retry/.test(
        notice.props.message,
      ),
    ),
  );

  h.setMarkerFailure(false);
  find(h.render(), "Button", "Generate with saved photo").props.onPress();
  modalButton(h.render(), "Generate once").props.onPress();
  await flush();

  assert.deepEqual(h.events, ["marker", "marker", "post"]);
});

test("account-scoped pending locks allow another verified account to submit the same product", async () => {
  const h = savedTryOnHarness({ accountId: "account-b" });
  h.pending.set("account-a", new Set([h.product.id]));

  await submitSavedTryOn(h);

  assert.deepEqual(h.markerCalls, [
    { accountId: "account-b", productId: h.product.id },
  ]);
  assert.deepEqual(h.events, ["marker", "post"]);
  assert.equal(h.pending.get("account-a")?.has(h.product.id), true);
  assert.equal(h.pending.get("account-b")?.has(h.product.id), true);
});

test("backgrounding a pending check leaves a read-only recovery action instead of a stuck spinner", async () => {
  const options = { deferPhoto: true };
  const h = savedTryOnHarness(options);

  let cleanup = mountSaved(h);
  await flush();

  h.background();

  let screen = h.render();

  assert.equal(all(screen, "PhotoPreview").length, 0);
  assert.equal(all(screen, "ConsentRow").length, 0);

  assert.ok(
    all(screen, "AccountNotice").every(
      (notice) => !notice.props.busy,
    ),
  );

  h.releasePhoto();
  await flush();

  assert.equal(all(h.render(), "PhotoPreview").length, 0);

  find(h.render(), "Button", "Retry account check").props.onPress();

  cleanup?.();

  options.deferPhoto = false;

  cleanup = mountSaved(h);
  await flush();

  screen = h.render();

  assert.equal(all(screen, "PhotoPreview").length, 1);
  assert.equal(find(screen, "ConsentRow").props.checked, false);

  assert.equal(
    find(screen, "Button", "Generate with saved photo").props.disabled,
    true,
  );

  assert.deepEqual(
    h.requests.map((request) => request.method),
    ["GET", "HEAD", "GET", "HEAD"],
  );

  cleanup?.();
});