
export const STYLE_PREFERENCES_KEY = "fc.style-preferences.v1";

export const genders = [
  "Female",
  "Male",
  "Other",
  "Prefer not to say",
] as const;

export const ageGroups = [
  "Under 18",
  "18–24",
  "25–34",
  "35–44",
  "45–54",
  "55+",
  "Prefer not to say",
] as const;

export const occasions = [
  "Everyday",
  "Office / Work",
  "College",
  "Casual outings",
  "Parties / Events",
  "Festive occasions",
  "Vacations / Travel",
  "Sports / Activewear",
  "Special occasions",
] as const;

export const styles = [
  "Casual",
  "Minimal / Simple",
  "Elegant / Classy",
  "Formal",
  "Traditional / Ethnic",
  "Streetwear",
  "Trendy / Modern",
  "Sporty",
  "Bohemian",
] as const;

export const colours = [
  "Black",
  "White",
  "Beige / Cream",
  "Brown",
  "Grey",
  "Blue",
  "Green",
  "Pink",
  "Red",
  "Purple",
  "Pastel colours",
  "Bright colours",
  "Neutral colours",
  "No colour preference",
] as const;

export const fitPreferences = [
  "Slim / Fitted",
  "Regular fit",
  "Relaxed fit",
  "Oversized",
  "Loose / Flowy",
  "Depends on the outfit",
] as const;

export const priorities = [
  "Comfort",
  "Fabric quality",
  "Design / Appearance",
  "Price",
  "Brand",
  "Latest trends",
  "Durability",
] as const;

export const budgets = [
  "Budget-friendly",
  "Mid-range",
  "Premium",
  "Luxury",
  "Depends on the product",
] as const;

// Retained temporarily for compatibility with the existing screen.
// These will be removed when the questionnaire UI is updated.
export const buyingStyles = [
  "Full outfits",
  "Single pieces",
  "Basics in bulk",
] as const;

export const salePreferences = [
  "I wait for sales",
  "I buy when I like it",
  "Both",
] as const;

export interface StylePreferences {
  version: 1;
  gender?: (typeof genders)[number] | "";
  ageGroup?: (typeof ageGroups)[number] | "";
  occasions: string[];
  styles: string[];
  categories: string[];
  colours: string[];
  fitPreferences?: string[];
  priorities: string[];
  budget?: (typeof budgets)[number] | "";

  // Legacy fields retained until the screen is updated.
  buyingStyle: (typeof buyingStyles)[number] | "";
  comfortVsLooks: number;
  salePreference: (typeof salePreferences)[number] | "";
}

export function emptyStylePreferences(): StylePreferences {
  return {
    version: 1,
    gender: "",
    ageGroup: "",
    occasions: [],
    styles: [],
    categories: [],
    colours: [],
    fitPreferences: [],
    priorities: [],
    budget: "",
    buyingStyle: "",
    comfortVsLooks: 3,
    salePreference: "",
  };
}

function isStringArray(
  value: unknown,
  maxItems: number,
  maxLength = 80,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every(
      (item) =>
        typeof item === "string" &&
        item.trim().length > 0 &&
        item.length <= maxLength,
    ) &&
    new Set(value).size === value.length
  );
}

function isOneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function isOptionalChoice<T extends string>(
  value: unknown,
  choices: readonly T[],
): boolean {
  return value === undefined || value === "" || isOneOf(value, choices);
}


export function validateStylePreferences(
  value: unknown,
): value is StylePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const p = value as Record<string, unknown>;

  return (
    p.version === 1 &&
    isOptionalChoice(p.gender, genders) &&
    isOptionalChoice(p.ageGroup, ageGroups) &&
    isStringArray(p.occasions, occasions.length) &&
    p.occasions.every((v) => isOneOf(v, occasions)) &&
    isStringArray(p.styles, styles.length) &&
    p.styles.every((v) => isOneOf(v, styles)) &&
    isStringArray(p.categories, 10) &&
    isStringArray(p.colours, colours.length) &&
    p.colours.every((v) => isOneOf(v, colours)) &&
    (p.fitPreferences === undefined ||
      (isStringArray(p.fitPreferences, fitPreferences.length) &&
        p.fitPreferences.every((v) => isOneOf(v, fitPreferences)))) &&
    isStringArray(p.priorities, 3) &&
    p.priorities.every((v) => isOneOf(v, priorities)) &&
    isOptionalChoice(p.budget, budgets) &&
    (p.buyingStyle === "" || isOneOf(p.buyingStyle, buyingStyles)) &&
    typeof p.comfortVsLooks === "number" &&
    Number.isInteger(p.comfortVsLooks) &&
    p.comfortVsLooks >= 1 &&
    p.comfortVsLooks <= 5 &&
    (p.salePreference === "" ||
      isOneOf(p.salePreference, salePreferences))
  );
}

export function parseStylePreferences(
  raw: string | null,
): StylePreferences | null {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);

    if (!validateStylePreferences(parsed)) return null;

    return {
      ...emptyStylePreferences(),
      ...parsed,
      gender: parsed.gender ?? "",
      ageGroup: parsed.ageGroup ?? "",
      fitPreferences: parsed.fitPreferences ?? [],
      budget: parsed.budget ?? "",
    };
  } catch {
    return null;
  }
}

export function hasCompleteStylePreferences(p: StylePreferences): boolean {
  return (
    !!p.gender ||
    !!p.ageGroup ||
    p.occasions.length > 0 ||
    p.styles.length > 0 ||
    p.categories.length > 0 ||
    p.colours.length > 0 ||
    (p.fitPreferences?.length ?? 0) > 0 ||
    p.priorities.length > 0 ||
    !!p.budget
  );
}

// Remembers "Skip for now" until the app restarts.
export const quizSession = { dismissed: false };
