import { z } from "zod";
import { stripIngredient } from "./parsers";
import {
  INGREDIENT_DENSITIES,
  REFERENCE_VOLUME_ML,
} from "./measurementConversion/ingredientDensities";

export const PRODUCT_TITLE_LENGTH_LIMIT = 255;
export const PRODUCT_ALIASES_LENGTH_LIMIT = 1000;
export const PRODUCT_QUANTITY_LENGTH_LIMIT = 100;
export const PRODUCT_UNIT_LENGTH_LIMIT = 100;
export const PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT = 64;
export const PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT = 64;
export const PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT = 255;
export const PRODUCT_STORE_LENGTH_LIMIT = 255;
export const PRODUCT_PRICE_LENGTH_LIMIT = 64;
export const PRODUCT_URL_LENGTH_LIMIT = 2000;
export const PRODUCT_NOTES_LENGTH_LIMIT = 2000;

export const DEFAULT_STORAGE_LOCATIONS = [
  "Pantry",
  "Fridge",
  "Freezer",
  "Spice Rack",
  "Counter",
] as const;

export const normalizeProductKey = (title: string): string =>
  title.trim().toLowerCase().replace(/\s+/g, " ");

export const cleanRestockProductTitle = (rawTitle: string): string => {
  const trimmed = rawTitle.trim();
  if (!trimmed) return "";

  const stripped = stripIngredient(trimmed)
    .replace(/^[\s,.;:()\-–—]+|[\s,.;:()\-–—]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const candidate = stripped.length >= 2 ? stripped : trimmed;
  return candidate.charAt(0).toUpperCase() + candidate.slice(1);
};

export const formatProductStockSummary = (product: {
  quantity: string;
  unit: string;
}): string => {
  const quantity = product.quantity.trim();
  const unit = product.unit.trim();
  if (quantity && unit) return `${quantity} ${unit}`;
  if (quantity) return quantity;
  return "";
};

export const isNumericProductQuantity = (quantity: string): boolean => {
  const trimmed = quantity.trim();
  if (!trimmed) return true;
  return /^\d+(\.\d+)?$/.test(trimmed);
};

export const adjustProductQuantity = (
  quantity: string,
  delta: number,
): { quantity: string; inStock: boolean } | null => {
  const trimmed = quantity.trim();
  if (!trimmed) {
    if (delta > 0) {
      return { quantity: String(delta), inStock: true };
    }
    return { quantity: "", inStock: false };
  }

  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;

  const next = Math.max(0, Math.round((parsed + delta) * 100) / 100);
  if (next <= 0) {
    return { quantity: "", inStock: false };
  }
  return { quantity: String(next), inStock: true };
};

const singularizeToken = (token: string): string => {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) {
    return token.slice(0, -3) + "y";
  }
  if (
    (token.endsWith("oes") ||
      token.endsWith("ches") ||
      token.endsWith("shes") ||
      token.endsWith("xes")) &&
    token.length > 4
  ) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
};

const tokenizeForMatching = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .map(singularizeToken);

export interface PantryMatchCandidate {
  id: string;
  title: string;
  normalizedKey: string;
  aliases?: string;
  categoryTitle?: string | null;
  inStock: boolean;
  lowStock: boolean;
  isStaple?: boolean;
  frequentlyUsed?: boolean;
  buyOnline?: boolean;
  store?: string;
  price?: string;
  productUrl?: string;
  quantity: string;
  unit: string;
  packageSize?: string;
  packageUnit?: string;
  storageLocation: string;
}

export const parseProductAliases = (aliases?: string | null): string[] => {
  if (!aliases) return [];
  return aliases
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
};

const scorePhraseAgainstIngredient = (
  phrase: string,
  normalizedStripped: string,
  ingredientTokenSet: Set<string>,
  ingredientTokenJoined: string,
): number => {
  const normalizedPhrase = normalizeProductKey(phrase);
  if (!normalizedPhrase) return -1;

  // 1. Exact normalized match
  if (normalizedPhrase === normalizedStripped) {
    return 100_000 + normalizedPhrase.length;
  }

  const phraseTokens = tokenizeForMatching(phrase);
  if (phraseTokens.length === 0) return -1;

  // 2. Exact singularized token sequence match
  if (phraseTokens.join(" ") === ingredientTokenJoined) {
    return 50_000 + phraseTokens.length * 1000 + phrase.length;
  }

  // 3. Phrase tokens are a whole-word subset of the ingredient tokens
  if (phraseTokens.length === 1 && phraseTokens[0].length < 2) return -1;
  const allTokensMatch = phraseTokens.every((token) =>
    ingredientTokenSet.has(token),
  );
  if (!allTokensMatch) return -1;

  return phraseTokens.length * 1000 + phrase.length;
};

export const matchIngredientToCatalog = <T extends PantryMatchCandidate>(
  ingredientText: string,
  products: T[],
): T | undefined => {
  if (products.length === 0) return undefined;

  const stripped = stripIngredient(ingredientText).trim();
  const normalizedStripped = normalizeProductKey(stripped || ingredientText);
  if (!normalizedStripped) return undefined;

  const ingredientTokens = tokenizeForMatching(stripped || ingredientText);
  if (ingredientTokens.length === 0) return undefined;
  const ingredientTokenSet = new Set(ingredientTokens);
  const ingredientTokenJoined = ingredientTokens.join(" ");

  let bestMatch: T | undefined;
  let bestScore = -1;

  for (const product of products) {
    const phrases = [product.title, ...parseProductAliases(product.aliases)];
    let productBest = -1;
    for (const phrase of phrases) {
      const score = scorePhraseAgainstIngredient(
        phrase,
        normalizedStripped,
        ingredientTokenSet,
        ingredientTokenJoined,
      );
      if (score > productBest) productBest = score;
    }

    if (productBest < 0) continue;

    // Slight tie-breaker preferring in-stock products over out-of-stock on equal match specificity
    const adjustedScore = productBest + (product.inStock ? 0.5 : 0);
    if (adjustedScore > bestScore) {
      bestScore = adjustedScore;
      bestMatch = product;
    }
  }

  return bestMatch;
};

