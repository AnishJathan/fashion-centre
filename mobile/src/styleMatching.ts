
import type { Product } from "./core/domain.ts";
import type { StylePreferences } from "./styleAnalysis.ts";

export interface ProductMatch {
  product: Product;
  score: number;
  reasons: string[];
}

const styleKeywords: Record<string, string[]> = {
  Casual: ["casual", "relaxed", "everyday", "basic"],
  Minimal: ["minimal", "simple", "clean", "classic"],
  Formal: ["formal", "office", "business", "tailored"],
  "Traditional / Ethnic": ["traditional", "ethnic", "kurta", "saree"],
  Streetwear: ["streetwear", "oversized", "urban", "graphic"],
  Trendy: ["trendy", "fashion", "statement", "modern"],
  Elegant: ["elegant", "sophisticated", "refined", "dress"],
};

const occasionKeywords: Record<string, string[]> = {
  Everyday: ["everyday", "daily", "casual", "basic"],
  Work: ["work", "office", "formal", "business"],
  Party: ["party", "evening", "occasion", "dress"],
  Festive: ["festive", "traditional", "ethnic", "celebration"],
  "Casual outing": ["casual", "outing", "relaxed"],
  Vacation: ["vacation", "holiday", "resort", "travel"],
  Activewear: ["activewear", "sports", "workout", "athletic"],
  Other: [],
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
        (colour) => colour.toLowerCase() === value.toLowerCase(),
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

    // Exact catalogue category match.
    if (
      preferences.categories.includes(product.category)
    ) {
      score += 30;
      reasons.push("Matches your selected category");
    }

    // Preferred style signals.
    for (const style of preferences.styles) {
      const keywords = styleKeywords[style] ?? [];

      if (hasKeyword(text, keywords)) {
        score += 10;
        reasons.push(`Matches your ${style} style`);
      }
    }

    // Shopping occasion signals.
    for (const occasion of preferences.occasions) {
      const keywords = occasionKeywords[occasion] ?? [];

      if (keywords.length > 0 && hasKeyword(text, keywords)) {
        score += 5;
        reasons.push(`Relevant to ${occasion}`);
      }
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
