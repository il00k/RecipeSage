import { z } from "zod";
import { stripIngredient } from "./parsers";

export const PRODUCT_TITLE_LENGTH_LIMIT = 255;
export const PRODUCT_QUANTITY_LENGTH_LIMIT = 100;
export const PRODUCT_UNIT_LENGTH_LIMIT = 100;
export const PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT = 255;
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
  inStock: boolean;
  lowStock: boolean;
  quantity: string;
  unit: string;
  storageLocation: string;
}

export const matchIngredientToPantry = <T extends PantryMatchCandidate>(
  ingredientText: string,
  products: T[],
): T | undefined => {
  const inStockProducts = products.filter((product) => product.inStock);
  if (inStockProducts.length === 0) return undefined;

  const stripped = stripIngredient(ingredientText).trim();
  const normalizedStripped = normalizeProductKey(stripped || ingredientText);
  if (!normalizedStripped) return undefined;

  // 1. Exact normalized key match
  for (const product of inStockProducts) {
    if (product.normalizedKey === normalizedStripped) {
      return product;
    }
  }

  const ingredientTokens = tokenizeForMatching(stripped || ingredientText);
  if (ingredientTokens.length === 0) return undefined;
  const ingredientTokenSet = new Set(ingredientTokens);
  const ingredientTokenJoined = ingredientTokens.join(" ");

  // 2. Exact token-sequence match (handles pluralization/punctuation)
  for (const product of inStockProducts) {
    const productTokens = tokenizeForMatching(product.title);
    if (
      productTokens.length > 0 &&
      productTokens.join(" ") === ingredientTokenJoined
    ) {
      return product;
    }
  }

  // 3. Pantry product tokens are a whole-word subset of the ingredient tokens
  // Prefer the most specific (most tokens, then longest title) match
  let bestMatch: T | undefined;
  let bestScore = -1;

  for (const product of inStockProducts) {
    const productTokens = tokenizeForMatching(product.title);
    if (productTokens.length === 0) continue;

    // Require every product token to appear in the ingredient
    const allTokensMatch = productTokens.every((token) =>
      ingredientTokenSet.has(token),
    );
    if (!allTokensMatch) continue;

    // Avoid single-character accidental matches
    if (productTokens.length === 1 && productTokens[0].length < 2) continue;

    const score = productTokens.length * 1000 + product.title.length;
    if (score > bestScore) {
      bestScore = score;
      bestMatch = product;
    }
  }

  return bestMatch;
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
  categoryTitle: z.string().trim().max(255).nullable().optional(),
  storageLocation: z
    .string()
    .trim()
    .max(PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT)
    .optional(),
  inStock: z.boolean().optional(),
  quantity: z.string().trim().max(PRODUCT_QUANTITY_LENGTH_LIMIT).optional(),
  unit: z.string().trim().max(PRODUCT_UNIT_LENGTH_LIMIT).optional(),
  lowStock: z.boolean().optional(),
  isStaple: z.boolean().optional(),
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
  categoryTitle: z.string().trim().max(255).nullable().optional(),
  storageLocation: z
    .string()
    .trim()
    .max(PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT)
    .optional(),
  inStock: z.boolean().optional(),
  quantity: z.string().trim().max(PRODUCT_QUANTITY_LENGTH_LIMIT).optional(),
  unit: z.string().trim().max(PRODUCT_UNIT_LENGTH_LIMIT).optional(),
  lowStock: z.boolean().optional(),
  isStaple: z.boolean().optional(),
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

export type MarkdownHeadingMode = "auto" | "location" | "aisle" | "ignore";

export interface ParsedMarkdownProduct {
  title: string;
  categoryTitle?: string;
  storageLocation: string;
  inStock: boolean;
  quantity: string;
  unit: string;
  lowStock: boolean;
  isStaple: boolean;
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