export const matchIngredientToPantry = <T extends PantryMatchCandidate>(
  ingredientText: string,
  products: T[],
): T | undefined =>
  matchIngredientToCatalog(
    ingredientText,
    products.filter((product) => product.inStock),
  );

type MeasurementDimension = "volume" | "weight" | "count";

interface CanonicalMeasurement {
  dimension: MeasurementDimension;
  /** ml for volume, g for weight, scalar count for count */
  value: number;
}

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  millilitre: 1,
  millilitres: 1,
  l: 1000,
  liter: 1000,
  liters: 1000,
  litre: 1000,
  litres: 1000,
  dl: 100,
  tsp: 4.92892,
  teaspoon: 4.92892,
  teaspoons: 4.92892,
  tbsp: 14.7868,
  tbs: 14.7868,
  tablespoon: 14.7868,
  tablespoons: 14.7868,
  "fl oz": 29.5735,
  floz: 29.5735,
  "fluid ounce": 29.5735,
  "fluid ounces": 29.5735,
  cup: 236.588,
  cups: 236.588,
  c: 236.588,
  pint: 473.176,
  pints: 473.176,
  pt: 473.176,
  quart: 946.353,
  quarts: 946.353,
  qt: 946.353,
  gallon: 3785.41,
  gallons: 3785.41,
  gal: 3785.41,
};

const WEIGHT_TO_G: Record<string, number> = {
  mg: 0.001,
  milligram: 0.001,
  milligrams: 0.001,
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.3495,
  ounce: 28.3495,
  ounces: 28.3495,
  lb: 453.592,
  lbs: 453.592,
  pound: 453.592,
  pounds: 453.592,
};

const COUNT_UNIT_WORDS = new Set([
  "",
  "each",
  "ea",
  "whole",
  "piece",
  "pieces",
  "pc",
  "pcs",
  "large",
  "medium",
  "small",
  "extra-large",
  "clove",
  "cloves",
  "slice",
  "slices",
  "head",
  "heads",
  "bunch",
  "bunches",
  "stalk",
  "stalks",
  "sprig",
  "sprigs",
]);

const UNICODE_FRACTIONS: Record<string, string> = {
  "½": " 1/2",
  "⅓": " 1/3",
  "⅔": " 2/3",
  "¼": " 1/4",
  "¾": " 3/4",
  "⅕": " 1/5",
  "⅖": " 2/5",
  "⅗": " 3/5",
  "⅘": " 4/5",
  "⅙": " 1/6",
  "⅚": " 5/6",
  "⅛": " 1/8",
  "⅜": " 3/8",
  "⅝": " 5/8",
  "⅞": " 7/8",
};

const parseNumericAmount = (raw: string): number | null => {
  let cleaned = raw.trim();
  for (const [glyph, rep] of Object.entries(UNICODE_FRACTIONS)) {
    cleaned = cleaned.replaceAll(glyph, rep);
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  // Handle range like "2-3" or "2 to 3" -> take upper bound so we don't underestimate need
  const rangeMatch = /^([\d./\s]+)\s*(?:-|–|—|to)\s*([\d./\s]+)$/i.exec(
    cleaned,
  );
  if (rangeMatch) {
    const hi = parseNumericAmount(rangeMatch[2]);
    if (hi !== null) return hi;
  }

  // Mixed number: "1 1/2"
  const mixedMatch = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(cleaned);
  if (mixedMatch) {
    const denom = Number(mixedMatch[3]);
    if (denom > 0) return Number(mixedMatch[1]) + Number(mixedMatch[2]) / denom;
  }

  // Simple fraction: "1/2"
  const fracMatch = /^(\d+)\s*\/\s*(\d+)$/.exec(cleaned);
  if (fracMatch) {
    const denom = Number(fracMatch[2]);
    if (denom > 0) return Number(fracMatch[1]) / denom;
  }

  // Decimal/integer
  const num = Number(cleaned);
  if (Number.isFinite(num) && num > 0) return num;
  return null;
};

const toCanonicalMeasurement = (
  amount: number,
  rawUnit: string,
  ingredientContext: string,
): CanonicalMeasurement | null => {
  const unitKey = rawUnit.trim().toLowerCase().replace(/\.$/, "");
  if (unitKey === "stick" || unitKey === "sticks") {
    if (ingredientContext.toLowerCase().includes("butter")) {
      return { dimension: "weight", value: amount * 113.398 };
    }
  }
  if (VOLUME_TO_ML[unitKey] !== undefined) {
    return { dimension: "volume", value: amount * VOLUME_TO_ML[unitKey] };
  }
  if (WEIGHT_TO_G[unitKey] !== undefined) {
    return { dimension: "weight", value: amount * WEIGHT_TO_G[unitKey] };
  }
  if (COUNT_UNIT_WORDS.has(unitKey)) {
    return { dimension: "count", value: amount };
  }
  return null;
};

export const extractLeadingIngredientAmount = (
  ingredientText: string,
): {
  amountText: string;
  measurement: CanonicalMeasurement | null;
} => {
  let normalized = ingredientText.trim();
  for (const [glyph, rep] of Object.entries(UNICODE_FRACTIONS)) {
    normalized = normalized.replaceAll(glyph, rep);
  }
  normalized = normalized.replace(/\s+/g, " ").trim();

  const amountPattern =
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?(?:\s*(?:-|–|—|to)\s*\d+(?:\.\d+)?)?)\s*(?:(fl\.?\s*oz\.?|fluid\s+ounces?|milliliters?|millilitres?|ml|liters?|litres?|l|teaspoons?|tsp\.?|tablespoons?|tbsp\.?|tbs\.?|cups?|c\.?|pints?|pt\.?|quarts?|qt\.?|gallons?|gal\.?|milligrams?|mg|grams?|g|kilograms?|kg|ounces?|oz\.?|pounds?|lbs?\.?|lb\.?|sticks?|cans?|bottles?|jars?|bags?|boxes?|packages?|pkgs?|cloves?|slices?|bunches?|heads?|stalks?|sprigs?|pieces?|each)\b)?/i;

  const match = amountPattern.exec(normalized);
  if (!match) {
    return { amountText: "", measurement: null };
  }

  const rawNum = match[1].trim();
  const rawUnit = (match[2] ?? "").trim();
  const parsed = parseNumericAmount(rawNum);
  const amountText = [rawNum, rawUnit].filter(Boolean).join(" ").trim();

  if (parsed === null) {
    return { amountText, measurement: null };
  }

  const measurement = toCanonicalMeasurement(
    parsed,
    rawUnit,
    ingredientText,
  );
  return { amountText, measurement };
};

