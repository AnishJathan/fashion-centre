import { useEffect, useState } from "react";
import { File, Paths } from "expo-file-system";
import { tryOnSession, type AccountTicket } from "../profileSession";
import {
  createTryOnResultImageLease,
  loadAuthenticatedTryOnResult,
} from "./tryOnResultLoader";
import { prepareTryOnResultCache } from "./tryOnResultCacheNative";
import { TRY_ON_RESULT_FILE_PREFIX } from "./tryOnResultCache";

type ResultState = {
  key: string;
  uri: string | null;
  loading: boolean;
  error: string | null;
  onLoadEnd: () => void;
  onLoadError: () => void;
};

let nextTemporaryFile = 0;

async function createResultFile() {
  await prepareTryOnResultCache();
  const file = new File(
    Paths.cache,
    `${TRY_ON_RESULT_FILE_PREFIX}${Date.now()}-${++nextTemporaryFile}-${Math.random()
      .toString(36)
      .slice(2, 10)}.jpg`,
  );
  return {
    uri: file.uri,
    write: (bytes: Uint8Array) => file.write(bytes),
    delete: () => {
      if (file.exists) file.delete();
    },
  };
}

function reportCleanupFailure(error: unknown) {
  console.warn("Could not remove a temporary Try-On result image.", error);
}

export function useAuthenticatedTryOnResult(
  jobId: string | null,
  ticket: AccountTicket | null,
  retryKey = 0,
) {
  const accountId = ticket?.accountId ?? "";
  const revision = ticket?.revision ?? -1;
  const key = `${accountId}\u0000${revision}\u0000${jobId ?? ""}\u0000${retryKey}`;
  const [state, setState] = useState<ResultState>({
    key: "",
    uri: null,
    loading: false,
    error: null,
    onLoadEnd: () => {},
    onLoadError: () => {},
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let imageLease: ReturnType<typeof createTryOnResultImageLease> | null = null;
    const isCurrent = () =>
      active && !controller.signal.aborted && !!ticket &&
      tryOnSession.current(ticket);

    if (!jobId || !ticket || !isCurrent()) {
      setState({
        key,
        uri: null,
        loading: false,
        error: null,
        onLoadEnd: () => {},
        onLoadError: () => {},
      });
      return () => {
        active = false;
        controller.abort();
      };
    }

    setState({
      key,
      uri: null,
      loading: true,
      error: null,
      onLoadEnd: () => {},
      onLoadError: () => {},
    });
    void loadAuthenticatedTryOnResult(
      jobId,
      controller.signal,
      isCurrent,
      createResultFile,
    )
      .then((loaded) => {
        if (!loaded) return;
        if (!isCurrent()) {
          void loaded.cleanup().catch(reportCleanupFailure);
          return;
        }
        imageLease = createTryOnResultImageLease(
          loaded.cleanup,
          reportCleanupFailure,
        );
        setState({
          key,
          uri: loaded.uri,
          loading: false,
          error: null,
          onLoadEnd: imageLease.onLoadEnd,
          onLoadError: imageLease.onLoadError,
        });
      })
      .catch((error: unknown) => {
        if (isCurrent()) {
          setState({
            key,
            uri: null,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not load the generated result.",
            onLoadEnd: () => {},
            onLoadError: () => {},
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
      imageLease?.release();
    };
  }, [jobId, accountId, revision, retryKey, key]);

  if (!jobId || !ticket || !tryOnSession.current(ticket))
    return {
      uri: null,
      loading: false,
      error: null,
      onLoadEnd: () => {},
      onLoadError: () => {},
    };
  if (state.key !== key)
    return {
      uri: null,
      loading: true,
      error: null,
      onLoadEnd: () => {},
      onLoadError: () => {},
    };
  return {
    uri: state.uri,
    loading: state.loading,
    error: state.error,
    onLoadEnd: state.onLoadEnd,
    onLoadError: state.onLoadError,
  };
}
