
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { readStorefront } from "./core/catalogue.ts";
import { NativeStorage } from "./core/storage.ts";
import { apiFetch } from "./core/api";
import {
  COMMERCE_KEY,
  commerceReducer,
  initialCommerce,
  parseCommerce,
  type CommerceAction,
  type CommerceState,
} from "./core/commerce.ts";
import {
  parseIds,
  parseStores,
  STORES_KEY,
  toggleId,
  type Brand,
  type Product,
  type Source,
  type StoreRegistration,
} from "./core/domain.ts";
import {
  parseTheme,
  resolveTheme,
  THEME_KEY,
  type ThemePreference,
} from "./core/themePreference.ts";

import {
  emptyHistory,
  readHistory,
  recordVisit,
  HISTORY_KEY,
  type BrowsingHistory,
} from "./core/browsingHistory";

import {
  emptyStylePreferences,
  parseStylePreferences,  
  validateStylePreferences,
  type StylePreferences,
} from "./styleAnalysis.ts";

interface Snapshot {
  browsing: BrowsingHistory;
  commerce: CommerceState;
  followed: string[];
  registrations: StoreRegistration[];
  themePreference: ThemePreference;
  stylePreferences: StylePreferences;
}

export interface AppState extends Snapshot {
  clearBrowsingHistory(): Promise<void>;
  visit(store: string, product?: string): Promise<void>;
  ready: boolean;
  error: string;
  notice: string;
  clearNotice(): void;
  sources: Source[];
  brands: Brand[];
  products: Product[];
  directoryLoading: boolean;
  catalogueLoading: boolean;
  catalogueError: string;
  theme: "light" | "dark";
  reload(): Promise<void>;
  onboard(id: string): Promise<void>;
  toggleStore(id: string): Promise<void>;
  toggleFollowed(id: string): Promise<void>;
  dispatch(action: CommerceAction): Promise<boolean>;
  setTheme(value: ThemePreference): Promise<void>;
  stylePreferencesAccountId: string | null;
  stylePreferencesLoading: boolean;
  loadStylePreferences(accountId: string): Promise<StylePreferences>;
  setStylePreferences(accountId: string, value: StylePreferences): Promise<void>;
  clearStylePreferences(): void;
  exportBackup(): Promise<void>;
}

const Context = createContext<AppState | null>(null);
const repository = new NativeStorage(AsyncStorage);

const empty = (): Snapshot => ({
  browsing: emptyHistory(),
  commerce: initialCommerce(),
  followed: [],
  registrations: [],
  themePreference: "system",
  stylePreferences: emptyStylePreferences(),
});

const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Device data could not be saved. Reload and try again.";

