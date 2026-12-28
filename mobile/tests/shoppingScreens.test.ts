import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as shopper from "../src/core/shopper.ts";
import * as commerce from "../src/core/commerce.ts";
import * as domain from "../src/core/domain.ts";
import * as experience from "../src/experience.ts";
import * as home from "../src/commerceHome.ts";
import type { Route } from "../src/navigation.ts";

// Render the real screen coordinator with inert native components and in-memory
// app state. This checks callbacks and route scope, not pixel/device behavior.
type Element = {
  type: string | symbol | ((props: any) => Element);
  props: any;
};
const source = ts.transpileModule(
  fs.readFileSync(
    new URL("../src/ShoppingScreens.tsx", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  },
).outputText;
const product = (brandId: string, available = true): domain.Product => ({
  id: `${brandId}:piece`,
  brandId,
  brandName: `Store ${brandId}`,
  name: `Piece ${brandId}`,
  category: "Dress",
  image: "https://cdn.shopify.com/piece.jpg",
  moreVariants: false,
  variants: [
    {
      key: "medium",
      id: "medium",
      title: "Medium",
      amount: 25,
      currency: "USD",
      available,
      options: { Size: "M" },
    },
  ],
});
const line = (p: domain.Product, quantity = 1) => ({
  productId: p.id,
  brandId: p.brandId,
  brandName: p.brandName,
  variantKey: "medium",
  size: "M",
  quantity,
});
function harness(
  route: Route,
  overrides: Record<string, any> = {},
  insets = { top: 0, bottom: 0, left: 0, right: 0 },
  dimensions = { width: 390, height: 844, fontScale: 1 },
) {
  const products = [product("a"), product("b")];
  const actions: any[] = [],
    navigation: Route[] = [],
    updates: { index: number; value: any }[] = [],
    states: any[] = [],
    focusCallbacks: (() => () => void)[] = [],
    effectCleanups: (() => void)[] = [],
    cleanups: (() => void)[] = [];
  const a = {
    products,
    brands: products.map((p) => ({
      id: p.brandId,
      name: p.brandName,
      products: [p],
    })),
    sources: [],
    registrations: [{ id: "a", enabled: true }],
    saved: [],
    followed: [] as string[],
    directoryLoading: false,
    catalogueLoading: false,
    catalogueError: "",
    commerce: { cart: [], orders: [], legacySamples: [] },
    dispatch: async (action: any) => {
      actions.push(action);
      return true;
    },
    toggleSaved: async (id: string) => {
      actions.push({ type: "save", id });
    },
    toggleFollowed: async (id: string) => {
      actions.push({ type: "follow", id });
      a.followed = a.followed.includes(id) ? a.followed.filter((value: string) => value !== id) : [...a.followed, id];
    },
    reload: async () => {},
    ...overrides,
  };
  let stateCursor = 0, refCursor = 0, effectCursor = 0, focusCursor = 0;
  const refs: any[] = [], effects: boolean[] = [];
  const React = {
    Fragment: Symbol("Fragment"),
    createElement: (type: Element["type"], props: any, ...children: any[]) => ({
      type,
      props: { ...props, children },
    }),
    memo: (component: any) => component,
    useMemo: (factory: () => any) => factory(),
    useState: (value: any) => {
      const index = stateCursor++;
      if (!(index in states)) states[index] = typeof value === "function" ? value() : value;
      return [
        states[index],
        (v: any) => {
          states[index] = typeof v === "function" ? v(states[index]) : v;
          updates.push({ index, value: states[index] });
        },
      ];
    },
    useRef: (value: any) => { const index = refCursor++; return refs[index] ??= { current: value }; },
    useEffect: (callback: () => void | (() => void)) => {
      const index = effectCursor++;
      if (!effects[index]) { effects[index] = true; const cleanup = callback(); if (cleanup) effectCleanups.push(cleanup); }
    },
    useCallback: (callback: any) => callback,
  };
  const ui = Object.fromEntries(
    [
      "Screen",
      "Title",
      "Heading",
      "Body",
      "Button",
      "Card",
      "Field",
      "Badge",
      "Row",
      "Choices",
      "Photo",
      "Status",
      "Icon",
    ].map((name) => [name, name]),
  );
  const imports: Record<string, any> = {
    react: { __esModule: true, default: React, ...React },
    "./Typography": { Text: "Text", TextInput: "TextInput", displayFont: "DMSerifText" },
    "react-native": {
      ActivityIndicator: "ActivityIndicator",
      FlatList: "FlatList",
      Image: "Image",
      Linking: { openURL: async () => {} },
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Text: "Text",
      View: "View",
      useWindowDimensions: () => dimensions,
    },
    "@react-navigation/native": {
      useFocusEffect: (callback: () => () => void) => {
        const index = focusCursor++;
        if (!focusCallbacks[index]) { focusCallbacks[index] = callback; cleanups.push(callback()); }
      },
    },
    "react-native-safe-area-context": {
      useSafeAreaInsets: () => insets,
    },
    "./Experience.tsx": { ExperienceIntro: "ExperienceIntro" },
    "./CommerceHome.tsx": {
      CommerceHome: "CommerceHome",
      HomeProductCard: "HomeProductCard",
      StoreRail: "StoreRail",
    },
    "./BrandStorefront": { BrandStorefront: "BrandStorefront" },
    "./BrandMark": { BrandMark: "BrandMark" },
    "./FilterModal": { FilterModal: "FilterModal" },
    "./experience": experience,
    "./experience.ts": experience,
    "./commerceHome.ts": home,
    "./core/shopper": shopper,
    "./core/commerce": commerce,
    "./core/domain": domain,
    "./core/storeCheckout": { isLiveStore: (id: string) => id?.startsWith("shop-"), storeCheckout: async () => { throw Error("No checkout configured"); } },
    "./core/api": { apiFetch: async () => { throw Error("No API configured"); } },
    "./state": { useApp: () => a },
    "./ui": { ...ui, usePalette: () => ({}) },
    "./ShoppingComponents": Object.fromEntries(
      [
        "ProductGrid",
        "ShoppingEmpty",
        "ShoppingCard",
        "ShoppingHeader",
        "ShoppingLine",
        "ShoppingNotice",
      ].map((name) => [
        name,
        (props: any) => React.createElement(name, props, props.children),
      ]),
    ),
  };
  const module = { exports: {} as any };
  new Function(
    "require",
    "module",
    "exports",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "fetch",
    source,
  )(
    (name: string) => {
      assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`);
      return imports[name];
    },
    module,
    module.exports,
    (callback: () => void) => {
      callback();
      return 1;
    },
    () => {},
    () => assert.fail("Screen must not issue its own network requests"),
  );
  const nodes: Element[] = [];
  function visit(node: any): void {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== "object") return;
    if (typeof node.type === "function") {
      visit(node.type(node.props));
      return;
    }
    nodes.push(node);
    visit(node.props?.children);
  }
  const render = () => {
    stateCursor = refCursor = effectCursor = focusCursor = 0;
    nodes.length = 0;
    visit(
      module.exports.ShoppingScreen({
        route,
        navigate: (next: Route) => navigation.push(next),
        back: () => navigation.push({ name: "home" }),
      }),
    );
  };
  render();
  return {
    render,
    a,
    nodes,
    actions,
    navigation,
    updates,
    states,
    blur: () => cleanups.splice(0).forEach((fn) => fn()),
    refocus: () =>
      focusCallbacks.forEach((callback) => cleanups.push(callback())),
    unmount: () => {
      cleanups.splice(0).forEach((fn) => fn());
      effectCleanups.splice(0).forEach((fn) => fn());
    },
    find: (type: string, label?: string) =>
      nodes.find(
        (n) => n.type === type && (!label || n.props.label === label),
      )!,
  };
}

type Harness = ReturnType<typeof harness>;

// ---- shared helpers -------------------------------------------------------
const content = (value: any): string =>
  Array.isArray(value)
    ? value.map(content).join("")
    : value && typeof value === "object"
      ? content(value.props?.children)
      : value == null || typeof value === "boolean"
        ? ""
        : String(value);

const compactControl = (h: Harness, label: string, occurrence = 0) => {
  const node = h.nodes.filter(
    (n) => n.type === "Pressable" && n.props.accessibilityLabel === label,
  )[occurrence];
  assert.ok(node, `Missing compact control: ${label}`);
  return node;
};

/** The catalogue grid renders nothing until it has been measured. */
const showGrid = (h: Harness, width = 390) => {
  const grid = h.nodes.find((n) => n.type === "View" && n.props.style?.columnGap === 10);
  assert.ok(grid, "Missing catalogue grid");
  grid!.props.onLayout({ nativeEvent: { layout: { width } } });
  h.render();
};
const gridIds = (h: Harness) =>
  h.nodes.filter((n) => n.type === "HomeProductCard").map((n) => n.props.product.id);
const catalogueTitle = (h: Harness) =>
  content(h.nodes.find((n) => n.props.testID === "catalogue-title"));
const catalogueCount = (h: Harness) =>
  content(h.nodes.find((n) => n.props.testID === "catalogue-count"));
const activeFilters = (h: Harness) =>
  h.nodes.find((n) => n.props.testID === "catalogue-active-filters");
const press = (h: Harness, label: string) => {
  compactControl(h, label).props.onPress();
  h.render();
};
const applyFilters = (h: Harness, selection: Record<string, string>) => {
  h.find("FilterModal").props.onApply(selection);
  h.render();
};
const openBrowse = (h: Harness, selection?: Record<string, any>) => {
  h.find("CommerceHome").props.onBrowse(selection);
  h.render();
  showGrid(h);
};

function homeCatalogue() {
  const priced = (id: string, currency: string, amount: number, available = true) => {
    const p = product(id, available);
    p.variants[0] = { ...p.variants[0], currency, amount };
    return p;
  };
  return [
    priced("usd-high", "USD", 80),
    priced("eur-low", "EUR", 5),
    priced("usd-low", "USD", 10),
    priced("usd-boundary", "USD", 25),
    priced("usd-unavailable", "USD", 1, false),
  ];
}

// ---- grids and product page ----------------------------------------------
test("shopping grids preserve brand scope without exposing or changing existing saved records", () => {
  const saved = ["a:piece", "b:piece", "a:missing"];
  const h = harness({ name: "home", brandId: "a" }, { saved });
  openBrowse(h);
  assert.deepEqual(gridIds(h), ["a:piece"]);
  assert.equal(h.find("Button", "Remove saved reference"), undefined);
  assert.deepEqual(h.a.saved, saved);
  assert.deepEqual(h.actions, []);
});

test("product actions keep gallery, try-on and cart attached to the product owner", () => {
  const h = harness({ name: "product", productId: "a:piece", brandId: "a" });
  compactControl(h, "Check this store catalogue").props.onPress();
  compactControl(h, "Try it on").props.onPress();
  compactControl(h, "View cart →").props.onPress();
  assert.deepEqual(h.navigation, [
    { name: "photos", productId: "a:piece", brandId: "a" },
    { name: "try-on", productId: "a:piece", brandId: "a" },
    { name: "cart", productId: "a:piece", brandId: "a" },
  ]);
});

test("product Try On stays primary before description with wishlist controls removed", () => {
  const h = harness(
    { name: "product", productId: "a:piece", brandId: "a" },
    { products: [{ ...product("a"), description: "Description" }] },
  );
  const tryOn = compactControl(h, "Try it on");
  const addToCart = compactControl(h, "Add to cart");
  assert.ok(h.nodes.indexOf(tryOn) < h.nodes.indexOf(addToCart), "Try On comes before Add to cart");
  const about = h.nodes.findIndex(
    (n) => n.type === "Heading" && content(n.props.children).includes("About this piece"),
  );
  assert.ok(about > h.nodes.indexOf(addToCart), "Description comes after the actions");
  assert.equal(h.nodes.some((n) => /save piece|saved · remove|wishlist/i.test(n.props.label || n.props.accessibilityLabel || "")), false);
  compactControl(h, "Add my photo").props.onPress();
  assert.deepEqual(h.navigation, [{ name: "prepare", productId: "a:piece", brandId: "a" }]);
  assert.deepEqual(h.actions, []);
});

test("product screens never expose a saved-state action or mutate retained records", () => {
  for (const saved of [[], ["a:piece", "a:unavailable"]]) {
    const h = harness(
      { name: "product", productId: "a:piece", brandId: "a" },
      { saved, toggleSaved: () => assert.fail("Wishlist records must not be changed") },
    );
    assert.equal(h.nodes.some((n) => /save piece|saved · remove|wishlist/i.test(n.props.label || n.props.accessibilityLabel || "")), false);
    assert.equal(h.nodes.some((n) => n.props.name === "heart" || n.props.icon === "heart"), false);
    compactControl(h, "Try it on").props.onPress();
    compactControl(h, "View cart →").props.onPress();
    assert.deepEqual(h.a.saved, saved);
    assert.deepEqual(h.actions, []);
    assert.deepEqual(h.navigation, [
      { name: "try-on", productId: "a:piece", brandId: "a" },
      { name: "cart", productId: "a:piece", brandId: "a" },
    ]);
  }
});

// ---- cart and checkout -----------------------------------------------------
test("cart renders retained unavailable lines with quantity limits and explicit removal", () => {
  const p = product("a", false);
  const h = harness(
    { name: "cart", brandId: "a" },
    {
      products: [p],
      commerce: {
        cart: [line(p, 1), { ...line(p, 99), variantKey: "missing" }, line(product("b"))],
        orders: [],
        legacySamples: [],
      },
    },
  );
  const withPrefix = (prefix: string) =>
    h.nodes.filter((n) => n.type === "Pressable" && n.props.accessibilityLabel?.startsWith(prefix));
  assert.equal(withPrefix("Remove").length, 2, "Only this store's lines are shown");
  assert.equal(withPrefix("Decrease quantity")[0].props.disabled, true);
  assert.equal(withPrefix("Increase quantity")[1].props.disabled, true);
  assert.equal(h.find("Button", "Review demo checkout").props.disabled, true);
  assert.equal(h.actions.length, 0);
  withPrefix("Remove")[0].props.onPress();
  assert.equal(h.actions[0].type, "remove");
});

test("duplicate checkout taps submit once and leaving blocks late completion navigation", async () => {
  let complete!: (value: boolean) => void;
  const pending = new Promise<boolean>((resolve) => {
    complete = resolve;
  });
  let calls = 0;
  const h = harness(
    { name: "checkout", brandId: "a" },
    {
      commerce: {
        cart: [line(product("a")), line(product("b"))],
        orders: [],
        legacySamples: [],
      },
      dispatch: () => {
        calls++;
        return pending;
      },
    },
  );
  assert.equal(
    h.nodes.filter((n) => n.type === "Text" && content(n).startsWith("Quantity")).length,
    1,
    "Only this store's line is reviewed",
  );
  const button = h.find("Button", "Place demo order");
  assert.equal(button.props.disabled, false);
  button.props.onPress();
  button.props.onPress();
  assert.equal(calls, 1);
  h.blur();
  complete(true);
  await pending;
  await Promise.resolve();
  assert.deepEqual(h.navigation, []);
});

test("cart keeps scoped totals, quantity controls and checkout", () => {
  const products = [product("a"), product("b")];
  const cart = [line(products[0], 2), line(products[1], 3)];
  const h = harness({ name: "cart", brandId: "a" }, { commerce: { cart, orders: [], legacySamples: [] } });
  assert.match(h.nodes.filter((n) => n.type === "Text").map(content).join(" "), /50/);
  compactControl(h, "Decrease quantity of Piece a").props.onPress();
  compactControl(h, "Increase quantity of Piece a").props.onPress();
  compactControl(h, "Remove Piece a from cart").props.onPress();
  assert.deepEqual(h.actions, [
    { type: "adjust", ...cart[0], delta: -1 },
    { type: "adjust", ...cart[0], delta: 1 },
    { type: "remove", ...cart[0] },
  ]);
  h.find("Button", "Review demo checkout").props.onPress();
  assert.deepEqual(h.navigation, [{ name: "checkout", brandId: "a" }]);
  const checkout = harness(h.navigation[0], { commerce: { cart, orders: [], legacySamples: [] } });
  assert.equal(checkout.nodes.some((n) => n.props.accessibilityLabel?.startsWith("Remove")), false);
  assert.equal(checkout.find("Button", "Place demo order").props.disabled, false);
  assert.deepEqual(checkout.actions, []);
  assert.deepEqual(h.a.commerce.cart, cart);
});

for (const flow of ["product", "checkout"] as const) {
  const action = (h: Harness) =>
    flow === "product" ? compactControl(h, "Add to cart") : h.find("Button", "Place demo order");
  test(`${flow} unlocks after returning before storage completion without stale feedback`, async () => {
    for (const outcome of [true, false, "reject"] as const) {
      let complete!: (value: boolean) => void;
      let fail!: (error: Error) => void;
      const pending = new Promise<boolean>((resolve, reject) => {
        complete = resolve;
        fail = reject;
      });
      let calls = 0;
      const h = harness(
        { name: flow, productId: "a:piece", brandId: "a" },
        {
          commerce: {
            cart: flow === "checkout" ? [line(product("a"))] : [],
            orders: [],
            legacySamples: [],
          },
          dispatch: () => {
            calls++;
            return pending;
          },
        },
      );
      const busyState = h.updates[0].index; // The focus callback updates busy first.
      const button = action(h);
      button.props.onPress();
      assert.equal(h.states[busyState], true);
      h.blur();
      h.refocus();
      assert.equal(h.states[busyState], true);
      const beforeCompletion = h.updates.length;
      if (outcome === "reject") fail(Error("Simulated storage failure"));
      else complete(outcome);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      assert.equal(h.states[busyState], false, String(outcome));
      assert.deepEqual(
        h.updates.slice(beforeCompletion),
        [{ index: busyState, value: false }],
        "No stale message is published into the new focus session",
      );
      assert.deepEqual(h.navigation, [], "No stale order navigation");
      button.props.onPress();
      assert.equal(calls, 2, "The same mounted screen can submit again");
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  });
  test(`${flow} does not update state after the screen unmounts`, async () => {
    let complete!: (value: boolean) => void;
    const pending = new Promise<boolean>((resolve) => {
      complete = resolve;
    });
    const h = harness(
      { name: flow, productId: "a:piece", brandId: "a" },
      {
        commerce: {
          cart: flow === "checkout" ? [line(product("a"))] : [],
          orders: [],
          legacySamples: [],
        },
        dispatch: () => pending,
      },
    );
    action(h).props.onPress();
    h.unmount();
    const beforeCompletion = h.updates.length;
    complete(false);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    assert.equal(h.updates.length, beforeCompletion);
    assert.deepEqual(h.navigation, []);
  });
}

// ---- directory, stores, photos ---------------------------------------------
test("the store directory has a loading state independent of enabled catalogues", () => {
  const pending = harness({ name: "stores" }, { directoryLoading: true });
  assert.equal(pending.find("ActivityIndicator").props.accessibilityLabel, "Loading store directory");
  assert.equal(pending.find("ShoppingEmpty"), undefined);

  const empty = harness({ name: "stores" }, { catalogueLoading: true });
  assert.equal(empty.find("ActivityIndicator"), undefined);
  assert.equal(empty.find("ShoppingEmpty").props.title, "No demo stores loaded");
});

test("unavailable store and empty order states are explicit and recoverable", () => {
  const store = harness({ name: "brand", brandId: "missing" });
  assert.equal(store.find("ShoppingEmpty").props.title, "Store unavailable");
  store.find("ShoppingEmpty").props.onPress();
  assert.deepEqual(store.navigation, [{ name: "stores" }]);
  const order = harness({ name: "order", orderId: "missing" });
  assert.equal(order.find("ShoppingEmpty").props.title, "This record is unavailable");
  assert.ok(order.find("Button", "View demo orders"));
});

test("empty photo viewer respects landscape and home-indicator safe areas", () => {
  for (const catalogueLoading of [false, true]) {
    const h = harness(
      { name: "photos", productId: "a:piece", brandId: "a" },
      { products: [], catalogueLoading },
      { top: 0, bottom: 34, left: 48, right: 48 },
    );
    const padding = h.find("ScrollView").props.contentContainerStyle;
    assert.ok(padding.paddingLeft >= 48);
    assert.ok(padding.paddingRight >= 48);
    assert.ok(padding.paddingBottom >= 34);
    compactControl(h, "Close catalogue photos").props.onPress();
    assert.deepEqual(h.navigation, [
      { name: "product", productId: "a:piece", brandId: "a" },
    ]);
  }
});

test("brand routes render the dedicated storefront without the generic catalogue UI", () => {
  const h = harness({ name: "brand", brandId: "a" });
  const store = h.find("BrandStorefront");
  assert.equal(store.props.brand.id, "a");
  assert.equal(h.find("HomeProductCard"), undefined);
  assert.equal(h.find("Field"), undefined);
  store.props.navigate({ name: "try-on", productId: "a:piece", brandId: "a" });
  assert.deepEqual(h.navigation, [{ name: "try-on", productId: "a:piece", brandId: "a" }]);
});

test("compact brand directory opens each exact storefront without silently following", () => {
  const h = harness({ name: "brands" });
  const visit = h.nodes.filter((n) => n.type === "Button" && n.props.label === "Visit store");
  assert.equal(visit.length, 2);
  visit[1].props.onPress();
  assert.deepEqual(h.navigation, [{ name: "brand", brandId: "b" }]);
  assert.deepEqual(h.a.followed, []);
  assert.deepEqual(h.actions, []);
  compactControl(h, "Manage demo stores").props.onPress();
  assert.deepEqual(h.navigation.at(-1), { name: "stores" });
});

test("directory follows remain separate from navigation and update the exact brand", () => {
  const h = harness({ name: "brands" }, { followed: ["a", "unavailable"] });
  compactControl(h, "Follow Store b").props.onPress(); h.render();
  assert.deepEqual(h.a.followed, ["a", "unavailable", "b"]);
  assert.equal(compactControl(h, "Unfollow Store b").props.accessibilityState.selected, true);
  assert.deepEqual(h.navigation, []);
  compactControl(h, "Unfollow Store b").props.onPress(); h.render();
  assert.deepEqual(h.a.followed, ["a", "unavailable"]);
  assert.equal(compactControl(h, "Follow Store b").props.accessibilityState.selected, false);
  assert.deepEqual(h.actions, [{ type: "follow", id: "b" }, { type: "follow", id: "b" }]);
  assert.deepEqual(h.navigation, []);
  h.a.brands = h.a.brands.filter((brand: any) => brand.id !== "a"); h.render();
  assert.ok(!h.nodes.some((n) => n.props.accessibilityLabel === "Follow Store a"));
  assert.deepEqual(h.a.followed, ["a", "unavailable"], "A missing store must not erase follow identities");
});

test("equal brand names do not merge directory routes or follow identities", () => {
  const h = harness({ name: "brands" }, {
    brands: ["a", "b"].map((id) => ({ id, name: "Same name", products: [product(id)] })),
  });
  compactControl(h, "Follow Same name", 1).props.onPress(); h.render();
  assert.deepEqual(h.a.followed, ["b"]);
  h.nodes.filter((n) => n.type === "Button" && n.props.label === "Visit store")[1].props.onPress();
  assert.deepEqual(h.navigation, [{ name: "brand", brandId: "b" }]);
  assert.deepEqual(h.actions, [{ type: "follow", id: "b" }]);
});

test("directory renders each store card with its mark, categories, products and navigation", () => {
  const h = harness({ name: "brands" });

  const marks = h.nodes.filter((n) => n.type === "BrandMark");
  assert.deepEqual(
    marks.map((n) => [n.props.id, n.props.size]),
    [["a", 44], ["b", 44]],
  );

  assert.ok(compactControl(h, "Follow Store a"));
  assert.ok(compactControl(h, "Follow Store b"));

  const photoLists = h.nodes.filter(
    (n) => n.type === "FlatList" && n.props.horizontal === true,
  );

  assert.equal(photoLists.length, 2);

  const secondStoreList = photoLists[1];

  assert.deepEqual(
    secondStoreList.props.data.map((item: domain.Product) => item.id),
    ["b:piece"],
  );

  const secondStorePhoto = secondStoreList.props.renderItem({
    item: secondStoreList.props.data[0],
  });

  assert.equal(
    secondStorePhoto.props.accessibilityLabel,
    "View Piece b",
  );

  secondStorePhoto.props.onPress();

  assert.deepEqual(h.navigation, [
    { name: "product", productId: "b:piece", brandId: "b" },
  ]);

  h.nodes.filter(
    (n) => n.type === "Button" && n.props.label === "Visit store",
  )[0].props.onPress();

  assert.deepEqual(h.navigation, [
    { name: "product", productId: "b:piece", brandId: "b" },
    { name: "brand", brandId: "a" },
  ]);

  assert.deepEqual(h.actions, []);
});

test("empty compact directory has explicit recovery without fabricated follows or products", () => {
  const h = harness({ name: "brands" }, { products: [], brands: [], followed: ["retained"] });
  assert.equal(h.find("BrandMark"), undefined);
  assert.equal(h.find("HomeProductCard"), undefined);
  const empty = h.find("ShoppingEmpty");
  assert.equal(empty.props.title, "Find your first store");
  empty.props.onPress();
  assert.deepEqual(h.navigation, [{ name: "stores" }]);
  assert.deepEqual(h.a.followed, ["retained"]);
  assert.deepEqual(h.actions, []);
});

// ---- bag and orders -------------------------------------------------------
test("Bag and Orders switches are real, scoped views even when both are empty", () => {
  for (const brandId of [undefined, "a"]) for (const name of ["cart", "orders"] as const) {
    const h = harness({ name, ...(brandId ? { brandId } : {}) });
    const sections = h.nodes.filter((n) => n.props.testID?.startsWith("bag-section-"));
    assert.deepEqual(sections.map((n) => n.props.accessibilityLabel), ["Bag", "Orders"]);
    assert.equal(sections.filter((n) => n.props.accessibilityState.selected).length, 1);
    const active = sections.find((n) => n.props.accessibilityState.selected)!;
    active.props.onPress(); assert.deepEqual(h.navigation, []);
    const inactive = sections.find((n) => !n.props.accessibilityState.selected)!;
    assert.ok(inactive.props.style({ pressed: false }).minHeight >= 48);
    inactive.props.onPress();
    assert.deepEqual(h.navigation, [{ name: name === "cart" ? "orders" : "cart", brandId }]);
    assert.deepEqual(h.actions, [], "Switching views never changes the bag or order data");
  }
});

test("Bag order history starts in the current store and explicitly exposes all retained records", () => {
  const order = (id: string): commerce.DemoOrder => ({
    id: `order-${id}`, brandId: id, brandName: `Store ${id}`, date: "2026-01-20T10:00:00.000Z", status: "Demo order", sample: true,
    lines: [{ ...line(product(id), 2), name: `Recorded ${id}`, image: "", price: 25, currency: "USD", color: "" }],
  });
  const records = [order("a"), order("disabled")];
  const h = harness({ name: "orders", brandId: "a" }, { commerce: { cart: [], orders: records, legacySamples: ["archived"] } });
  assert.equal(compactControl(h, "Store a").props.accessibilityState.checked, true);
  assert.ok(compactControl(h, "Store disabled"));
  assert.equal(h.nodes.filter((n) => n.type === "Button" && n.props.label === "View order").length, 1);
  h.find("Button", "View order").props.onPress();
  assert.deepEqual(h.navigation, [{ name: "order", orderId: "order-a", brandId: "a" }]);
  compactControl(h, "All stores").props.onPress(); h.render();
  const orderButtons = h.nodes.filter((n) => n.type === "Button" && n.props.label === "View order");
  assert.equal(orderButtons.length, 2, "Disabled-store snapshots remain reachable");
  orderButtons[1].props.onPress();
  assert.deepEqual(h.navigation.at(-1), { name: "order", orderId: "order-disabled", brandId: "a" });
  const detail = harness(h.navigation.at(-1)!, { commerce: { cart: [], orders: records, legacySamples: [] } });
  assert.ok(detail.nodes.some((n) => n.type === "Text" && content(n) === "Recorded disabled"));
  detail.find("Button", "View demo orders").props.onPress();
  assert.deepEqual(detail.navigation, [{ name: "orders", brandId: "a" }]);
  assert.deepEqual(h.actions, []);
  assert.deepEqual(h.a.commerce.orders, records);
});

test("an empty scoped order view remains switchable", () => {
  const h = harness({ name: "orders", brandId: "a" });
  assert.equal(h.find("ShoppingEmpty").props.title, "No orders yet");
  h.nodes.find((n) => n.props.testID === "bag-section-cart")!.props.onPress();
  assert.deepEqual(h.navigation, [{ name: "cart", brandId: "a" }]);
});

// ---- home hand-off and catalogue browsing ----------------------------------
test("home currency-only collection retains its currency without inventing a price cap, then returns home", () => {
  const h = harness({ name: "home" }, { products: homeCatalogue() });
  assert.ok(h.find("CommerceHome"));
  assert.equal(h.find("HomeProductCard"), undefined);
  openBrowse(h, { currency: "USD", sort: "price" });
  assert.equal(h.find("CommerceHome"), undefined);
  assert.deepEqual(gridIds(h), ["usd-low:piece", "usd-boundary:piece", "usd-high:piece"]);
  assert.match(catalogueCount(h), /USD/);
  assert.equal(catalogueTitle(h), "Explore all styles");
  press(h, "Back to home");
  assert.ok(h.find("CommerceHome"));
  assert.equal(h.find("HomeProductCard"), undefined);
  openBrowse(h);
  assert.deepEqual(gridIds(h), homeCatalogue().map((p) => p.id));
  assert.deepEqual(h.actions, []);
  assert.deepEqual(h.navigation, []);
});

test("home price cap is inclusive and applies only to available variants in the selected currency", () => {
  const catalogue = homeCatalogue();
  // An inexpensive EUR variant must not admit a USD item over its USD bound.
  catalogue[0].variants.push({ ...catalogue[0].variants[0], key: "eur", id: "eur", currency: "EUR", amount: 1 });
  const h = harness({ name: "home" }, { products: catalogue });
  openBrowse(h, { currency: "USD", maxPrice: 25, sort: "price" });
  assert.deepEqual(gridIds(h), ["usd-low:piece", "usd-boundary:piece"]);
  assert.match(catalogueTitle(h), /Picks up to/);
  press(h, "Clear filters");
  assert.deepEqual(gridIds(h), catalogue.map((p) => p.id));
  assert.equal(h.nodes.some((n) => n.props.accessibilityLabel === "Clear filters"), false);
  assert.deepEqual(h.actions, []);
});

test("home selection applies query, category, store and price sort, and reset removes stale selection", () => {
  const h = harness({ name: "home" }, { products: homeCatalogue() });
  openBrowse(h, { query: "usd", category: "Dress", store: "usd-low", currency: "USD", sort: "price" });
  assert.deepEqual(gridIds(h), ["usd-low:piece"]);
  press(h, "Back to home");
  openBrowse(h, { category: "Dress", sort: "price" });
  assert.deepEqual(gridIds(h), ["eur-low:piece", "usd-low:piece", "usd-boundary:piece", "usd-high:piece", "usd-unavailable:piece"]);
  assert.doesNotMatch(catalogueCount(h), /USD/);
  assert.deepEqual(h.actions, []);
});

test("catalogue shows one count, a category rail and a filter control, and search stays closed until asked", () => {
  for (const width of [320, 390, 720]) {
    const h = harness({ name: "home" }, {}, undefined, { width, height: 844, fontScale: 1 });
    openBrowse(h);
    assert.equal(h.nodes.filter((n) => n.props.testID === "catalogue-count").length, 1);
    assert.equal(catalogueCount(h), "2 pieces · Demo");
    const rail = h.nodes.find((n) => n.props.testID === "catalogue-category-rail")!;
    assert.equal(rail.props.horizontal, true);
    assert.equal(rail.props.contentContainerStyle.flexWrap, undefined);
    assert.equal(rail.props.keyboardShouldPersistTaps, "handled");
    assert.equal(compactControl(h, "Shop all").props.accessibilityState.selected, true);
    assert.equal(h.find("Field", "Search catalogue"), undefined);
    assert.equal(compactControl(h, "Filters & sort").props.accessibilityState.expanded, false);
    assert.equal(h.find("FilterModal").props.visible, false);
    press(h, "Search catalogue");
    const search = h.find("Field", "Search catalogue");
    assert.equal(search.props.compact, true);
    assert.equal(search.props.autoFocus, true);
    assert.deepEqual(h.actions, []);
    assert.deepEqual(h.navigation, []);
  }
});

test("compact catalogue search, category, store and sorting stay functional across repeated use and reset", () => {
  const products = [
    { ...product("a"), name: "Zebra jacket", category: "Outerwear", createdAt: "2026-01-01", variants: [{ ...product("a").variants[0], amount: 30 }] },
    { ...product("b"), name: "Amber dress", category: "Dresses", createdAt: "2026-03-01", variants: [{ ...product("b").variants[0], amount: 10 }] },
    { ...product("c"), name: "Cloud jacket", category: "Outerwear", createdAt: "2026-02-01", variants: [{ ...product("c").variants[0], amount: 20 }] },
  ];
  const h = harness({ name: "home" }, { products, brands: products.map((p) => ({ id: p.brandId, name: p.brandName, products: [p] })) });
  openBrowse(h);
  press(h, "Search catalogue");
  h.find("Field", "Search catalogue").props.onChangeText("jacket"); h.render();
  assert.deepEqual(gridIds(h), ["a:piece", "c:piece"]);
  assert.equal(catalogueTitle(h), "Search results");
  applyFilters(h, { category: "Dresses" });
  assert.deepEqual(gridIds(h), []);
  assert.equal(h.find("ShoppingEmpty").props.title, "No matching pieces");
  press(h, "Clear filters");
  assert.deepEqual(gridIds(h), products.map((p) => p.id));
  applyFilters(h, { category: "Outerwear" });
  assert.deepEqual(gridIds(h), ["a:piece", "c:piece"]);
  applyFilters(h, { category: "Outerwear", store: "c" });
  assert.deepEqual(gridIds(h), ["c:piece"]);
  applyFilters(h, { sort: "name" });
  assert.deepEqual(gridIds(h), ["b:piece", "c:piece", "a:piece"]);
  applyFilters(h, { sort: "newest" });
  assert.deepEqual(gridIds(h), ["b:piece", "c:piece", "a:piece"]);
  applyFilters(h, { sort: "price" });
  assert.deepEqual(gridIds(h), ["b:piece", "c:piece", "a:piece"]);
  applyFilters(h, {});
  assert.deepEqual(gridIds(h), products.map((p) => p.id));
  applyFilters(h, { store: "a", sort: "name" });
  assert.deepEqual(gridIds(h), ["a:piece"]);
  assert.equal(compactControl(h, "Filters & sort").props.accessibilityValue.text, "2 active");
  press(h, "Clear filters");
  assert.deepEqual(gridIds(h), products.map((p) => p.id));
  assert.deepEqual(h.find("FilterModal").props.initial, { category: "All", store: "", sort: "featured", currency: "" });
  assert.equal(h.nodes.some((n) => n.props.accessibilityLabel === "Clear filters"), false);
  h.find("HomeProductCard").props.navigate({ name: "try-on", productId: "a:piece", brandId: "a" });
  assert.deepEqual(h.navigation, [{ name: "try-on", productId: "a:piece", brandId: "a" }]);
  press(h, "Back to home");
  assert.ok(h.find("CommerceHome"));
  assert.deepEqual(h.actions, []);
});

test("the filter sheet opens from its control and stays scoped to the current brand", () => {
  const h = harness({ name: "home", brandId: "a" });
  openBrowse(h);
  assert.equal(h.find("FilterModal").props.brandId, "a");
  assert.equal(h.find("FilterModal").props.visible, false);
  press(h, "Filters & sort");
  assert.equal(h.find("FilterModal").props.visible, true);
  assert.equal(compactControl(h, "Filters & sort").props.accessibilityState.expanded, true);
  h.find("FilterModal").props.onClose(); h.render();
  assert.equal(h.find("FilterModal").props.visible, false);
  applyFilters(h, { sort: "name" });
  assert.deepEqual(gridIds(h), ["a:piece"]);
  assert.deepEqual(h.actions, []);
});

test("a selected category is reflected in the title and the category rail", () => {
  const h = harness({ name: "home" });
  openBrowse(h, { category: "Dress" });
  assert.equal(catalogueTitle(h), "Dress");
  assert.equal(compactControl(h, "Shop all").props.accessibilityState.selected, false);
  assert.deepEqual(gridIds(h), ["a:piece", "b:piece"]);
  assert.deepEqual(h.actions, []);
});

test("catalogue search opens on demand, keeps a hidden query, and clears without changing other filters", () => {
  const h = harness({ name: "home" });
  openBrowse(h);
  assert.equal(h.find("Field"), undefined);
  press(h, "Search catalogue");
  h.find("Field", "Search catalogue").props.onChangeText("Piece a"); h.render();
  applyFilters(h, { category: "Dress" });
  press(h, "Hide catalogue search");
  assert.equal(h.find("Field"), undefined);
  assert.deepEqual(gridIds(h), ["a:piece"]);
  assert.match(content(activeFilters(h)), /Search: “Piece a” · Dress/);
  press(h, "Search catalogue");
  assert.equal(h.find("Field", "Search catalogue").props.value, "Piece a");
  press(h, "Clear catalogue search");
  assert.equal(h.find("Field", "Search catalogue").props.value, "");
  assert.equal(h.find("FilterModal").props.initial.category, "Dress");
  assert.deepEqual(gridIds(h), ["a:piece", "b:piece"]);
  press(h, "Clear filters");
  press(h, "Hide catalogue search");
  assert.equal(activeFilters(h), undefined);
  assert.deepEqual(h.actions, []);
});

test("home filter handoff opens real controls and currency changes reconcile the active price cap", () => {
  const products = homeCatalogue();
  const h = harness({ name: "home" }, { products });
  openBrowse(h, { showFilters: true, query: "low", currency: "USD", maxPrice: 25, sort: "price" });
  assert.equal(compactControl(h, "Filters & sort").props.accessibilityState.expanded, true);
  assert.equal(h.find("FilterModal").props.visible, true);
  assert.equal(h.find("Field", "Search catalogue").props.value, "low");
  assert.deepEqual(gridIds(h), ["usd-low:piece"]);
  assert.match(content(activeFilters(h)), /USD.*Up to/);
  applyFilters(h, { currency: "EUR", sort: "price" });
  assert.deepEqual(gridIds(h), ["eur-low:piece"]);
  assert.doesNotMatch(content(activeFilters(h)), /Up to/, "Changing currency removes an incompatible old limit");
  applyFilters(h, { currency: "" });
  assert.deepEqual(gridIds(h), ["eur-low:piece", "usd-low:piece"]);
  press(h, "Back to home");
  openBrowse(h, { showFilters: true, currency: "USD", maxPrice: 25 });
  applyFilters(h, { currency: "EUR" });
  assert.doesNotMatch(content(activeFilters(h)), /Up to/);
  assert.deepEqual(gridIds(h), ["eur-low:piece"]);
  press(h, "Back to home");
  openBrowse(h);
  assert.equal(compactControl(h, "Filters & sort").props.accessibilityState.expanded, false);
  assert.equal(h.find("Field"), undefined);
  assert.deepEqual(gridIds(h), products.map((p) => p.id));
  assert.deepEqual(h.actions, []);
  assert.deepEqual(h.navigation, []);
});

test("home owns its list without a vertical Screen wrapper and catalogue browsing retains its shell", () => {
  const h = harness({ name: "home" });
  assert.ok(h.find("CommerceHome"));
  assert.equal(h.find("Screen"), undefined);
  h.find("CommerceHome").props.onBrowse({ showFilters: true }); h.render();
  assert.ok(h.find("Screen"));
  assert.equal(h.find("CommerceHome"), undefined);
});