const camelKeyToWords = (key: string): string =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();

const lookupGramsPerMl = (text: string): number | null => {
  const normalizedTokens = new Set(tokenizeForMatching(text));
  if (normalizedTokens.size === 0) return null;

  let bestDensity: number | null = null;
  let bestScore = 0;

  for (const entry of INGREDIENT_DENSITIES) {
    const refMl = REFERENCE_VOLUME_ML[entry.reference];
    if (!refMl || refMl <= 0) continue;

    const words = camelKeyToWords(entry.key);
    const keyTokens = tokenizeForMatching(words);
    if (keyTokens.length === 0) continue;

    if (keyTokens.every((t) => normalizedTokens.has(t))) {
      const score = keyTokens.length * 100 + words.length;
      if (score > bestScore) {
        bestScore = score;
        bestDensity = entry.grams / refMl;
      }
    }
  }
  return bestDensity;
};

const getProductOnHandMeasurement = (
  product: PantryMatchCandidate,
): CanonicalMeasurement | null => {
  const qty = parseNumericAmount(product.quantity);
  const pkgSize = parseNumericAmount(product.packageSize ?? "");
  const pkgUnit = (product.packageUnit ?? "").trim();

  if (pkgSize !== null && pkgUnit) {
    const multiplier = qty !== null ? qty : 1;
    const perPkg = toCanonicalMeasurement(
      pkgSize * multiplier,
      pkgUnit,
      product.title,
    );
    if (perPkg) return perPkg;
  }

  if (qty === null) return null;
  return toCanonicalMeasurement(qty, product.unit, product.title);
};

export type IngredientCatalogStatus =
  | "pantry_enough"
  | "pantry_check"
  | "pantry_short"
  | "buy_online"
  | "in_inventory"
  | "unmatched";

export interface IngredientCatalogEvaluation<
  T extends PantryMatchCandidate = PantryMatchCandidate,
> {
  status: IngredientCatalogStatus;
  product?: T;
  /** Whether the checkbox should be checked by default when adding to a Shopping List */
  recommendedChecked: boolean;
  /** Whether we should default to adding the catalog Product title instead of the raw recipe line */
  preferProductTitle: boolean;
  /** Extracted recipe amount, e.g. "2 tsp" or "1 1/2 cups" */
  neededAmountText: string;
  /** Formatted on-hand summary, e.g. "5 lb" or "1 bottle (750 ml)" */
  haveSummary: string;
}

export const formatProductPackageSummary = (product: {
  quantity: string;
  unit: string;
  packageSize?: string;
  packageUnit?: string;
}): string => {
  const base = formatProductStockSummary(product);
  const pkg = [product.packageSize?.trim(), product.packageUnit?.trim()]
    .filter(Boolean)
    .join(" ");
  if (base && pkg) return `${base} (${pkg})`;
  return base || pkg;
};

export const evaluateIngredientAgainstCatalog = <
  T extends PantryMatchCandidate,
>(
  ingredientText: string,
  products: T[],
): IngredientCatalogEvaluation<T> => {
  const { amountText: neededAmountText, measurement: neededMeasurement } =
    extractLeadingIngredientAmount(ingredientText);

  const product = matchIngredientToCatalog(ingredientText, products);
  if (!product) {
    return {
      status: "unmatched",
      recommendedChecked: true,
      preferProductTitle: false,
      neededAmountText,
      haveSummary: "",
    };
  }

  const haveSummary = formatProductPackageSummary(product);

  if (!product.inStock) {
    return {
      status: product.buyOnline ? "buy_online" : "in_inventory",
      product,
      recommendedChecked: true,
      preferProductTitle: true,
      neededAmountText,
      haveSummary,
    };
  }

  // Product IS in stock in Pantry
  if (product.lowStock) {
    return {
      status: "pantry_short",
      product,
      recommendedChecked: true,
      preferProductTitle: true,
      neededAmountText,
      haveSummary,
    };
  }

  // Compare needed vs on-hand if both are measurable
  const haveMeasurement = getProductOnHandMeasurement(product);
  let comparison: "enough" | "short" | "unknown" = "unknown";

  if (neededMeasurement && haveMeasurement) {
    if (neededMeasurement.dimension === haveMeasurement.dimension) {
      comparison =
        haveMeasurement.value >= neededMeasurement.value * 0.99
          ? "enough"
          : "short";
    } else if (
      (neededMeasurement.dimension === "volume" &&
        haveMeasurement.dimension === "weight") ||
      (neededMeasurement.dimension === "weight" &&
        haveMeasurement.dimension === "volume")
    ) {
      const density = lookupGramsPerMl(`${ingredientText} ${product.title}`);
      if (density !== null) {
        const neededGrams =
          neededMeasurement.dimension === "weight"
            ? neededMeasurement.value
            : neededMeasurement.value * density;
        const haveGrams =
          haveMeasurement.dimension === "weight"
            ? haveMeasurement.value
            : haveMeasurement.value * density;
        comparison = haveGrams >= neededGrams * 0.95 ? "enough" : "short";
      }
    }
  }

  if (comparison === "short") {
    return {
      status: "pantry_short",
      product,
      recommendedChecked: true,
      preferProductTitle: true,
      neededAmountText,
      haveSummary,
    };
  }

  // Frequently used household items ALWAYS prompt to check stock
  if (product.frequentlyUsed) {
    return {
      status: "pantry_check",
      product,
      recommendedChecked: false,
      preferProductTitle: true,
      neededAmountText,
      haveSummary,
    };
  }

  // Fallback: non-online common items with unverified quantities prompt to check;
  // specialty Buy Online items (or mathematically confirmed quantities) say "In Pantry"
  if (comparison === "unknown" && !product.buyOnline) {
    return {
      status: "pantry_check",
      product,
      recommendedChecked: false,
      preferProductTitle: true,
      neededAmountText,
      haveSummary,
    };
  }

  return {
    status: "pantry_enough",
    product,
    recommendedChecked: false,
    preferProductTitle: true,
    neededAmountText,
    haveSummary,
  };
};

