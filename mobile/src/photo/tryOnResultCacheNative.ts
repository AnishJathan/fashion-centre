import { File, Paths } from "expo-file-system";
import {
  cleanupStaleTryOnResultFiles,
  createOnceCleanup,
  type StaleTryOnResultFile,
} from "./tryOnResultCache";

function isFile(entry: unknown): entry is File & StaleTryOnResultFile {
  return entry instanceof File;
}

export const prepareTryOnResultCache = createOnceCleanup(
  () => {
    try {
      cleanupStaleTryOnResultFiles(
        Paths.cache.list(),
        isFile,
        (name, error) =>
          console.warn(`Could not remove stale Try-On result file ${name}.`, error),
      );
    } catch (error) {
      console.warn("Could not inspect the Try-On result cache.", error);
    }
  },
  (error) => console.warn("Could not prepare the Try-On result cache.", error),
);
