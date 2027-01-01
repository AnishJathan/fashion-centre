export const TRY_ON_RESULT_FILE_PREFIX = "fc-try-on-result-";

export type StaleTryOnResultFile = {
  name: string;
  exists: boolean;
  delete: () => void;
};

export function cleanupStaleTryOnResultFiles(
  entries: readonly unknown[],
  isFile: (entry: unknown) => entry is StaleTryOnResultFile,
  onError: (name: string, error: unknown) => void,
) {
  for (const entry of entries) {
    if (
      !isFile(entry) ||
      !entry.name.startsWith(TRY_ON_RESULT_FILE_PREFIX)
    )
      continue;

    try {
      if (entry.exists) entry.delete();
    } catch (error) {
      onError(entry.name, error);
    }
  }
}

export function createOnceCleanup(cleanup: () => void, onError: (error: unknown) => void) {
  let pending: Promise<void> | null = null;
  return () => {
    if (!pending) {
      pending = Promise.resolve()
        .then(cleanup)
        .catch(onError);
    }
    return pending;
  };
}
