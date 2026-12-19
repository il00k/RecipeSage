import { describe, expect, it } from "vitest";
import {
  adjustProductQuantity,
  cleanRestockProductTitle,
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
      title: "Smoked Paprika",
      storageLocation: "Spice Rack",
      categoryTitle: "::spices",
      inStock: false,
      isStaple: true,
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
});
