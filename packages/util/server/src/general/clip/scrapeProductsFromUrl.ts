import * as cheerio from "cheerio";
import { generateText, Output } from "ai";
import { z } from "zod";
import {
  normalizeProductKey,
  PRODUCT_NOTES_LENGTH_LIMIT,
  PRODUCT_PRICE_LENGTH_LIMIT,
  PRODUCT_STORE_LENGTH_LIMIT,
  PRODUCT_TITLE_LENGTH_LIMIT,
  PRODUCT_UNIT_LENGTH_LIMIT,
  PRODUCT_URL_LENGTH_LIMIT,
  type ScrapedProduct,
} from "@recipesage/util/shared";
import { config } from "../config";
import { fetchURL } from "../fetch";
import { aiProvider } from "../../ml/vercel";
import { aiStructuredModel } from "../../ml/aiStructuredModel";
import { AI_REQUEST_TIMEOUT_MS } from "../../ml/AI_REQUEST_TIMEOUT_MS";
import { fetchClipPage } from "./fetchClipPage";
import { isBotChallengePage } from "./isBotChallengePage";
import { normalizeClipUrl } from "./normalizeClipUrl";

export class ProductScrapeError extends Error {
  constructor(
    public readonly reason:
      | "invalid_url"
      | "bot_blocked"
      | "fetch_failed"
      | "unsupported_content"
      | "no_products",
    message: string,
  ) {
    super(message);
    this.name = "ProductScrapeError";
  }
}

export interface ScrapeProductsResult {
  sourceUrl: string;
  storeName: string;
  method: "shopify" | "jsonld" | "microdata" | "llm";
  products: ScrapedProduct[];
}

const MAX_SCRAPED_PRODUCTS = 250;
const SHOPIFY_TIMEOUT_MS = 6000;
const MAX_LLM_TEXT_CHARS = 24000;

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  CAD: "CA$",
  AUD: "A$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
};

const formatPrice = (
  rawPrice: unknown,
  currency?: unknown,
): string => {
  if (rawPrice === undefined || rawPrice === null) return "";
  const str = String(rawPrice).trim();
  if (!str) return "";
  if (/^[$€£¥]/.test(str)) return str.slice(0, PRODUCT_PRICE_LENGTH_LIMIT);

  const num = Number(str.replace(/,/g, ""));
  if (Number.isFinite(num) && num > 0) {
    const cur = typeof currency === "string" ? currency.trim().toUpperCase() : "";
    const sym = CURRENCY_SYMBOLS[cur] ?? (cur ? `${cur} ` : "$");
    return `${sym}${num.toFixed(2)}`.slice(0, PRODUCT_PRICE_LENGTH_LIMIT);
  }
  return str.slice(0, PRODUCT_PRICE_LENGTH_LIMIT);
};

const resolveUrl = (candidate: unknown, baseUrl: string): string => {
  if (typeof candidate !== "string") return "";
  const trimmed = candidate.trim();
  if (!trimmed) return "";
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return "";
    }
    return resolved.toString().slice(0, PRODUCT_URL_LENGTH_LIMIT);
  } catch {
    return "";
  }
};

const inferStoreNameFromUrl = (url: string): string => {
  try {
    const hostname = new URL(url).hostname.replace(/^(www\.|shop\.|store\.)/i, "");
    const base = hostname.split(".")[0] || hostname;
    return base
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .slice(0, PRODUCT_STORE_LENGTH_LIMIT);
  } catch {
    return "";
  }
};

const dedupeProducts = (items: ScrapedProduct[]): ScrapedProduct[] => {
  const seen = new Set<string>();
  const out: ScrapedProduct[] = [];

  for (const item of items) {
    const title = item.title.replace(/\s+/g, " ").trim().slice(0, PRODUCT_TITLE_LENGTH_LIMIT);
    const key = normalizeProductKey(title);
    if (!key || title.length < 2 || seen.has(key)) continue;
    seen.add(key);

    out.push({
      title,
      price: item.price.trim().slice(0, PRODUCT_PRICE_LENGTH_LIMIT),
      unit: item.unit.trim().slice(0, PRODUCT_UNIT_LENGTH_LIMIT),
      store: item.store.trim().slice(0, PRODUCT_STORE_LENGTH_LIMIT),
      productUrl: item.productUrl.trim().slice(0, PRODUCT_URL_LENGTH_LIMIT),
      categoryTitle: item.categoryTitle?.trim() || null,
      notes: item.notes.replace(/\s+/g, " ").trim().slice(0, PRODUCT_NOTES_LENGTH_LIMIT),
    });

    if (out.length >= MAX_SCRAPED_PRODUCTS) break;
  }

  return out;
};

