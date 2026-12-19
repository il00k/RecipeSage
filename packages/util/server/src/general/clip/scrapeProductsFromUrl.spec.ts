import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({
  config: {
    ai: {
      model: {
        webpage: "gemini-test",
      },
    },
  },
}));

vi.mock("../../ml/vercel", () => ({
  aiProvider: vi.fn(),
}));

vi.mock("../../ml/aiStructuredModel", () => ({
  aiStructuredModel: vi.fn(),
}));

vi.mock("../../ml/AI_REQUEST_TIMEOUT_MS", () => ({
  AI_REQUEST_TIMEOUT_MS: 30000,
}));

import { extractProductsFromHtmlStructured } from "./scrapeProductsFromUrl";

describe("extractProductsFromHtmlStructured", () => {
  it("extracts multiple products from JSON-LD ItemList", () => {
    const html = `
      <html>
        <head>
          <meta property="og:site_name" content="Rancho Gordo" />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              "itemListElement": [
                {
                  "@type": "ListItem",
                  "position": 1,
                  "item": {
                    "@type": "Product",
                    "name": "Midnight Black Beans",
                    "url": "/products/midnight-black-beans",
                    "offers": { "@type": "Offer", "price": "7.95", "priceCurrency": "USD" }
                  }
                },
                {
                  "@type": "ListItem",
                  "position": 2,
                  "item": {
                    "@type": "Product",
                    "name": "Royal Corona Beans",
                    "url": "https://www.ranchogordo.com/products/royal-corona",
                    "offers": { "@type": "Offer", "price": 8.5, "priceCurrency": "USD" }
                  }
                }
              ]
            }
          </script>
        </head>
        <body></body>
      </html>
    `;

    const result = extractProductsFromHtmlStructured(
      html,
      "https://www.ranchogordo.com/collections/beans",
    );
    expect(result.method).toBe("jsonld");
    expect(result.storeName).toBe("Rancho Gordo");
    expect(result.products).toHaveLength(2);
    expect(result.products[0]).toMatchObject({
      title: "Midnight Black Beans",
      price: "$7.95",
      store: "Rancho Gordo",
      productUrl: "https://www.ranchogordo.com/products/midnight-black-beans",
    });
    expect(result.products[1]).toMatchObject({
      title: "Royal Corona Beans",
      price: "$8.50",
    });
  });

  it("extracts products from schema.org Microdata", () => {
    const html = `
      <html>
        <head><meta property="og:site_name" content="Spice House" /></head>
        <body>
          <div itemscope itemtype="https://schema.org/Product">
            <a itemprop="url" href="/products/tellicherry-pepper">
              <span itemprop="name">Tellicherry Black Peppercorns</span>
            </a>
            <meta itemprop="priceCurrency" content="USD" />
            <span itemprop="price" content="11.49">$11.49</span>
          </div>
        </body>
      </html>
    `;

    const result = extractProductsFromHtmlStructured(
      html,
      "https://www.thespicehouse.com/collections/pepper",
    );
    expect(result.method).toBe("microdata");
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({
      title: "Tellicherry Black Peppercorns",
      price: "$11.49",
      store: "Spice House",
      productUrl: "https://www.thespicehouse.com/products/tellicherry-pepper",
    });
  });
});