const toLocalMidnightMs = (date: Date | string): number | null => {
  if (date instanceof Date) {
    if (Number.isNaN(date.getTime())) return null;
    // Prisma @db.Date comes back as UTC midnight
    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
    );
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date.trim());
  if (match) {
    return Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
    );
  }
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(
    parsed.getUTCFullYear(),
    parsed.getUTCMonth(),
    parsed.getUTCDate(),
  );
};

export const getProductExpiryStatus = (
  expiresAt: Date | string | null | undefined,
  withinDays = 7,
  now: Date = new Date(),
): "none" | "expired" | "expiringSoon" | "fresh" => {
  if (!expiresAt) return "none";
  const expiryMs = toLocalMidnightMs(expiresAt);
  if (expiryMs === null) return "none";

  const todayMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((expiryMs - todayMs) / (24 * 60 * 60 * 1000));

  if (diffDays < 0) return "expired";
  if (diffDays <= withinDays) return "expiringSoon";
  return "fresh";
};

export const createProductInput = z.object({
  title: z.string().trim().min(1).max(PRODUCT_TITLE_LENGTH_LIMIT),
  aliases: z.string().trim().max(PRODUCT_ALIASES_LENGTH_LIMIT).optional(),
  categoryTitle: z.string().trim().max(255).nullable().optional(),
  storageLocation: z
    .string()
    .trim()
    .max(PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT)
    .optional(),
  inStock: z.boolean().optional(),
  quantity: z.string().trim().max(PRODUCT_QUANTITY_LENGTH_LIMIT).optional(),
  unit: z.string().trim().max(PRODUCT_UNIT_LENGTH_LIMIT).optional(),
  packageSize: z
    .string()
    .trim()
    .max(PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT)
    .optional(),
  packageUnit: z
    .string()
    .trim()
    .max(PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT)
    .optional(),
  lowStock: z.boolean().optional(),
  isStaple: z.boolean().optional(),
  frequentlyUsed: z.boolean().optional(),
  buyOnline: z.boolean().optional(),
  store: z.string().trim().max(PRODUCT_STORE_LENGTH_LIMIT).optional(),
  price: z.string().trim().max(PRODUCT_PRICE_LENGTH_LIMIT).optional(),
  productUrl: z.string().trim().max(PRODUCT_URL_LENGTH_LIMIT).optional(),
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  notes: z.string().trim().max(PRODUCT_NOTES_LENGTH_LIMIT).optional(),
});

export const createProductsInput = z.object({
  items: z.array(createProductInput).min(1).max(1000),
});

export const updateProductInput = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(PRODUCT_TITLE_LENGTH_LIMIT).optional(),
  aliases: z.string().trim().max(PRODUCT_ALIASES_LENGTH_LIMIT).optional(),
  categoryTitle: z.string().trim().max(255).nullable().optional(),
  storageLocation: z
    .string()
    .trim()
    .max(PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT)
    .optional(),
  inStock: z.boolean().optional(),
  quantity: z.string().trim().max(PRODUCT_QUANTITY_LENGTH_LIMIT).optional(),
  unit: z.string().trim().max(PRODUCT_UNIT_LENGTH_LIMIT).optional(),
  packageSize: z
    .string()
    .trim()
    .max(PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT)
    .optional(),
  packageUnit: z
    .string()
    .trim()
    .max(PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT)
    .optional(),
  lowStock: z.boolean().optional(),
  isStaple: z.boolean().optional(),
  frequentlyUsed: z.boolean().optional(),
  buyOnline: z.boolean().optional(),
  store: z.string().trim().max(PRODUCT_STORE_LENGTH_LIMIT).optional(),
  price: z.string().trim().max(PRODUCT_PRICE_LENGTH_LIMIT).optional(),
  productUrl: z.string().trim().max(PRODUCT_URL_LENGTH_LIMIT).optional(),
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  notes: z.string().trim().max(PRODUCT_NOTES_LENGTH_LIMIT).optional(),
});

export const deleteProductInput = z.object({
  id: z.uuid(),
});

export const deleteProductsInput = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
});

export const restockFromShoppingListInput = z.object({
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(PRODUCT_TITLE_LENGTH_LIMIT),
        categoryTitle: z.string().trim().max(255).nullable().optional(),
        productId: z.uuid().nullable().optional(),
      }),
    )
    .min(1)
    .max(200),
  storageLocation: z
    .string()
    .trim()
    .max(PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT)
    .optional(),
});

export const scrapeProductsFromUrlInput = z.object({
  url: z.string().trim().min(1).max(PRODUCT_URL_LENGTH_LIMIT),
});

export const scrapedProductSchema = z.object({
  title: z.string(),
  price: z.string(),
  unit: z.string(),
  store: z.string(),
  productUrl: z.string(),
  categoryTitle: z.string().nullable(),
  notes: z.string(),
});

export type ScrapedProduct = z.infer<typeof scrapedProductSchema>;

export const scrapeProductsFromUrlOutput = z.object({
  sourceUrl: z.string(),
  storeName: z.string(),
  method: z.enum(["shopify", "jsonld", "microdata", "llm"]),
  products: z.array(scrapedProductSchema),
});