interface ShopifyVariant {
  title?: string;
  price?: string | number;
  grams?: number;
}

interface ShopifyProduct {
  title?: string;
  handle?: string;
  vendor?: string;
  product_type?: string;
  variants?: ShopifyVariant[];
}

const tryScrapeShopify = async (
  normalizedUrl: string,
  fallbackStore: string,
): Promise<ScrapeProductsResult | null> => {
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return null;
  }

  const origin = parsed.origin;
  const pathname = parsed.pathname.replace(/\/+$/, "");

  const candidateEndpoints: { url: string; single: boolean }[] = [];

  const singleProductMatch = /^\/(?:collections\/[^/]+\/)?products\/([^/]+)$/.exec(
    pathname,
  );
  const collectionMatch = /^\/collections\/([^/]+)$/.exec(pathname);

  if (singleProductMatch) {
    candidateEndpoints.push({
      url: `${origin}/products/${singleProductMatch[1]}.json`,
      single: true,
    });
  } else if (collectionMatch) {
    candidateEndpoints.push({
      url: `${origin}/collections/${collectionMatch[1]}/products.json?limit=250`,
      single: false,
    });
  } else if (pathname === "" || pathname === "/products" || pathname === "/collections") {
    candidateEndpoints.push({
      url: `${origin}/products.json?limit=250`,
      single: false,
    });
  } else {
    return null;
  }

  for (const endpoint of candidateEndpoints) {
    try {
      const response = await fetchURL(endpoint.url, {
        timeout: SHOPIFY_TIMEOUT_MS,
        requestConfig: { size: 10 * 1024 * 1024 },
      });
      if (!response.ok) continue;

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("json")) continue;

      const data = (await response.json()) as {
        products?: ShopifyProduct[];
        product?: ShopifyProduct;
      };

      const rawList: ShopifyProduct[] = endpoint.single
        ? data.product
          ? [data.product]
          : []
        : Array.isArray(data.products)
          ? data.products
          : [];

      if (rawList.length === 0) continue;

      const storeName =
        rawList.find((p) => p.vendor?.trim())?.vendor?.trim() || fallbackStore;

      const mapped: ScrapedProduct[] = rawList
        .filter((p) => !!p.title?.trim())
        .map((p) => {
          const firstVariant = p.variants?.[0];
          const variantTitle = firstVariant?.title?.trim() || "";
          const unit =
            variantTitle && variantTitle.toLowerCase() !== "default title"
              ? variantTitle
              : "";
          const price = formatPrice(firstVariant?.price, "USD");
          const productUrl = p.handle
            ? `${origin}/products/${p.handle}`
            : normalizedUrl;
          const notes = [p.product_type?.trim()].filter(Boolean).join(" · ");

          return {
            title: p.title!.trim(),
            price,
            unit,
            store: p.vendor?.trim() || storeName,
            productUrl,
            categoryTitle: null,
            notes,
          };
        });

      const products = dedupeProducts(mapped);
      if (products.length > 0) {
        return {
          sourceUrl: normalizedUrl,
          storeName,
          method: "shopify",
          products,
        };
      }
    } catch {
      // Not a Shopify JSON endpoint; fall through to HTML scraping
    }
  }

  return null;
};

