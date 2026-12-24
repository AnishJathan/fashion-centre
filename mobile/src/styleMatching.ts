
import type { Product } from "./core/domain.ts";
import type { StylePreferences } from "./styleAnalysis.ts";

export interface ProductMatch {
  product: Product;
  score: number;
  reasons: string[];
}

const styleKeywords: Record<string, string[]> = {
  Casual: ["casual", "relaxed", "everyday", "basic"],
  "Minimal / Simple": ["minimal", "simple", "clean", "classic"],
  Formal: ["formal", "office", "business", "tailored"],
  "Traditional / Ethnic": ["traditional", "ethnic", "kurta", "saree"],
  Streetwear: ["streetwear", "oversized", "urban", "graphic"],
  "Trendy / Modern": ["trendy", "fashion", "statement", "modern"],
  Sporty: ["sport", "athletic", "activewear", "running"],
  Bohemian: ["bohemian", "boho", "crochet"],
  "Elegant / Classy": ["elegant", "sophisticated", "refined", "dress"],
};

const occasionKeywords: Record<string, string[]> = {
  Everyday: ["everyday", "daily", "casual", "basic"],
  "Office / Work": ["work", "office", "formal", "business"],
  "Parties / Events": ["party", "evening", "occasion", "dress"],
  "Festive occasions": ["festive", "traditional", "ethnic", "celebration"],
  "Casual outings": ["casual", "outing", "relaxed"],
  "Vacations / Travel": ["vacation", "holiday", "resort", "travel"],
  "Sports / Activewear": ["activewear", "sports", "workout", "athletic"],
  College: ["campus", "college", "casual", "sneaker", "backpack"],
  "Special occasions": ["occasion", "formal", "evening", "wedding", "gown"],
};

// Shopify product types often contain a collection name or "Other".
// Use titles for garment classification so styling suggestions in descriptions
// (e.g. "pair this shirt with jeans") cannot classify the item as jeans.
const categoryPatterns: Record<string, RegExp> = {
  "Tops / Shirts": /\b(tops?(?! (sneakers?|shoes?))|shirts?|blouses?|sweaters?|crewnecks?|hoodies?|half zip|tank|knitwear)\b/i,
  "T-shirts": /\b(t[ -]?shirts?|tees?)\b/i,
  Dresses: /\b(dresses|dress|gowns?|sundresses?)\b(?! (shirts?|pants?|shoes?))/i,
  "Trousers / Jeans": /\b(trousers?|jeans|pants|sweatpants|leggings|joggers|shorts)\b/i,
  Skirts: /\b(skirts?|skorts?)\b/i,
  "Co-ord sets": /\b(co[ -]?ords?|sets?|two[ -]piece)\b/i,
  "Jackets / Blazers": /\b(jackets?|blazers?|coats?|puffers?|outerwear)\b/i,
  Shoes: /\b(shoes?|footwear|sneakers?|trainers?|boots?|sandals?|slides|heels|loafers?|flats)\b/i,
  "Bags / Accessories": /\b(bags?|handbags?|backpacks?|frontpacks?|totes?|accessories|belts?|scarves|hats?|caps?|jewellery|jewelry)\b/i,
};

function matchesCategory(product: Product, selected: string) {
  const pattern = Object.hasOwn(categoryPatterns, selected) && categoryPatterns[selected];
  if (pattern) return pattern.test(product.name) || pattern.test(product.category);
  if (selected === "Other") {
    return !Object.values(categoryPatterns).some(rule => rule.test(product.name) || rule.test(product.category));
  }
  return selected.toLowerCase() === product.category.toLowerCase();
}

const fitKeywords: Record<string, string[]> = {
  "Slim / Fitted": ["slim", "fitted", "bodycon"],
  "Regular fit": ["regular fit", "classic fit", "standard fit"],
  "Relaxed fit": ["relaxed", "easy fit"],
  Oversized: ["oversized", "oversize"],
  "Loose / Flowy": ["loose", "flowy", "wide-leg", "wide leg"],
};