export type MarkdownHeadingMode = "auto" | "location" | "aisle" | "ignore";

export interface ParsedMarkdownProduct {
  title: string;
  aliases?: string;
  categoryTitle?: string;
  storageLocation: string;
  inStock: boolean;
  quantity: string;
  unit: string;
  packageSize?: string;
  packageUnit?: string;
  lowStock: boolean;
  isStaple: boolean;
  frequentlyUsed?: boolean;
  buyOnline?: boolean;
  store?: string;
  price?: string;
  productUrl?: string;
  expiresAt?: string | null;
  notes: string;
}

export interface ParseMarkdownProductsOptions {
  defaultInStock?: boolean;
  defaultIsStaple?: boolean;
  defaultStorageLocation?: string;
  headingMode?: MarkdownHeadingMode;
}

const AISLE_HEADING_SYNONYMS: Record<string, string> = {
  produce: "::produce",
  fruit: "::produce",
  fruits: "::produce",
  vegetable: "::produce",
  vegetables: "::produce",
  veggies: "::produce",
  "fruits & vegetables": "::produce",
  "fruits and vegetables": "::produce",
  dairy: "::dairy",
  "dairy & eggs": "::dairy",
  "dairy and eggs": "::dairy",
  cheese: "::dairy",
  meat: "::meat",
  meats: "::meat",
  poultry: "::meat",
  "meat & poultry": "::meat",
  "meat & seafood": "::meat",
  seafood: "::seafood",
  fish: "::seafood",
  bakery: "::bakery",
  bread: "::bakery",
  breads: "::bakery",
  grocery: "::grocery",
  groceries: "::grocery",
  liquor: "::liquor",
  alcohol: "::liquor",
  wine: "::liquor",
  beer: "::liquor",
  "wine & spirits": "::liquor",
  nonfood: "::nonfood",
  "non-food": "::nonfood",
  household: "::nonfood",
  cleaning: "::nonfood",
  toiletries: "::nonfood",
  frozen: "::frozen",
  "frozen foods": "::frozen",
  canned: "::canned",
  "canned goods": "::canned",
  "canned & jarred": "::canned",
  beverages: "::beverages",
  drinks: "::beverages",
  baking: "::baking",
  "baking supplies": "::baking",
  spices: "::spices",
  seasonings: "::spices",
  "herbs & spices": "::spices",
  "spices & seasonings": "::spices",
  condiments: "::condiments",
  sauces: "::condiments",
  "condiments & sauces": "::condiments",
  "oils & vinegars": "::condiments",
};

const GENERIC_DOC_TITLES = new Set([
  "pantry inventory",
  "my pantry",
  "product inventory",
  "inventory",
  "products",
  "shopping list",
  "grocery list",
  "groceries",
  "on hand",
  "kitchen inventory",
  "food inventory",
]);

const stripMarkdownInline = (text: string): string =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*\*([^*]+)\*\*\*/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, "$1$2")
    .replace(/~~([^~]+)~~/g, "$1")
    .trim();

const mapAisleLabel = (raw: string): string | undefined => {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return AISLE_HEADING_SYNONYMS[key];
};

const parseQuantityAndUnit = (
  raw: string,
): { quantity: string; unit: string } | null => {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const match = /^(\d+(?:[./]\d+)?(?:\s+\d+\/\d+)?)\s*(.*)$/.exec(cleaned);
  if (!match) return null;
  const quantity = match[1].trim().slice(0, PRODUCT_QUANTITY_LENGTH_LIMIT);
  const unit = match[2].trim().slice(0, PRODUCT_UNIT_LENGTH_LIMIT);
  return { quantity, unit };
};

const parseBooleanCell = (
  raw: string,
): { inStock?: boolean; lowStock?: boolean } => {
  const v = raw.trim().toLowerCase();
  if (!v) return {};
  if (v.includes("low")) return { inStock: true, lowStock: true };
  if (
    v === "no" ||
    v === "false" ||
    v === "0" ||
    v === "out" ||
    v === "out of stock" ||
    v === "empty" ||
    v === "none" ||
    v === "[ ]"
  ) {
    return { inStock: false, lowStock: false };
  }
  if (
    v === "yes" ||
    v === "true" ||
    v === "1" ||
    v === "x" ||
    v === "✓" ||
    v === "✅" ||
    v === "[x]" ||
    v === "in stock" ||
    v === "on hand" ||
    v === "stocked" ||
    v === "have"
  ) {
    return { inStock: true, lowStock: false };
  }
  return {};
};

const parseTruthyCell = (raw: string): boolean => {
  const v = raw.trim().toLowerCase();
  return (
    v === "yes" ||
    v === "true" ||
    v === "1" ||
    v === "x" ||
    v === "✓" ||
    v === "✅" ||
    v === "★" ||
    v === "staple"
  );
};

const splitTableRow = (line: string): string[] => {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => stripMarkdownInline(cell.trim()));
};

const isTableSeparatorRow = (line: string): boolean => {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  const cells = splitTableRow(trimmed);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, "")))
  );
};