const extractOfferPrice = (offers: unknown): string => {
  if (!offers) return "";
  if (Array.isArray(offers)) {
    for (const offer of offers) {
      const p = extractOfferPrice(offer);
      if (p) return p;
    }
    return "";
  }
  if (typeof offers !== "object") return "";
  const rec = offers as Record<string, unknown>;
  const currency = rec["priceCurrency"];
  if (rec["price"] !== undefined) return formatPrice(rec["price"], currency);
  if (rec["lowPrice"] !== undefined) return formatPrice(rec["lowPrice"], currency);
  if (rec["offers"]) return extractOfferPrice(rec["offers"]);
  return "";
};

const extractBrandName = (brand: unknown): string => {
  if (typeof brand === "string") return brand.trim();
  if (brand && typeof brand === "object") {
    const name = (brand as Record<string, unknown>)["name"];
    if (typeof name === "string") return name.trim();
  }
  return "";
};

const hasType = (node: Record<string, unknown>, target: string): boolean => {
  const t = node["@type"];
  if (typeof t === "string") {
    return t.toLowerCase() === target.toLowerCase() || t.toLowerCase().endsWith(`/${target.toLowerCase()}`);
  }
  if (Array.isArray(t)) {
    return t.some(
      (entry) =>
        typeof entry === "string" &&
        (entry.toLowerCase() === target.toLowerCase() ||
          entry.toLowerCase().endsWith(`/${target.toLowerCase()}`)),
    );
  }
  return false;
};

export const extractProductsFromHtmlStructured = (
  html: string,
  baseUrl: string,
): {
  storeName: string;
  method: "jsonld" | "microdata";
  products: ScrapedProduct[];
} => {
  const $ = cheerio.load(html);
  const ogSiteName =
    $('meta[property="og:site_name"]').attr("content")?.trim() ||
    $('meta[name="application-name"]').attr("content")?.trim() ||
    "";
  const storeName = ogSiteName || inferStoreNameFromUrl(baseUrl);

  // 1. JSON-LD extraction
  const jsonLdProducts: ScrapedProduct[] = [];

  const collectFromNode = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const entry of node) collectFromNode(entry);
      return;
    }

    const rec = node as Record<string, unknown>;

    if (hasType(rec, "Product") || hasType(rec, "ProductGroup")) {
      const name = typeof rec["name"] === "string" ? rec["name"].trim() : "";
      if (name) {
        const price = extractOfferPrice(rec["offers"]);
        const brand = extractBrandName(rec["brand"]);
        const productUrl =
          resolveUrl(rec["url"] ?? rec["@id"], baseUrl) || baseUrl;
        const category =
          typeof rec["category"] === "string" ? rec["category"].trim() : "";
        const desc =
          typeof rec["description"] === "string"
            ? rec["description"].replace(/<[^>]+>/g, " ").trim().slice(0, 140)
            : "";

        jsonLdProducts.push({
          title: name,
          price,
          unit: "",
          store: brand || storeName,
          productUrl,
          categoryTitle: null,
          notes: category || desc,
        });
      }
      if (Array.isArray(rec["hasVariant"])) {
        // Keep top-level product rather than exploding variants
      }
      return;
    }

    if (hasType(rec, "ListItem") && rec["item"]) {
      const item = rec["item"];
      if (typeof item === "object" && item !== null) {
        const itemRec = item as Record<string, unknown>;
        if (hasType(itemRec, "Product")) {
          collectFromNode(itemRec);
          return;
        }
        const name =
          typeof itemRec["name"] === "string"
            ? itemRec["name"].trim()
            : typeof rec["name"] === "string"
              ? rec["name"].trim()
              : "";
        const itemUrl = resolveUrl(
          itemRec["url"] ?? itemRec["@id"] ?? rec["url"],
          baseUrl,
        );
        if (name && itemUrl) {
          jsonLdProducts.push({
            title: name,
            price: extractOfferPrice(itemRec["offers"]),
            unit: "",
            store: storeName,
            productUrl: itemUrl,
            categoryTitle: null,
            notes: "",
          });
          return;
        }
      }
    }

    for (const key of [
      "@graph",
      "mainEntity",
      "itemListElement",
      "hasPart",
      "hasOfferCatalog",
    ]) {
      if (rec[key]) collectFromNode(rec[key]);
    }
  };

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      collectFromNode(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  const dedupedJsonLd = dedupeProducts(jsonLdProducts);
  if (dedupedJsonLd.length > 0) {
    return {
      storeName,
      method: "jsonld",
      products: dedupedJsonLd,
    };
  }

  // 2. Microdata / OpenGraph fallback
  const microProducts: ScrapedProduct[] = [];
  $('[itemtype*="schema.org/Product"]').each((_, el) => {
    const scope = $(el);
    const title =
      scope.find('[itemprop="name"]').first().text().trim() ||
      scope.find('[itemprop="name"]').first().attr("content")?.trim() ||
      "";
    if (!title) return;

    const rawPrice =
      scope.find('[itemprop="price"]').first().attr("content") ||
      scope.find('[itemprop="price"]').first().text().trim();
    const currency = scope
      .find('[itemprop="priceCurrency"]')
      .first()
      .attr("content");
    const href =
      scope.find('a[itemprop="url"]').first().attr("href") ||
      scope.find("a[href]").first().attr("href");

    microProducts.push({
      title,
      price: formatPrice(rawPrice, currency),
      unit: "",
      store: storeName,
      productUrl: resolveUrl(href, baseUrl) || baseUrl,
      categoryTitle: null,
      notes: "",
    });
  });

  if (microProducts.length === 0) {
    const ogType = $('meta[property="og:type"]').attr("content")?.toLowerCase() || "";
    const ogPrice =
      $('meta[property="product:price:amount"]').attr("content") ||
      $('meta[property="og:price:amount"]').attr("content");
    const ogCurrency =
      $('meta[property="product:price:currency"]').attr("content") ||
      $('meta[property="og:price:currency"]').attr("content");
    const ogTitle =
      $('meta[property="og:title"]').attr("content")?.trim() ||
      $("h1").first().text().trim();

    if (ogTitle && (ogType.includes("product") || ogPrice)) {
      microProducts.push({
        title: ogTitle,
        price: formatPrice(ogPrice, ogCurrency),
        unit: "",
        store: storeName,
        productUrl: baseUrl,
        categoryTitle: null,
        notes: "",
      });
    }
  }

  return {
    storeName,
    method: "microdata",
    products: dedupeProducts(microProducts),
  };
};

