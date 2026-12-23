
import assert from "node:assert/strict";
import test from "node:test";
import type { Product } from "../src/core/domain.ts";
import { matchProducts } from "../src/styleMatching.ts";
import { emptyStylePreferences } from "../src/styleAnalysis.ts";

function createProduct(
  overrides: Partial<Product> = {},
): Product {
  return {
    id: "product-1",
    brandId: "brand-1",
    brandName: "Demo Brand",
    name: "Everyday Casual Shirt",
    category: "Shirts",
    image: "",
    variants: [
      {
        key: "variant-1",
        id: "variant-1",
        title: "Beige",
        available: true,
        amount: 25,
        currency: "USD",
        options: {
          Color: "Beige",
          Size: "M",
        },
      },
    ],
    moreVariants: false,
    ...overrides,
  };
}

test("ranks products in selected categories higher", () => {
  const preferences = emptyStylePreferences();
  preferences.categories = ["Shirts"];

  const products = [
    createProduct(),
    createProduct({
      id: "product-2",
      category: "Shoes",
      name: "Running Shoes",
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results.length, 2);
  assert.equal(results[0].product.category, "Shirts");
  assert.ok(results[0].score > results[1].score);
});

test("matches preferred styles using product text", () => {
  const preferences = emptyStylePreferences();
  preferences.styles = ["Casual"];

  const products = [
    createProduct(),
    createProduct({
      id: "product-2",
      name: "Formal Business Jacket",
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.ok(results[0].score > results[1].score);
});

test("matches occasions using product text", () => {
  const preferences = emptyStylePreferences();
  preferences.occasions = ["Work"];

  const products = [
    createProduct({
      id: "product-1",
      name: "Office Formal Shirt",
    }),
    createProduct({
      id: "product-2",
      name: "Beach Holiday Top",
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.ok(results[0].score > results[1].score);
});

test("matches colours using actual variant options", () => {
  const preferences = emptyStylePreferences();
  preferences.colours = ["Beige"];

  const products = [
    createProduct(),
    createProduct({
      id: "product-2",
      variants: [
        {
          key: "variant-2",
          id: "variant-2",
          title: "Black",
          available: true,
          amount: 25,
          currency: "USD",
          options: {
            Color: "Black",
          },
        },
      ],
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.ok(results[0].score > results[1].score);
  assert.ok(
    results[0].reasons.some((reason) =>
      reason.includes("preferred colours"),
    ),
  );
});

test("does not treat unavailable variants as available", () => {
  const preferences = emptyStylePreferences();

  const products = [
    createProduct({
      variants: [
        {
          key: "variant-1",
          id: "variant-1",
          title: "Beige",
          available: false,
          amount: 25,
          currency: "USD",
          options: { Color: "Beige" },
        },
      ],
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results[0].score, 0);
  assert.equal(results[0].reasons.length, 0);
});

test("keeps products with no matching preferences", () => {
  const preferences = emptyStylePreferences();

  const products = [
    createProduct(),
    createProduct({
      id: "product-2",
      name: "Running Shoes",
      category: "Shoes",
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results.length, 2);
  assert.ok(results.every((result) => result.score === 5));
});

test("does not compare prices across different currencies", () => {
  const preferences = emptyStylePreferences();
  preferences.priorities = ["Price"];

  const products = [
    createProduct({
      variants: [
        {
          key: "variant-1",
          id: "variant-1",
          title: "USD",
          available: true,
          amount: 10,
          currency: "USD",
          options: {},
        },
      ],
    }),
    createProduct({
      id: "product-2",
      variants: [
        {
          key: "variant-2",
          id: "variant-2",
          title: "INR",
          available: true,
          amount: 100,
          currency: "INR",
          options: {},
        },
      ],
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results[0].score, results[1].score);
});

test("does not match a preferred colour from unavailable variants", () => {
  const preferences = emptyStylePreferences();
  preferences.colours = ["Beige"];

  const products = [
    createProduct({
      variants: [
        {
          key: "variant-1",
          id: "variant-1",
          title: "Beige",
          available: false,
          amount: 25,
          currency: "USD",
          options: { Color: "Beige" },
        },
      ],
    }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results[0].score, 0);
  assert.equal(results[0].reasons.length, 0);
});

test("handles products without variants", () => {
  const preferences = emptyStylePreferences();

  const products = [
    createProduct({ variants: [] }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results.length, 1);
  assert.equal(results[0].score, 0);
});

test("preserves original order when products have equal scores", () => {
  const preferences = emptyStylePreferences();

  const products = [
    createProduct({ id: "first" }),
    createProduct({ id: "second" }),
  ];

  const results = matchProducts(products, preferences);

  assert.equal(results[0].product.id, "first");
  assert.equal(results[1].product.id, "second");
});

test("quiz choices rank items from Shopify collections without matching styling suggestions", () => {
  const products = [
    createProduct({name: "High Top Sneakers", category: "Other"}),
    createProduct({name: "Linen Shirt", category: "Quiet Afternoon Silhouettes", description: "Pair with sneakers"}),
    createProduct({name: "Classic Office Blazer", category: "The Executive Foundation"}),
  ];
  const preferences = emptyStylePreferences();
  preferences.categories = ["Shoes"];
  assert.equal(matchProducts(products, preferences)[0].product.name, "High Top Sneakers");
  preferences.categories = ["Tops / Shirts"];
  assert.equal(matchProducts(products, preferences)[0].product.name, "Linen Shirt");
  preferences.categories = [];
  preferences.occasions = ["Office / Work"];
  preferences.styles = ["Minimal / Simple"];
  assert.equal(matchProducts(products, preferences)[0].score, 20);
  assert.equal(matchProducts(products, preferences)[0].product.name, "Classic Office Blazer");
});