// Earlier clients saved the shorter labels.
const legacyLabels: Record<string, string> = {
  Work: "Office / Work", Party: "Parties / Events", Festive: "Festive occasions",
  "Casual outing": "Casual outings", Vacation: "Vacations / Travel",
  Activewear: "Sports / Activewear", Minimal: "Minimal / Simple",
  Trendy: "Trendy / Modern", Elegant: "Elegant / Classy",
};

function searchableText(product: Product): string {
  return [
    product.name,
    product.description ?? "",
    product.category,
  ]
    .join(" ")
    .toLowerCase();
}

function hasKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((keyword) =>
    text.includes(keyword.toLowerCase()),
  );
}

function availableVariants(product: Product) {
  return product.variants.filter((variant) => variant.available);
}

function matchesColour(
  product: Product,
  preferredColours: string[],
): boolean {
  return availableVariants(product).some((variant) =>
    Object.entries(variant.options).some(([key, value]) => {
      const optionName = key.toLowerCase();

      if (
        optionName !== "color" &&
        optionName !== "colour"
      ) {
        return false;
      }

      return preferredColours.some(
        (colour) => colour.split(" / ").some(name => name.toLowerCase() === value.toLowerCase()),
      );
    }),
  );
}

function minimumAvailablePrice(product: Product) {
  const variants = availableVariants(product);

  if (variants.length === 0) return null;

  return variants.reduce((minimum, variant) => {
    if (
      minimum === null ||
      variant.amount < minimum.amount
    ) {
      return {
        amount: variant.amount,
        currency: variant.currency,
      };
    }

    return minimum;
  }, null as { amount: number; currency: string } | null);
}

/**
 * Returns every supplied product, ranked by how well it matches
 * the customer's saved preferences.
 *
 * This is a ranking function, not a catalogue filter.
 * Products with no matching signals remain in the results.
 */
export function matchProducts(
  products: Product[],
  preferences: StylePreferences,
): ProductMatch[] {
  const priceByProduct = products.map(minimumAvailablePrice);

  const ranked = products.map((product, index) => {
    let score = 0;
    const reasons: string[] = [];
    const text = searchableText(product);

    if (preferences.categories.some(category => matchesCategory(product, category))) {
      score += 30;
      reasons.push("Matches your selected category");
    }

    // Preferred style signals.
    for (const style of preferences.styles) {
      const keywords = styleKeywords[legacyLabels[style] ?? style] ?? [];

      if (hasKeyword(text, keywords)) {
        score += 10;
        reasons.push(`Matches your ${style} style`);
      }
    }

    // Shopping occasion signals.
    for (const occasion of preferences.occasions) {
      const keywords = occasionKeywords[legacyLabels[occasion] ?? occasion] ?? [];

      if (keywords.length > 0 && hasKeyword(text, keywords)) {
        score += 5;
        reasons.push(`Relevant to ${occasion}`);
      }
    }

    if (preferences.fitPreferences?.some(fit => hasKeyword(text, fitKeywords[fit] ?? []))) {
      score += 10;
      reasons.push("Matches your preferred fit");
    }

    // Verified colour option match only.
    if (
      preferences.colours.length > 0 &&
      matchesColour(product, preferences.colours)
    ) {
      score += 15;
      reasons.push("Available in one of your preferred colours");
    }

    // Prefer products with available variants.
    if (availableVariants(product).length > 0) {
      score += 5;
      reasons.push("Currently has an available variant");
    }

    // Lower-price ranking only within the same currency.
    if (preferences.priorities.includes("Price")) {
      const price = priceByProduct[index];

      if (price) {
        const comparable = priceByProduct.filter(
          (other) =>
            other !== null &&
            other.currency === price.currency,
        );

        const cheaperOrEqual = comparable.filter(
          (other) =>
            other !== null &&
            other.amount <= price.amount,
        ).length;

        if (comparable.length > 0) {
          const priceScore =
            10 * (1 - (cheaperOrEqual - 1) / comparable.length);

          score += Math.max(0, priceScore);
          reasons.push("Ranked by price within its currency");
        }
      }
    }

    return {
      product,
      score,
      reasons,
      originalIndex: index,
    };
  });

  return ranked
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.originalIndex - b.originalIndex,
    )
    .map(({ product, score, reasons }) => ({
      product,
      score,
      reasons,
    }));
}