const llmExtractedProductsSchema = z.object({
  storeName: z.string().nullable(),
  products: z.array(
    z.object({
      title: z.string(),
      price: z.string().nullable(),
      unit: z.string().nullable(),
      productUrl: z.string().nullable(),
      notes: z.string().nullable(),
    }),
  ),
});

const extractReadableCatalogForLLM = (html: string, baseUrl: string): string => {
  const $ = cheerio.load(html);
  $(
    "script, style, noscript, svg, iframe, footer, nav, header, [role='navigation'], [role='banner'], [role='contentinfo']",
  ).remove();

  const root = $("main").length > 0 ? $("main").first() : $("body");
  const lines: string[] = [];
  const seen = new Set<string>();

  root.find("a[href], h1, h2, h3, h4, li, article, [class*='product'], [class*='card']").each(
    (_, el) => {
      const node = $(el);
      if (node.is("a")) {
        const text = node.text().replace(/\s+/g, " ").trim();
        const href = resolveUrl(node.attr("href"), baseUrl);
        if (text.length >= 2 && text.length <= 200 && href) {
          const line = `[${text}](${href})`;
          if (!seen.has(line)) {
            seen.add(line);
            lines.push(line);
          }
        }
        return;
      }

      const directText = node.text().replace(/\s+/g, " ").trim();
      if (directText.length >= 2 && directText.length <= 220 && !seen.has(directText)) {
        seen.add(directText);
        lines.push(directText);
      }
    },
  );

  const combined =
    lines.length > 0
      ? lines.join("\n")
      : root.text().replace(/\s+/g, " ").trim();

  return combined.slice(0, MAX_LLM_TEXT_CHARS);
};

