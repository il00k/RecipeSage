import { describe, expect, it } from "vitest";
import {
  adjustProductQuantity,
  cleanRestockProductTitle,
  evaluateIngredientAgainstCatalog,
  formatProductStockSummary,
  generateProductsCsvTemplate,
  getProductExpiryStatus,
  matchIngredientToPantry,
  normalizeProductKey,
  parseProductsFromCsv,
  parseProductsFromMarkdown,
  serializeProductsToCsv,
  type PantryMatchCandidate,
} from "./pantry";

const makeProduct = (
  title: string,
  overrides: Partial<PantryMatchCandidate> = {},
): PantryMatchCandidate => ({
  id: title,
  title,
  normalizedKey: normalizeProductKey(title),
  inStock: true,
  lowStock: false,
  quantity: "",
  unit: "",
  storageLocation: "Pantry",
  ...overrides,
});

describe("pantry utilities", () => {
  it("normalizes product keys consistently", () => {
    expect(normalizeProductKey("  Extra   Virgin Olive Oil ")).toBe(
      "extra virgin olive oil",
    );
  });

  it("cleans shopping list titles for restocking", () => {
    expect(cleanRestockProductTitle("2 tbsp olive oil")).toBe("Olive oil");
    expect(cleanRestockProductTitle("Milk")).toBe("Milk");
    expect(cleanRestockProductTitle("3 large eggs, beaten")).toBe(
      "Large eggs",
    );
  });

  it("formats stock quantity and unit", () => {
    expect(formatProductStockSummary({ quantity: "2", unit: "bottles" })).toBe(
      "2 bottles",
    );
    expect(formatProductStockSummary({ quantity: "3", unit: "" })).toBe("3");
    expect(formatProductStockSummary({ quantity: "", unit: "cans" })).toBe("");
  });

  it("adjusts numeric product quantities and marks out of stock at zero", () => {
    expect(adjustProductQuantity("", 1)).toEqual({
      quantity: "1",
      inStock: true,
    });
    expect(adjustProductQuantity("2", 1)).toEqual({
      quantity: "3",
      inStock: true,
    });
    expect(adjustProductQuantity("1", -1)).toEqual({
      quantity: "",
      inStock: false,
    });
    expect(adjustProductQuantity("half", 1)).toBeNull();
  });

  it("matches recipe ingredients against in-stock pantry products", () => {
    const products = [
      makeProduct("Olive Oil"),
      makeProduct("Extra-Virgin Olive Oil"),
      makeProduct("Kosher Salt"),
      makeProduct("Garlic Powder"),
      makeProduct("Egg"),
      makeProduct("Butter", { inStock: false }),
    ];

    expect(
      matchIngredientToPantry("2 tbsp extra-virgin olive oil, divided", products)
        ?.title,
    ).toBe("Extra-Virgin Olive Oil");
    expect(
      matchIngredientToPantry("1 tbsp olive oil", products)?.title,
    ).toBe("Olive Oil");
    expect(
      matchIngredientToPantry("3 large eggs", products)?.title,
    ).toBe("Egg");
    // Should not falsely match "Garlic Powder" for fresh "garlic"
    expect(
      matchIngredientToPantry("3 cloves garlic, minced", products),
    ).toBeUndefined();
    // Should not match out-of-stock products
    expect(
      matchIngredientToPantry("4 tbsp unsalted butter", products),
    ).toBeUndefined();
  });

  it("classifies expiry dates relative to today", () => {
    const now = new Date(2026, 11, 19); // Dec 19, 2026 local
    expect(getProductExpiryStatus(null, 7, now)).toBe("none");
    expect(getProductExpiryStatus("2026-12-18", 7, now)).toBe("expired");
    expect(getProductExpiryStatus("2026-12-19", 7, now)).toBe("expiringSoon");
    expect(getProductExpiryStatus("2026-12-26", 7, now)).toBe("expiringSoon");
    expect(getProductExpiryStatus("2026-12-27", 7, now)).toBe("fresh");
  });

  it("parses Markdown lists with headings, checkboxes, quantities, tags, and notes", () => {
    const md = `
# My Pantry

## Fridge
- [x] **Whole Milk** (1 gallon) #staple
- [ ] Unsalted Butter (2 sticks) — Kerrygold
- [x] Heavy Cream #low

## Produce
- Garlic (3 bulbs)
- Yellow Onions

## Spice Rack
* Kosher Salt #staple
* Black Peppercorns
`;

    const parsed = parseProductsFromMarkdown(md, { defaultInStock: true });
    expect(parsed).toHaveLength(7);

    expect(parsed[0]).toMatchObject({
      title: "Whole Milk",
      storageLocation: "Fridge",
      inStock: true,
      quantity: "1",
      unit: "gallon",
      isStaple: true,
    });
    expect(parsed[1]).toMatchObject({
      title: "Unsalted Butter",
      storageLocation: "Fridge",
      inStock: false,
      quantity: "2",
      unit: "sticks",
      notes: "Kerrygold",
    });
    expect(parsed[2]).toMatchObject({
      title: "Heavy Cream",
      storageLocation: "Fridge",
      inStock: true,
      lowStock: true,
    });
    expect(parsed[3]).toMatchObject({
      title: "Garlic",
      categoryTitle: "::produce",
      quantity: "3",
      unit: "bulbs",
    });
    expect(parsed[5]).toMatchObject({
      title: "Kosher Salt",
      storageLocation: "Spice Rack",
      isStaple: true,
    });
  });

  it("parses Markdown tables with structured columns", () => {
    const md = `
| Product | Qty | Unit | Location | Aisle | Status | Staple | Expires | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Olive Oil | 1 | bottle | Pantry | Condiments | In Stock | Yes | 2027-06-01 | Kirkland |
| Flour | 5 | lb | Pantry | Baking | Low | Yes | | King Arthur |
| Chicken Thighs | | | Freezer | Meat | Out | | | |
`;

    const parsed = parseProductsFromMarkdown(md);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      title: "Olive Oil",
      quantity: "1",
      unit: "bottle",
      storageLocation: "Pantry",
      categoryTitle: "::condiments",
      inStock: true,
      isStaple: true,
      expiresAt: "2027-06-01",
      notes: "Kirkland",
    });
    expect(parsed[1]).toMatchObject({
      title: "Flour",
      quantity: "5",
      unit: "lb",
      categoryTitle: "::baking",
      inStock: true,
      lowStock: true,
      isStaple: true,
      notes: "King Arthur",
    });
    expect(parsed[2]).toMatchObject({
      title: "Chicken Thighs",
      storageLocation: "Freezer",
      categoryTitle: "::meat",
      inStock: false,
    });
  });

  it("generates a CSV template and round-trips through parseProductsFromCsv", () => {
    const template = generateProductsCsvTemplate();
    const parsed = parseProductsFromCsv(template);

    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      title: "Olive Oil",
      quantity: "1",
      unit: "bottle",
      storageLocation: "Pantry",
      categoryTitle: "::condiments",
      inStock: true,
      lowStock: false,
      isStaple: true,
      buyOnline: false,
      store: "Costco",
      price: "$14.99",
      expiresAt: "2027-06-01",
      notes: "Extra virgin",
    });
    expect(parsed[2]).toMatchObject({
      title: "Burlap & Barrel Smoked Pimenton",
      aliases: "smoked paprika, paprika",
      packageSize: "50",
      packageUnit: "g",
      storageLocation: "Spice Rack",
      categoryTitle: "::spices",
      inStock: false,
      isStaple: true,
      frequentlyUsed: false,
      buyOnline: true,
      store: "Burlap & Barrel",
      price: "$9.99",
      productUrl: "https://www.burlapandbarrel.com/",
    });
  });

  it("handles quoted commas and round-trips serializeProductsToCsv", () => {
    const csv = serializeProductsToCsv([
      {
        title: "Beans, Heirloom Midnight",
        quantity: "2",
        unit: "lb",
        storageLocation: "Pantry",
        categoryTitle: "::grocery",
        inStock: true,
        lowStock: true,
        isStaple: true,
        buyOnline: true,
        store: "Rancho Gordo",
        price: "$7.95",
        productUrl: "https://www.ranchogordo.com/products/midnight-black-beans",
        expiresAt: new Date("2027-01-15T00:00:00.000Z"),
        notes: 'Notes with, comma and "quotes"',
      },
    ]);

    const parsed = parseProductsFromCsv(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      title: "Beans, Heirloom Midnight",
      quantity: "2",
      unit: "lb",
      storageLocation: "Pantry",
      categoryTitle: "::grocery",
      inStock: true,
      lowStock: true,
      isStaple: true,
      buyOnline: true,
      store: "Rancho Gordo",
      price: "$7.95",
      productUrl: "https://www.ranchogordo.com/products/midnight-black-beans",
      expiresAt: "2027-01-15",
      notes: 'Notes with, comma and "quotes"',
    });
  });

  it("evaluates ingredients against catalog aliases, quantities, online status, and frequentlyUsed", () => {
    const catalog: PantryMatchCandidate[] = [
      makeProduct("Rancho Gordo Midnight Black Beans", {
        aliases: "black beans, dried black beans",
        inStock: false,
        buyOnline: true,
        store: "Rancho Gordo",
        price: "$7.95",
      }),
      makeProduct("Burlap & Barrel Smoked Pimenton", {
        aliases: "smoked paprika",
        inStock: true,
        buyOnline: true,
        frequentlyUsed: false,
        quantity: "1",
        unit: "jar",
      }),
      makeProduct("Whole Milk", {
        aliases: "milk",
        inStock: true,
        frequentlyUsed: true,
        quantity: "1",
        unit: "gallon",
      }),
      makeProduct("All-Purpose Flour", {
        aliases: "flour",
        inStock: true,
        frequentlyUsed: false,
        quantity: "5",
        unit: "lb",
      }),
      makeProduct("Granulated Sugar", {
        aliases: "sugar",
        inStock: true,
        frequentlyUsed: false,
        quantity: "100",
        unit: "g",
      }),
      makeProduct("Olive Oil", {
        inStock: true,
        frequentlyUsed: false,
        quantity: "1",
        unit: "bottle",
        packageSize: "750",
        packageUnit: "ml",
      }),
      makeProduct("Kosher Salt", {
        inStock: true,
        frequentlyUsed: false,
        buyOnline: false,
        quantity: "",
        unit: "",
      }),
    ];

    // 1. Out-of-stock Buy Online matched via alias
    const beans = evaluateIngredientAgainstCatalog(
      "1 lb dried black beans",
      catalog,
    );
    expect(beans.status).toBe("buy_online");
    expect(beans.product?.title).toBe("Rancho Gordo Midnight Black Beans");
    expect(beans.recommendedChecked).toBe(true);
    expect(beans.neededAmountText).toBe("1 lb");

    // 2. Specialty online item in stock -> pantry_enough (skip, no need to prompt household check)
    const paprika = evaluateIngredientAgainstCatalog(
      "2 tsp smoked paprika",
      catalog,
    );
    expect(paprika.status).toBe("pantry_enough");
    expect(paprika.recommendedChecked).toBe(false);
    expect(paprika.neededAmountText).toBe("2 tsp");

    // 3. Frequently used household item in stock -> pantry_check prompt
    const milk = evaluateIngredientAgainstCatalog("1 cup milk", catalog);
    expect(milk.status).toBe("pantry_check");
    expect(milk.recommendedChecked).toBe(false);

    // 4. Cross volume <-> weight density math: 2 cups flour (~240g) vs 5 lb (~2268g) -> enough!
    const flour = evaluateIngredientAgainstCatalog(
      "2 cups all-purpose flour",
      catalog,
    );
    expect(flour.status).toBe("pantry_enough");
    expect(flour.recommendedChecked).toBe(false);

    // 5. Cross volume <-> weight density math: 2 cups sugar (~400g) vs 100g -> short!
    const sugar = evaluateIngredientAgainstCatalog("2 cups sugar", catalog);
    expect(sugar.status).toBe("pantry_short");
    expect(sugar.recommendedChecked).toBe(true);

    // 6. Package size math: 1 bottle (750 ml) olive oil vs 2 tbsp (~30 ml) -> enough!
    const oil = evaluateIngredientAgainstCatalog("2 tbsp olive oil", catalog);
    expect(oil.status).toBe("pantry_enough");
    expect(oil.recommendedChecked).toBe(false);

    // 7. Non-online common item with unknown quantity -> fallback check prompt
    const salt = evaluateIngredientAgainstCatalog("1 tsp kosher salt", catalog);
    expect(salt.status).toBe("pantry_check");
    expect(salt.recommendedChecked).toBe(false);
  });
});
