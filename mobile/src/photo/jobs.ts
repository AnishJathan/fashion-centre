/** An uncertain submission stays blocked across screen visits. The Worker also checks duplicates. */
export const pendingSubmissions = new Map<string, Set<string>>();
export function hasPendingSubmission(accountId: string, productId: string): boolean {
  return pendingSubmissions.get(accountId)?.has(productId) ?? false;
}
export function reserveSubmission(accountId: string, productId: string): boolean {
  if (hasPendingSubmission(accountId, productId)) return false;
  const products = pendingSubmissions.get(accountId) ?? new Set<string>();
  products.add(productId);
  pendingSubmissions.set(accountId, products);
  return true;
}
export function releaseSubmission(accountId: string, productId: string): void {
  const products = pendingSubmissions.get(accountId);
  if (!products) return;
  products.delete(productId);
  if (!products.size) pendingSubmissions.delete(accountId);
}
export function validJobId(value: unknown): value is string {
  return typeof value === "string" && /^[-a-zA-Z0-9_]{1,200}$/.test(value);
}
export async function tryOnFailure(response: Pick<Response, 'status'|'json'>) {
  if (response.status === 429) {
    return {
      message: 'The daily try-on limit has been reached. Try again later.',
      duplicate: false,
    };
  }
  if (response.status !== 409 && response.status !== 503)
    return { message: null, duplicate: false };

  const failure = await response.json().catch(() => null);
  if (response.status === 409 && failure?.code === 'try_on_already_submitted') {
    return {
      message: 'An identical try-on is starting or its outcome is unknown. Check again later.',
      duplicate: true,
    };
  }
  if (
    response.status === 503 &&
    failure?.code === 'try_on_upload_failed' &&
    typeof failure.message === 'string'
  ) {
    return { message: failure.message, duplicate: false };
  }
  return { message: null, duplicate: false };
}
export async function tryOnLimitMessage(response: Pick<Response, 'status'|'json'>) {
  if (response.status === 429) return 'The daily try-on limit has been reached. Try again later.';
  if (response.status !== 409) return null;
  return (await tryOnFailure(response)).message;
}
export async function pollJob(options: {
  id: string;
  read: (path: string) => Promise<{
    ok: boolean;
    json: () => Promise<{
      status: string;
    }>;
  }>;
  active: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<"succeeded" | "failed" | "stopped" | "timeout"> {
  if (!validJobId(options.id))
    throw new Error(
      "Invalid job response. Do not submit again until the outcome is confirmed.",
    );
  const sleep =
    options.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const deadline = now() + 90000;
  for (let attempt = 0; attempt < 60 && now() < deadline; attempt++) {
    await sleep(1500);
    if (!options.active()) return "stopped";
    const response = await options.read(
      "/api/try-on/" + encodeURIComponent(options.id),
    );
    if (!options.active()) return "stopped";
    if (!response.ok)
      throw new Error("Could not check the job. It may still be running.");
    const job = await response.json();
    if (!options.active()) return "stopped";
    if (job.status === "succeeded") return "succeeded";
    if (job.status === "failed" || job.status === "canceled") return "failed";
  }
  return "timeout";
}

type PollOutcome = Awaited<ReturnType<typeof pollJob>>;
const activeJobPolls = new Map<string, Promise<PollOutcome>>();

export async function pollJobOnce(
  accountId: string,
  productId: string,
  options: Parameters<typeof pollJob>[0],
): Promise<PollOutcome> {
  const key = JSON.stringify([accountId, productId, options.id]);
  while (options.active()) {
    const active = activeJobPolls.get(key);
    if (active) {
      try {
        const outcome = await active;
        if (outcome !== "stopped") return outcome;
      } catch {
        if (!options.active()) return "stopped";
      }
      continue;
    }

    if (!options.active()) return "stopped";
    const pending = pollJob(options);
    activeJobPolls.set(key, pending);
    try {
      return await pending;
    } finally {
      if (activeJobPolls.get(key) === pending) activeJobPolls.delete(key);
    }
  }
  return "stopped";
}