export const parseProductsFromMarkdown = (
  markdown: string,
  options: ParseMarkdownProductsOptions = {},
): ParsedMarkdownProduct[] => {
  const defaultInStock = options.defaultInStock ?? true;
  const defaultIsStaple = options.defaultIsStaple ?? false;
  const defaultStorageLocation = (options.defaultStorageLocation ?? "").trim();
  const headingMode: MarkdownHeadingMode = options.headingMode ?? "auto";

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const results: ParsedMarkdownProduct[] = [];
  const seenByKey = new Map<string, number>();

  let inCodeFence = false;
  let currentStorageLocation = defaultStorageLocation;
  let currentCategoryTitle: string | undefined;

  const pushProduct = (item: ParsedMarkdownProduct) => {
    const title = item.title.trim().slice(0, PRODUCT_TITLE_LENGTH_LIMIT);
    const key = normalizeProductKey(title);
    if (!key) return;

    const normalizedItem: ParsedMarkdownProduct = {
      ...item,
      title,
      storageLocation: item.storageLocation
        .trim()
        .slice(0, PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT),
      quantity: item.quantity.trim().slice(0, PRODUCT_QUANTITY_LENGTH_LIMIT),
      unit: item.unit.trim().slice(0, PRODUCT_UNIT_LENGTH_LIMIT),
      notes: item.notes.trim().slice(0, PRODUCT_NOTES_LENGTH_LIMIT),
      lowStock: item.inStock ? item.lowStock : false,
    };

    const existingIdx = seenByKey.get(key);
    if (existingIdx !== undefined) {
      const existing = results[existingIdx];
      results[existingIdx] = {
        ...existing,
        inStock: existing.inStock || normalizedItem.inStock,
        lowStock: existing.lowStock || normalizedItem.lowStock,
        isStaple: existing.isStaple || normalizedItem.isStaple,
        quantity: existing.quantity || normalizedItem.quantity,
        unit: existing.unit || normalizedItem.unit,
        storageLocation:
          existing.storageLocation || normalizedItem.storageLocation,
        categoryTitle: existing.categoryTitle || normalizedItem.categoryTitle,
        expiresAt: existing.expiresAt || normalizedItem.expiresAt,
        notes: existing.notes || normalizedItem.notes,
      };
      return;
    }

    seenByKey.set(key, results.length);
    results.push(normalizedItem);
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || !trimmed) continue;

    // Skip horizontal rules and HTML comments
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue;
    if (/^<!--.*-->$/.test(trimmed)) continue;

    // Heading (# .. ######)
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = stripMarkdownInline(headingMatch[2]);
      const lowerHeading = headingText.toLowerCase();

      if (headingMode === "ignore") continue;
      if (level === 1 && GENERIC_DOC_TITLES.has(lowerHeading)) continue;

      if (headingMode === "aisle") {
        currentCategoryTitle = mapAisleLabel(headingText) ?? headingText;
      } else if (headingMode === "location") {
        currentStorageLocation = headingText;
      } else {
        // auto: known aisle names set categoryTitle, everything else sets storageLocation
        const mappedAisle = mapAisleLabel(headingText);
        if (mappedAisle) {
          currentCategoryTitle = mappedAisle;
        } else {
          currentStorageLocation = headingText;
          currentCategoryTitle = undefined;
        }
      }
      continue;
    }

    // Markdown table detection
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorRow(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed).map((h) => h.toLowerCase());
      const findCol = (names: string[]) =>
        headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

      const nameCol = findCol([
        "product",
        "item",
        "name",
        "title",
        "ingredient",
      ]);
      const qtyCol = findCol(["quantity", "qty", "amount", "count"]);
      const unitCol = findCol(["unit", "units", "size"]);
      const locCol = findCol(["location", "storage", "where"]);
      const aisleCol = findCol(["aisle", "category", "section", "department"]);
      const stockCol = findCol([
        "in stock",
        "on hand",
        "stock",
        "status",
        "have",
      ]);
      const stapleCol = findCol(["staple", "essential"]);
      const expCol = findCol(["expires", "expiry", "expiration", "best by"]);
      const notesCol = findCol(["notes", "note", "brand", "store", "details"]);

      const effectiveNameCol = nameCol >= 0 ? nameCol : 0;
      i += 2; // Skip header and separator

      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) {
          i--;
          break;
        }
        const cells = splitTableRow(rowLine);
        const title = cells[effectiveNameCol] ?? "";
        if (title) {
          let quantity = qtyCol >= 0 ? (cells[qtyCol] ?? "") : "";
          let unit = unitCol >= 0 ? (cells[unitCol] ?? "") : "";
          if (quantity && !unit) {
            const parsedQty = parseQuantityAndUnit(quantity);
            if (parsedQty) {
              quantity = parsedQty.quantity;
              unit = parsedQty.unit;
            }
          }

          const rawAisle = aisleCol >= 0 ? (cells[aisleCol] ?? "") : "";
          const categoryTitle = rawAisle
            ? (mapAisleLabel(rawAisle) ?? rawAisle)
            : currentCategoryTitle;

          const stockParsed =
            stockCol >= 0 ? parseBooleanCell(cells[stockCol] ?? "") : {};
          const inStock = stockParsed.inStock ?? defaultInStock;
          const lowStock = stockParsed.lowStock ?? false;

          const isStaple =
            stapleCol >= 0
              ? parseTruthyCell(cells[stapleCol] ?? "") || defaultIsStaple
              : defaultIsStaple;

          const rawExp = expCol >= 0 ? (cells[expCol] ?? "") : "";
          const expMatch = /(\d{4}-\d{2}-\d{2})/.exec(rawExp);

          pushProduct({
            title,
            categoryTitle,
            storageLocation:
              (locCol >= 0 ? cells[locCol] : "") || currentStorageLocation,
            inStock,
            quantity,
            unit,
            lowStock,
            isStaple,
            expiresAt: expMatch ? expMatch[1] : null,
            notes: notesCol >= 0 ? (cells[notesCol] ?? "") : "",
          });
        }
        i++;
      }
      continue;
    }

    // Bullet / task list / numbered list / plain line
    let text = trimmed;
    let inStock = defaultInStock;
    let lowStock = false;
    let isStaple = defaultIsStaple;

    // Strip blockquote prefix if present
    text = text.replace(/^>\s*/, "");

    // Match task list checkbox: - [x], * [ ], + [X], 1. [x]
    const taskMatch = /^(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(text);
    if (taskMatch) {
      inStock = taskMatch[1].toLowerCase() === "x";
      text = taskMatch[2].trim();
    } else {
      const listMatch = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(text);
      if (listMatch) {
        text = listMatch[1].trim();
      }
    }

    text = stripMarkdownInline(text);
    if (!text) continue;

    // Extract inline hashtags (#staple, #low)
    if (/(?:^|\s)#staple\b/i.test(text)) {
      isStaple = true;
      text = text.replace(/(?:^|\s)#staple\b/gi, " ").trim();
    }
    if (/(?:^|\s)#low(?:-?stock)?\b/i.test(text)) {
      lowStock = true;
      text = text.replace(/(?:^|\s)#low(?:-?stock)?\b/gi, " ").trim();
    }

    // Extract notes separated by em-dash (" — ") or double hyphen (" -- ")
    let notes = "";
    const noteSplit = /\s+(?:—|--)\s+(.+)$/.exec(text);
    if (noteSplit) {
      notes = noteSplit[1].trim();
      text = text.slice(0, noteSplit.index).trim();
    }

    // Extract trailing parenthetical quantity/unit e.g. "Olive oil (2 bottles)" or "Eggs (12)"
    let quantity = "";
    let unit = "";
    const parenMatch = /\(([^()]+)\)\s*$/.exec(text);
    if (parenMatch) {
      const parsedQty = parseQuantityAndUnit(parenMatch[1]);
      if (parsedQty) {
        quantity = parsedQty.quantity;
        unit = parsedQty.unit;
        text = text.slice(0, parenMatch.index).trim();
      } else if (!notes) {
        notes = parenMatch[1].trim();
        text = text.slice(0, parenMatch.index).trim();
      }
    }

    if (!text) continue;

    pushProduct({
      title: text,
      categoryTitle: currentCategoryTitle,
      storageLocation: currentStorageLocation,
      inStock,
      quantity,
      unit,
      lowStock,
      isStaple,
      expiresAt: null,
      notes,
    });
  }

  return results;
};

export const PRODUCTS_CSV_HEADERS = [
  "title",
  "aliases",
  "quantity",
  "unit",
  "packageSize",
  "packageUnit",
  "storageLocation",
  "aisle",
  "inStock",
  "lowStock",
  "isStaple",
  "frequentlyUsed",
  "buyOnline",
  "store",
  "price",
  "productUrl",
  "expiresAt",
  "notes",
] as const;

const escapeCsvCell = (value: string): string => {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
};

export const generateProductsCsvTemplate = (): string => {
  const sampleRows = [
    [
      "Olive Oil",
      "extra virgin olive oil, evoo",
      "1",
      "bottle",
      "750",
      "ml",
      "Pantry",
      "Condiments",
      "yes",
      "no",
      "yes",
      "yes",
      "no",
      "Costco",
      "$14.99",
      "",
      "2027-06-01",
      "Extra virgin",
    ],
    [
      "Whole Milk",
      "milk",
      "1",
      "gallon",
      "",
      "",
      "Fridge",
      "Dairy",
      "yes",
      "no",
      "yes",
      "yes",
      "no",
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "Burlap & Barrel Smoked Pimenton",
      "smoked paprika, paprika",
      "1",
      "jar",
      "50",
      "g",
      "Spice Rack",
      "Spices",
      "no",
      "no",
      "yes",
      "no",
      "yes",
      "Burlap & Barrel",
      "$9.99",
      "https://www.burlapandbarrel.com/",
      "",
      "Order online when out",
    ],
  ];

  const lines = [
    PRODUCTS_CSV_HEADERS.join(","),
    ...sampleRows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `${lines.join("\n")}\n`;
};

const formatCategoryForCsv = (categoryTitle: string | null): string => {
  if (!categoryTitle) return "";
  if (categoryTitle.startsWith("::")) {
    const raw = categoryTitle.slice(2);
    if (raw === "uncategorized") return "";
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return categoryTitle;
};

const formatDateOnlyForCsv = (date: Date | string | null | undefined): string => {
  if (!date) return "";
  if (typeof date === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(date);
    return m ? m[1] : "";
  }
  if (Number.isNaN(date.getTime())) return "";
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

export interface SerializableCsvProduct {
  title: string;
  aliases?: string;
  quantity: string;
  unit: string;
  packageSize?: string;
  packageUnit?: string;
  storageLocation: string;
  categoryTitle: string | null;
  inStock: boolean;
  lowStock: boolean;
  isStaple: boolean;
  frequentlyUsed?: boolean;
  buyOnline: boolean;
  store: string;
  price: string;
  productUrl: string;
  expiresAt: Date | string | null;
  notes: string;
}

export const serializeProductsToCsv = (
  products: SerializableCsvProduct[],
): string => {
  const rows = products.map((p) =>
    [
      p.title,
      p.aliases ?? "",
      p.quantity,
      p.unit,
      p.packageSize ?? "",
      p.packageUnit ?? "",
      p.storageLocation,
      formatCategoryForCsv(p.categoryTitle),
      p.inStock ? "yes" : "no",
      p.lowStock ? "yes" : "no",
      p.isStaple ? "yes" : "no",
      p.frequentlyUsed ? "yes" : "no",
      p.buyOnline ? "yes" : "no",
      p.store,
      p.price,
      p.productUrl,
      formatDateOnlyForCsv(p.expiresAt),
      p.notes,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `${[PRODUCTS_CSV_HEADERS.join(","), ...rows].join("\n")}\n`;
};

const parseRfc4180Csv = (text: string): string[][] => {
  const cleaned = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);

  return rows;
};

export interface ParseCsvProductsOptions {
  defaultInStock?: boolean;
  defaultIsStaple?: boolean;
  defaultBuyOnline?: boolean;
  defaultStorageLocation?: string;
}

export const parseProductsFromCsv = (
  csvText: string,
  options: ParseCsvProductsOptions = {},
): ParsedMarkdownProduct[] => {
  const defaultInStock = options.defaultInStock ?? true;
  const defaultIsStaple = options.defaultIsStaple ?? false;
  const defaultBuyOnline = options.defaultBuyOnline ?? false;
  const defaultStorageLocation = (options.defaultStorageLocation ?? "").trim();

  const rows = parseRfc4180Csv(csvText);
  if (rows.length === 0) return [];

  const firstRowNormalized = rows[0].map((h) =>
    h.toLowerCase().replace(/[\s_-]+/g, ""),
  );

  const findCol = (aliases: string[]) =>
    firstRowNormalized.findIndex((h) =>
      aliases.some((alias) => h === alias || h.includes(alias)),
    );

  const titleCol = findCol(["title", "product", "item", "name", "ingredient"]);
  const aliasesCol = findCol(["aliases", "alias", "keywords", "matchkeywords"]);
  const qtyCol = findCol(["quantity", "qty", "amount", "count"]);
  const unitCol = findCol(["unit", "units", "size"]);
  const pkgSizeCol = findCol(["packagesize", "pkgsize"]);
  const pkgUnitCol = findCol(["packageunit", "pkgunit"]);
  const locCol = findCol(["storagelocation", "location", "storage", "where"]);
  const aisleCol = findCol(["aisle", "category", "section", "department"]);
  const stockCol = findCol(["instock", "onhand", "stock", "status", "have"]);
  const lowCol = findCol(["lowstock", "runninglow", "low"]);
  const stapleCol = findCol(["isstaple", "staple", "essential"]);
  const freqCol = findCol(["frequentlyused", "frequent", "checkstock"]);
  const onlineCol = findCol(["buyonline", "online"]);
  const storeCol = findCol(["store", "vendor", "shop", "merchant", "brand"]);
  const priceCol = findCol(["price", "cost"]);
  const urlCol = findCol(["producturl", "url", "link", "website"]);
  const expCol = findCol(["expiresat", "expires", "expiry", "expiration", "bestby"]);
  const notesCol = findCol(["notes", "note", "details", "description"]);

  const hasHeaderRow =
    titleCol >= 0 ||
    qtyCol >= 0 ||
    locCol >= 0 ||
    aisleCol >= 0 ||
    stockCol >= 0 ||
    storeCol >= 0 ||
    urlCol >= 0;

  const effectiveTitleCol = titleCol >= 0 ? titleCol : 0;
  const startRow = hasHeaderRow ? 1 : 0;

  const results: ParsedMarkdownProduct[] = [];
  const seenByKey = new Map<string, number>();

  for (let i = startRow; i < rows.length; i++) {
    const cells = rows[i];
    const rawTitle = (cells[effectiveTitleCol] ?? "").trim();
    if (!rawTitle) continue;

    const title = rawTitle.slice(0, PRODUCT_TITLE_LENGTH_LIMIT);
    const key = normalizeProductKey(title);
    if (!key) continue;

    let quantity = qtyCol >= 0 ? (cells[qtyCol] ?? "").trim() : "";
    let unit = unitCol >= 0 ? (cells[unitCol] ?? "").trim() : "";
    if (quantity && !unit) {
      const parsedQty = parseQuantityAndUnit(quantity);
      if (parsedQty) {
        quantity = parsedQty.quantity;
        unit = parsedQty.unit;
      }
    }

    const storageLocation = (
      (locCol >= 0 ? cells[locCol] : "") || defaultStorageLocation
    )
      .trim()
      .slice(0, PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT);

    const rawAisle = aisleCol >= 0 ? (cells[aisleCol] ?? "").trim() : "";
    const categoryTitle = rawAisle
      ? (mapAisleLabel(rawAisle) ?? rawAisle)
      : undefined;

    const stockParsed =
      stockCol >= 0 ? parseBooleanCell(cells[stockCol] ?? "") : {};
    const inStock = stockParsed.inStock ?? defaultInStock;

    const explicitLow =
      lowCol >= 0 ? parseTruthyCell(cells[lowCol] ?? "") : false;
    const lowStock = inStock && (stockParsed.lowStock || explicitLow);

    const isStaple =
      stapleCol >= 0
        ? parseTruthyCell(cells[stapleCol] ?? "") || defaultIsStaple
        : defaultIsStaple;

    const productUrl = (urlCol >= 0 ? (cells[urlCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_URL_LENGTH_LIMIT);

    const rawOnlineCell = onlineCol >= 0 ? (cells[onlineCol] ?? "").trim() : "";
    let buyOnline = defaultBuyOnline;
    if (rawOnlineCell) {
      buyOnline = parseTruthyCell(rawOnlineCell);
    } else if (productUrl) {
      buyOnline = true;
    }

    const store = (storeCol >= 0 ? (cells[storeCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_STORE_LENGTH_LIMIT);
    const price = (priceCol >= 0 ? (cells[priceCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_PRICE_LENGTH_LIMIT);

    const rawExp = expCol >= 0 ? (cells[expCol] ?? "") : "";
    const expMatch = /(\d{4}-\d{2}-\d{2})/.exec(rawExp);

    const notes = (notesCol >= 0 ? (cells[notesCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_NOTES_LENGTH_LIMIT);

    const aliases = (aliasesCol >= 0 ? (cells[aliasesCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_ALIASES_LENGTH_LIMIT);
    const packageSize = (pkgSizeCol >= 0 ? (cells[pkgSizeCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT);
    const packageUnit = (pkgUnitCol >= 0 ? (cells[pkgUnitCol] ?? "") : "")
      .trim()
      .slice(0, PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT);
    const frequentlyUsed =
      freqCol >= 0 ? parseTruthyCell(cells[freqCol] ?? "") : false;

    const item: ParsedMarkdownProduct = {
      title,
      aliases,
      categoryTitle,
      storageLocation,
      inStock,
      quantity: quantity.slice(0, PRODUCT_QUANTITY_LENGTH_LIMIT),
      unit: unit.slice(0, PRODUCT_UNIT_LENGTH_LIMIT),
      packageSize,
      packageUnit,
      lowStock,
      isStaple,
      frequentlyUsed,
      buyOnline,
      store,
      price,
      productUrl,
      expiresAt: expMatch ? expMatch[1] : null,
      notes,
    };

    const existingIdx = seenByKey.get(key);
    if (existingIdx !== undefined) {
      results[existingIdx] = {
        ...results[existingIdx],
        ...item,
      };
    } else {
      seenByKey.set(key, results.length);
      results.push(item);
    }
  }

  return results;
};