const extractProductsWithLLM = async (
  html: string,
  baseUrl: string,
  fallbackStoreName: string,
): Promise<ScrapeProductsResult | null> => {
  const catalogText = extractReadableCatalogForLLM(html, baseUrl);
  if (catalogText.length < 30) return null;

  const response = await generateText({
    system:
      "You extract purchasable grocery, pantry, kitchen, or retail products listed on a store webpage. " +
      "Rules:\n" +
      "- Extract ONLY genuine purchasable products actually listed on the page. Never invent products.\n" +
      "- Exclude navigation links, categories, login/cart buttons, blog posts, policies, and footer links.\n" +
      "- Keep product titles clean and concise (strip leading/trailing prices or 'Add to cart' text).\n" +
      "- Put package size or weight (e.g. '1 lb', '16 oz', '250 ml') in unit when clearly stated.\n" +
      "- Include the exact productUrl if present as a markdown link [text](url); otherwise null.\n" +
      "- If the page has no purchasable products, return an empty products array.",
    model: aiProvider(config.ai.model.webpage, { disableReasoning: true }),
    temperature: 0,
    timeout: AI_REQUEST_TIMEOUT_MS,
    prompt: `Page URL: ${baseUrl}\n\nExtracted page content:\n${catalogText}`,
    output: Output.object({
      schema: aiStructuredModel(llmExtractedProductsSchema),
    }),
  });

  const output = response.output;
  if (!output || !output.products.length) return null;

  const storeName = output.storeName?.trim() || fallbackStoreName;
  const products = dedupeProducts(
    output.products.map((p) => ({
      title: p.title,
      price: formatPrice(p.price, "USD"),
      unit: p.unit?.trim() || "",
      store: storeName,
      productUrl: resolveUrl(p.productUrl, baseUrl) || baseUrl,
      categoryTitle: null,
      notes: p.notes?.trim() || "",
    })),
  );

  if (products.length === 0) return null;

  return {
    sourceUrl: baseUrl,
    storeName,
    method: "llm",
    products,
  };
};

export const scrapeProductsFromUrl = async (
  rawUrl: string,
): Promise<ScrapeProductsResult> => {
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeClipUrl(rawUrl);
    const parsed = new URL(normalizedUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Invalid protocol");
    }
  } catch {
    throw new ProductScrapeError(
      "invalid_url",
      "Please enter a valid http:// or https:// website URL.",
    );
  }

  const fallbackStore = inferStoreNameFromUrl(normalizedUrl);

  // Strategy 1: Shopify public JSON endpoints (fast & structured)
  const shopifyResult = await tryScrapeShopify(normalizedUrl, fallbackStore);
  if (shopifyResult && shopifyResult.products.length > 0) {
    return shopifyResult;
  }

  // Strategy 2: Fetch HTML safely
  let page;
  try {
    page = await fetchClipPage(normalizedUrl);
  } catch {
    throw new ProductScrapeError(
      "fetch_failed",
      "Could not fetch that webpage. The site may be unreachable or blocking automated requests.",
    );
  }

  if (page.kind !== "html") {
    throw new ProductScrapeError(
      "unsupported_content",
      "That URL does not point to a webpage.",
    );
  }

  if (isBotChallengePage(page.html)) {
    throw new ProductScrapeError(
      "bot_blocked",
      "This website blocked automated scraping (bot protection / CAPTCHA). You can copy the items or import a CSV/Markdown file instead.",
    );
  }

  // Strategy 3: JSON-LD / Microdata / OpenGraph structured data
  const structured = extractProductsFromHtmlStructured(page.html, normalizedUrl);
  if (structured.products.length > 0) {
    return {
      sourceUrl: normalizedUrl,
      storeName: structured.storeName,
      method: structured.method,
      products: structured.products,
    };
  }

  // Strategy 4: Gemini LLM structured extraction fallback
  try {
    const llmResult = await extractProductsWithLLM(
      page.html,
      normalizedUrl,
      structured.storeName || fallbackStore,
    );
    if (llmResult && llmResult.products.length > 0) {
      return llmResult;
    }
  } catch (e) {
    console.warn("Product scrape LLM fallback failed", e);
  }

  throw new ProductScrapeError(
    "no_products",
    "No products were found on that page. Try a direct collection/category or product URL, or import via CSV/Markdown.",
  );
};