export function AppProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const current = useRef(snapshot);
  const [ready, setReady] = useState(false);
  const initialized = useRef(false);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [publishedIds, setPublishedIds] = useState<string[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [catalogueError, setCatalogueError] = useState("");
  const [retry, setRetry] = useState(0);
  const [stylePreferencesAccountId, setStylePreferencesAccountId] =
    useState<string | null>(null);

  const [stylePreferencesLoading, setStylePreferencesLoading] =
    useState(false);
  const generation = useRef(0);
  const stylePreferencesRequest = useRef(0);
  const stylePreferencesAccount = useRef<string | null>(null);
  const catalogueAbort = useRef<AbortController | null>(null);
  const liveProducts = useRef<Product[]>([]);
  const scheme = useColorScheme();

  function publish(next: Snapshot) {
    current.current = next;
    if (mounted.current) setSnapshot(next);
  }

  function invalidateCatalogue() {
    generation.current++;
    catalogueAbort.current?.abort();
    liveProducts.current = [];

    if (mounted.current) {
      setDirectoryLoading(true);
      setBrands([]);
    }
  }

  async function reload() {
    await repository.run(async () => {
      initialized.current = false;

      if (mounted.current) {
        setReady(false);
        setError("");
      }

      invalidateCatalogue();

      try {
        const next: Snapshot = {
          browsing: await repository.read(
            HISTORY_KEY,
            readHistory,
            emptyHistory(),
          ),
          commerce: await repository.read(
            COMMERCE_KEY,
            parseCommerce,
            initialCommerce(),
          ),
          registrations: await repository.read(
            STORES_KEY,
            parseStores,
            [],
          ),
          followed: await repository.read(
            "fc.followed",
            parseIds,
            [],
          ),
          themePreference: await repository.read(
            THEME_KEY,
            parseTheme,
            "system" as ThemePreference,
          ),
          stylePreferences: emptyStylePreferences(),
        };

        publish(next);
        initialized.current = true;

        if (mounted.current) {
          setReady(true);
          setRetry((n) => n + 1);

          if (repository.recoveryNeeded()) {
            setNotice(
              "Some saved records need repair. Original data will be preserved before your next change.",
            );
          }
        }
      } catch (e) {
        if (mounted.current) setError(message(e));
      }
    });
  }

  useEffect(() => {
    mounted.current = true;
    void reload();

    return () => {
      mounted.current = false;
      invalidateCatalogue();
    };
  }, []);

  // Loads demo catalogues and authenticated Shopify products separately.
  useEffect(() => {
    if (!ready) return;

    const abort = new AbortController();
    catalogueAbort.current = abort;
    const version = ++generation.current;

    const valid = () =>
      mounted.current &&
      !abort.signal.aborted &&
      version === generation.current;

    setDirectoryLoading(true);
    setCatalogueLoading(true);
    setCatalogueError("");
    setBrands([]);
    liveProducts.current = [];

    const saved = current.current.registrations;

    const enabled = [
      ...saved.filter((s) => s.enabled),
      ...publishedIds
        .filter((id) => !saved.some((s) => s.id === id))
        .map((id) => ({ id })),
    ];

    let directoryError = "";
    let storeErrors: string[] = [];

    const publishErrors = () =>
      setCatalogueError(
        [directoryError, ...storeErrors].filter(Boolean).join("\n"),
      );

    void readStorefront(
      enabled.map((s) => s.id),
      abort.signal,
      (result) => {
        if (!valid()) return;

        setSources(
          result.status === "fulfilled" ? result.value : [],
        );

        if (result.status === "fulfilled") {
          const ids = result.value
            .filter((s) => s.preview || s.key.startsWith("shop-"))
            .map((s) => s.key)
            .sort();

          setPublishedIds((previous) =>
            previous.join(",") === ids.join(",") ? previous : ids,
          );
        }

        setDirectoryLoading(false);

        directoryError =
          result.status === "rejected"
            ? message(result.reason)
            : "";

        publishErrors();
      },
      (results) => {
        if (!valid()) return;

        const loadedBrands = results.flatMap((r) =>
          r.status === "fulfilled" ? [r.value] : [],
        );

        storeErrors = results.flatMap((r, i) =>
          r.status === "rejected"
            ? [enabled[i].id + ": " + message(r.reason)]
            : [],
        );

        setBrands(loadedBrands);
        liveProducts.current = loadedBrands.flatMap((brand) => brand.products);

        publishErrors();
        setCatalogueLoading(false);
      },
    );

    return () => abort.abort();
  }, [ready, snapshot.registrations, retry, publishedIds]);

  async function mutate(
    operation: () => Promise<void>,
  ): Promise<void> {
    await repository.run(async () => {
      try {
        if (!initialized.current) {
          throw new Error(
            "Wait for device data to load, or reload after a storage error.",
          );
        }

        await operation();

        if (mounted.current) setError("");
      } catch (e) {
        if (mounted.current) setError(message(e));
      }
    });
  }

  async function changeStores(
    update: (old: StoreRegistration[]) => StoreRegistration[],
  ) {
    await mutate(async () => {
      const registrations = update(current.current.registrations);

      await repository.write(STORES_KEY, registrations);

      invalidateCatalogue();

      publish({
        ...current.current,
        registrations,
      });
    });
  }

  async function onboard(id: string) {
    await changeStores((old) => {
      if (!sources.some((s) => s.key === id)) {
        throw new Error(
          "Reload the store directory before onboarding this store.",
        );
      }

      return old.some((s) => s.id === id)
        ? old.map((s) =>
            s.id === id ? { ...s, enabled: true } : s,
          )
        : [
            ...old,
            {
              id,
              enabled: true,
              onboardedAt: new Date().toISOString(),
            },
          ];
    });
  }

  async function toggleStore(id: string) {
    await changeStores((old) =>
      old.map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s,
      ),
    );
  }

  async function toggleFollowed(id: string) {
    await mutate(async () => {
      if (!id) {
        throw new Error("A store reference is required.");
      }

      const followed = toggleId(current.current.followed, id);

      await repository.write("fc.followed", followed);

      publish({
        ...current.current,
        followed,
      });
    });
  }

  async function dispatch(
    action: CommerceAction,
  ): Promise<boolean> {
    let changed = false;

    await mutate(async () => {
      let safeAction = action;

      if (action.type === "add" || action.type === "checkout") {
        await repository.assertCurrent(STORES_KEY);

        const id =
          action.type === "add"
            ? action.product.brandId
            : action.brandId;

        const isEnabledStore =
          current.current.registrations.find((s) => s.id === id)
            ?.enabled ?? publishedIds.includes(id);

        if (!isEnabledStore) {
          throw new Error(
            "Enable this store before adding items or checking out.",
          );
        }

        if (action.type === "add") {
          const product = liveProducts.current.find(
            (p) =>
              p.id === action.product.id &&
              p.brandId === id,
          );

          if (!product) {
            throw new Error(
              "Reload this catalogue before adding the item.",
            );
          }

          safeAction = {
            ...action,
            product,
          };
        } else {
          safeAction = {
            ...action,
            catalogue: liveProducts.current.filter(
              (p) => p.brandId === id,
            ),
          };
        }
      }

      const next = commerceReducer(
        current.current.commerce,
        safeAction,
      );

      if (next === current.current.commerce) return;

      await repository.write(COMMERCE_KEY, next);

      publish({
        ...current.current,
        commerce: next,
      });

      changed = true;
    });

    return changed;
  }

  async function setTheme(
    themePreference: ThemePreference,
  ) {
    await mutate(async () => {
      parseTheme(JSON.stringify(themePreference));

      await repository.write(THEME_KEY, themePreference);

      publish({
        ...current.current,
        themePreference,
      });
    });
  }

 
  async function loadStylePreferences(accountId: string): Promise<StylePreferences> {
    if (!accountId.trim()) {
      throw new Error("A signed-in account is required.");
    }

    const requestId = ++stylePreferencesRequest.current;
    stylePreferencesAccount.current = accountId;

    setStylePreferencesAccountId(accountId);
    setStylePreferencesLoading(true);

    publish({
      ...current.current,
      stylePreferences: emptyStylePreferences(),
    });

    try {
      const response = await apiFetch(
        "/api/users/me/style-preferences",
        {
          method: "GET",
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error(
          response.status === 401
            ? "Please sign in again to load your style preferences."
            : "Could not load your saved style preferences.",
        );
      }

      const data: unknown = await response.json();

      if (
        requestId !== stylePreferencesRequest.current ||
        stylePreferencesAccount.current !== accountId
      ) {
        throw new Error("The style preferences request is no longer current.");
      }

      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("The saved style preferences response is invalid.");
      }

      const preferences = (data as { preferences?: unknown }).preferences;

      let savedPreferences = emptyStylePreferences();

      if (preferences !== null && preferences !== undefined) {
        const parsed = parseStylePreferences(
          JSON.stringify(preferences) ?? "",
        );

        if (!parsed) {
          throw new Error("The saved style preferences are invalid.");
        }

        savedPreferences = parsed;
      }

      publish({
        ...current.current,
        stylePreferences: savedPreferences,
      });

      setError("");
      return savedPreferences;
    } catch (e) {
      if (
        requestId === stylePreferencesRequest.current &&
        stylePreferencesAccount.current === accountId
      ) {
        setError(message(e));
      }

      throw e;
    } finally {
      if (
        requestId === stylePreferencesRequest.current &&
        stylePreferencesAccount.current === accountId
      ) {
        setStylePreferencesLoading(false);
      }
    }
  }

  async function setStylePreferences(
    accountId: string,
    value: StylePreferences,
  ): Promise<void> {
    if (!validateStylePreferences(value)) {
      throw new Error("Style preferences are invalid.");
    }

    if (
      !accountId ||
      stylePreferencesAccount.current !== accountId ||
      stylePreferencesAccountId !== accountId
    ) {
      throw new Error(
        "Your account preferences are not loaded. Please try again.",
      );
    }

    const requestId = stylePreferencesRequest.current;

    const response = await apiFetch(
      "/api/users/me/style-preferences",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ preferences: value }),
      },
    );

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? "Please sign in again before saving your preferences."
          : "Your style preferences could not be saved.",
      );
    }

    const data: unknown = await response.json();

      if (
        requestId !== stylePreferencesRequest.current ||
        stylePreferencesAccount.current !== accountId
      ) {
        throw new Error("The style preferences request is no longer current.");
      }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("The saved preferences response is invalid.");
    }

    const saved = parseStylePreferences(
      JSON.stringify((data as { preferences?: unknown }).preferences) ?? "",
    );

    if (!saved) {
      throw new Error("The server returned invalid style preferences.");
    }

    publish({
      ...current.current,
      stylePreferences: saved,
    });

    setError("");
  }

  function clearStylePreferences(): void {
    stylePreferencesRequest.current++;
    stylePreferencesAccount.current = null;

    setStylePreferencesAccountId(null);
    setStylePreferencesLoading(false);

    publish({
      ...current.current,
      stylePreferences: emptyStylePreferences(),
    });
  }


  async function exportBackup() {
    try {
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error("Sharing is unavailable on this device.");
      }

      const backup = await repository.run(() =>
        repository.backup(),
      );

      if (!FileSystem.cacheDirectory) {
        throw new Error(
          "Temporary device storage is unavailable.",
        );
      }

      const uri =
        FileSystem.cacheDirectory +
        "fashion-centre-local-backup-" +
        Date.now() +
        ".json";

      try {
        await FileSystem.writeAsStringAsync(
          uri,
          JSON.stringify(backup, null, 2),
        );

        await Sharing.shareAsync(uri, {
          mimeType: "application/json",
          UTI: "public.json",
          dialogTitle: "Export private shopping records",
        });

        if (mounted.current) {
          setNotice(
            "Backup sharing opened. Keep your local shopping records private.",
          );
        }
      } finally {
        await FileSystem.deleteAsync(uri, {
          idempotent: true,
        });
      }
    } catch (e) {
      if (mounted.current) setError(message(e));
    }
  }

  const value: AppState = {
    ...snapshot,

    clearBrowsingHistory: () =>
      mutate(async () => {
        const browsing = emptyHistory();

        await repository.write(HISTORY_KEY, browsing);

        publish({
          ...current.current,
          browsing,
        });

        if (mounted.current) {
          setNotice("Browsing history cleared.");
        }
      }),

    visit: (store, product) =>
      mutate(async () => {
        const previous = current.current.browsing;
        const browsing = recordVisit(
          previous,
          store,
          product,
        );

        if (browsing === previous) return;

        await repository.write(HISTORY_KEY, browsing);

        publish({
          ...current.current,
          browsing,
        });
      }),

    ready,
    error,
    notice,
    clearNotice: () => setNotice(""),

    sources,
    brands,
    products: brands.flatMap((b) => b.products),

    directoryLoading,
    catalogueLoading,
    catalogueError,

    theme: resolveTheme(
      snapshot.themePreference,
      scheme === "dark",
    ),

    reload,
    onboard,
    toggleStore,
    toggleFollowed,
    dispatch,
    setTheme,
    stylePreferencesAccountId,
    stylePreferencesLoading,
    loadStylePreferences,
    setStylePreferences,
    clearStylePreferences,
    exportBackup,
  };

  return (
    <Context.Provider value={value}>
      {children}
    </Context.Provider>
  );
}

export function useApp(): AppState {
  const value = useContext(Context);

  if (!value) {
    throw new Error(
      "useApp must be used within AppProvider.",
    );
  }

  return value;
}
