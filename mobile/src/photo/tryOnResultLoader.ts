import { apiFetch } from "../core/api.ts";
import { sessionResultPath } from "../profileSession.ts";

export type TryOnResultFile = {
  uri: string;
  write: (bytes: Uint8Array) => Promise<void>;
  delete: () => void | Promise<void>;
};

export type LoadedTryOnResult = {
  uri: string;
  cleanup: () => Promise<void>;
};

export function createTryOnResultImageLease(
  cleanup: () => Promise<void>,
  onCleanupError: (error: unknown) => void,
) {
  let imageLoadEnded = false;
  let released = false;
  let cleanupStarted = false;

  const cleanIfSafe = () => {
    if (!imageLoadEnded || !released || cleanupStarted) return;
    cleanupStarted = true;
    void cleanup().catch(onCleanupError);
  };

  return {
    onLoadEnd() {
      imageLoadEnded = true;
      cleanIfSafe();
    },
    onLoadError() {
      released = true;
      cleanIfSafe();
    },
    release() {
      released = true;
      cleanIfSafe();
    },
  };
}

export async function loadAuthenticatedTryOnResult(
  jobId: string,
  signal: AbortSignal,
  isCurrent: () => boolean,
  createFile: () => TryOnResultFile | Promise<TryOnResultFile>,
): Promise<LoadedTryOnResult | null> {
  const active = () => !signal.aborted && isCurrent();
  if (!active()) return null;

  const response = await apiFetch(sessionResultPath(jobId), {
    signal,
    cache: "no-store",
  });
  if (!active()) return null;
  if (!response.ok)
    throw new Error(`Could not load the generated result (HTTP ${response.status}).`);

  const contentType = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (contentType !== "image/jpeg")
    throw new Error("The generated result was not a supported image.");

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!active()) return null;
  if (bytes.length === 0)
    throw new Error("The generated result image was empty.");

  const file = await createFile();
  if (!active()) {
    await file.delete();
    return null;
  }
  let removed = false;
  const cleanup = async () => {
    if (removed) return;
    await file.delete();
    removed = true;
  };

  try {
    await file.write(bytes);
    if (!active()) {
      await cleanup();
      return null;
    }
    return { uri: file.uri, cleanup };
  } catch (error) {
    try {
      await cleanup();
    } catch (cleanupError) {
      const originalMessage =
        error instanceof Error ? error.message : String(error);
      const cleanupMessage =
        cleanupError instanceof Error
          ? cleanupError.message
          : String(cleanupError);
      console.warn("Could not remove a temporary Try-On result image.", cleanupError);
      throw new Error(
        `${originalMessage} Temporary result cleanup also failed: ${cleanupMessage}`,
      );
    }
    throw error;
  }
}
