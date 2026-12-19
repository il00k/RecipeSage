# RecipeSage Personal Fork — Engineering Handoff

**Last Updated:** 2026-12-19  
**Fork Repository:** `https://github.com/il00k/RecipeSage` (`origin`)  
**Upstream Reference:** `https://github.com/julianpoy/RecipeSage` (`upstream` — push disabled via `no_push`)  
**Active Branch:** `master` (synced with `origin/master` and `feat/pantry-product-inventory`)  
**License:** GNU AGPL-3.0 + upstream personal-use terms ([LICENSE.md](./LICENSE.md) preserved verbatim; attribution & AGPL-3.0 §5 modification notice in [README.md](./README.md)).

---

## 1. What Was Built in This Fork

All custom work is merged cleanly onto `master` on `il00k/RecipeSage`:

### A. Recipe Organization & Grouping (`dcb38833f`)
- First-class `course`, `category`, `isFavorite`, and `lastViewedAt` fields on `Recipe` across PostgreSQL/Prisma (including FTS search), tRPC API, offline IndexedDB/MiniSearch sync, JSON-LD/TXT exports, URL clip merge, and MCP tools.
- **My Recipes** grouping bar (`All`, `Course`, `Category`, `Favorites`, `Last Viewed`, `Last Made`, `Rating`) with collapsible sections across Tiles, List, and Compact views.
- Sidebar **Favorites** and **Recents** shortcuts, plus inline Favorite/Course/Category/Rating/Last Made editing on cards & recipe pages and bulk Course/Category assignment.

### B. Unified Pantry & Product Inventory (`faf72df62`)
- Single sidebar **Pantry** page (`/pantry`) with **On Hand** and **Product Inventory** tabs backed by a shared `Products` table.
- Tracks aisle/category (auto-categorized via the configured grocery categorizer / Gemini sidecar), `quantity` & `unit` (with quick `−` / `+` numeric steppers and Undo toast when marked out), `storageLocation` (`Pantry`, `Fridge`, `Freezer`, `Spice Rack`, `Counter`, or custom), `lowStock`, `isStaple`, `expiresAt`, and `notes`.
- Search, status/location filter chips, collapsible grouping (`Location` / `Aisle` / `A–Z`), multi-select bulk actions, one-tap **"Restock low or out-of-stock staples"** banner, and **"What can I cook?"** integration with *Search by Ingredients*.
- **Markdown (`.md`) Import:** Upload, drag-and-drop, or paste Markdown with live preview (headings mapped to storage locations/aisles, bullet/task `[x]`/`[ ]` checkboxes, `(quantity unit)`, `#staple`/`#low` tags, notes, and Markdown tables).

### C. CSV Template / Export / Upload, Website Product Scraper & Buy Online (`f4aea69c9`)
- **CSV Workflow:** Downloadable `pantry-products-template.csv` (headers + sample rows), one-click **Export My Products (.csv)**, and interactive CSV upload/paste preview with per-row select & `In Stock` / `Catalog` toggles.
- **Website Product Scraper (`products.scrapeProductsFromUrl`):** 4-layer extraction pipeline:
  1. Shopify public JSON (`/collections/<handle>/products.json`, `/products/<handle>.json`, `/products.json`)
  2. JSON-LD (`schema.org/Product`, `ItemList`, `CollectionPage`)
  3. Microdata / OpenGraph (`itemtype*="schema.org/Product"`, `og:title` + `product:price:amount`)
  4. Gemini AI structured extraction fallback (`config.ai.model.webpage`)
  - Bot-challenge / CAPTCHA pages are rejected cleanly (never bypassed) with guidance to use CSV/Markdown import.
  - Supports importing all products from a page (even unbought catalog items), selecting all/specific items, marking only owned items **In Stock**, and optionally sending catalog-only items straight to a Shopping List.
- **Online Shopping Fields:** `buyOnline`, `store`, `price`, `productUrl` on `Product`.

### D. Smart Recipe → Product Matching, Quantity Comparison & List Filters (`71c60d56b`)
- Added `aliases` (comma-separated recipe match keywords), `frequentlyUsed` (prompt to check household stock), and optional `packageSize` / `packageUnit` on `Product`.
- Added nullable `productId` FK (`ON DELETE SET NULL`) and `recipeNote` (`Needs 2 tsp`) on `ShoppingListItem`.
- **Smart Ingredient Evaluation (`evaluateIngredientAgainstCatalog`):**
  - Matches recipe ingredients against the full catalog (titles + aliases) and compares needed vs. on-hand quantities (including volume↔weight density conversion via `INGREDIENT_DENSITIES` and `packageSize`/`packageUnit`).
  - 5 recommendation states in `SelectIngredientsComponent`:
    1. `pantry_enough` (Green, unchecked) — confirmed enough on hand, or stocked specialty `buyOnline` item.
    2. `pantry_check` (Amber, unchecked) — `frequentlyUsed` household items, or non-online items whose quantity can't be verified mathematically.
    3. `pantry_short` (Red, checked) — `lowStock` or mathematically short (`have < need`).
    4. `buy_online` (Purple, checked) / `in_inventory` (Blue, checked) — out-of-stock catalog products.
    5. `unmatched` — standard recipe ingredient line.
  - Defaults to adding the **catalog Product** (linking `productId` + saving `recipeNote`) with a top toggle and per-row swap button to revert to raw recipe text.
- **Shopping List Filters & Restock:** **`All` | `In-Store` | `Buy Online`** filter chips on Shopping Lists, `Online` badge + store/price + 1-click store link on rows, and exact-`productId` **Restock to Pantry** (individual item or all Completed items).

---

## 2. Custom Database Migrations

All migrations live under `packages/prisma/src/prisma/migrations/` and run automatically via `scripts/selfhost-startup.sh` (`pnpm exec prisma migrate deploy`):

1. `20261218181000_add_recipe_course_category_favorite_last_viewed` — `Recipes.course`, `category`, `isFavorite`, `lastViewedAt` + indexes + FTS trigger update.
2. `20261219010000_add_products_pantry` — Creates `"Products"` table + indexes + FK to `"Users"`.
3. `20261219050000_add_product_online_fields` — Adds `buyOnline`, `store`, `price`, `productUrl` to `"Products"`.
4. `20261219070000_add_product_matching_and_shopping_link` — Adds `aliases`, `packageSize`, `packageUnit`, `frequentlyUsed` to `"Products"`; adds `productId` FK + `recipeNote` to `"ShoppingListItems"`.

---

## 3. Key Files Map

- **Prisma & Summary Types:**
  - `packages/prisma/src/prisma/schema.prisma`
  - `packages/prisma/src/types/productSummary.ts`
  - `packages/prisma/src/types/shoppingListItemSummary.ts`
  - `packages/prisma/src/types/shoppingListSummaryWithItems.ts`
- **Shared Utilities & Unit Tests:**
  - `packages/util/shared/src/pantry.ts` (normalization, CSV template/export/import, Markdown parser, alias-aware catalog matching, unit/density quantity comparison, Zod input schemas)
  - `packages/util/shared/src/pantry.spec.ts` (11 unit tests)
  - `packages/util/shared/src/apiSchemas/createShoppingListItemsInput.ts`
- **Backend / Server / tRPC:**
  - `packages/util/server/src/general/clip/scrapeProductsFromUrl.ts` & `.spec.ts` (2 unit tests)
  - `packages/trpc/src/procedures/products/` (`productsRouter.ts`, `getProducts.ts`, `createProduct.ts`, `createProducts.ts`, `updateProduct.ts`, `deleteProduct.ts`, `deleteProducts.ts`, `restockFromShoppingList.ts`, `scrapeProductsFromUrl.ts`)
  - `packages/trpc/src/procedures/shoppingLists/createShoppingListItems.ts`
- **Frontend (Ionic / Angular):**
  - `packages/frontend/src/app/services/server-actions/products-actions.service.ts`
  - `packages/frontend/src/app/pages/pantry/pantry.page.{ts,html,scss}`
  - `packages/frontend/src/app/pages/pantry/product-modal/product-modal.page.{ts,html,scss}`
  - `packages/frontend/src/app/components/select-ingredients/select-ingredients.component.{ts,html,scss}`
  - `packages/frontend/src/app/pages/recipe-components/add-recipe-to-shopping-list-modal/add-recipe-to-shopping-list-modal.page.{ts,html}`
  - `packages/frontend/src/app/pages/shopping-list-components/new-shopping-list-item-modal/new-shopping-list-item-modal.page.{ts,html,scss}`
  - `packages/frontend/src/app/pages/shopping-list-components/shopping-list/shopping-list.page.{ts,html,scss}`
  - `packages/frontend/src/app/components/shopping-list-item/shopping-list-item.component.{ts,html,scss}`
  - `packages/frontend/src/app/components/shopping-list-group/shopping-list-group.component.{ts,html}`
  - `packages/frontend/src/app/pages/tools/search-by-ingredients/search-by-ingredients.page.{ts,html}`
  - `packages/frontend/src/assets/i18n/en-us.json`

---

## 4. Development, Testing & Build Commands

On this Linux environment (`mise` manages Node `26.14.0` and pnpm `10.33.1`):

```bash
# Regenerate & validate Prisma client after schema changes
mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec prisma generate
mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec prisma validate

# Run pantry, CSV, Markdown, quantity comparison, and scraper unit tests
mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec vitest run \
  packages/util/shared/src/pantry.spec.ts \
  packages/util/server/src/general/clip/scrapeProductsFromUrl.spec.ts

# Build shared packages & typecheck frontend
CI=true NX_NO_CLOUD=true mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec nx run prisma:build
CI=true NX_NO_CLOUD=true mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec nx run util-shared:build
CI=true NX_NO_CLOUD=true mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec nx run frontend:typecheck

# Build self-host Docker images (run from repo root)
CI=true NX_NO_CLOUD=true mise x node@26.14.0 pnpm@10.33.1 -- pnpm exec nx run frontend:build:selfhost
docker build -f packages/frontend/selfhost.Dockerfile -t recipesage-local:static packages/frontend
docker build -f production.Dockerfile -t recipesage-local:api .
```

### Deploying to Your Self-Host Stack
1. Take a pre-migration backup first (`backup.sh` in your `recipesage-selfhost` directory).
2. Point `static` and `api` in `docker-compose.yml` to `recipesage-local:static` and `recipesage-local:api`.
3. Recreate containers and restart `proxy` so Nginx picks up updated container IPs:
   ```bash
   docker compose up -d --force-recreate api static && docker compose restart proxy
   ```
4. If migrating to a new core machine/server, restore the latest backup (`recipesage.dump` + `apimedia.tar.gz`) and copy your `.env` (containing `GEMINI_API_KEY`) + `gemini-categorizer/server.mjs` + `docker-compose.yml` (do **not** commit `.env` to git).

---

## 5. Git & Upstream Sync Notes

- **Commit Author Email:** Configured locally to `10554334+il00k@users.noreply.github.com` to comply with GitHub email privacy (`GH007`). Keep using the noreply email on any new machine.
- **Upstream Push Protection:** After cloning on a new machine, keep upstream read-only:
  ```bash
  git remote add upstream https://github.com/julianpoy/RecipeSage.git
  git remote set-url --push upstream no_push
  ```
- **Upstream Status (as of 2026-12-19):** Fork is based on `dd87be91d`; `upstream/master` is 138 commits ahead (mostly routine dependency updates + new print layouts, short-lived print tokens, delayed loading spinners, typing scroll-jump fix, and mobile safe-area fixes).
  - If you merge `upstream/master` later, expect minor line-level conflict resolution in ~16 shared files (`schema.prisma`, `en-us.json`, `home.page.*`, `recipe.page.*`, `edit-recipe.page.*`, `shopping-list.page.*`, `app.component.*`, `recipes-actions.service.ts`) plus 3 upstream Prisma migrations (`add_fcm_token_unique`, `add_print_tokens`, `add_discover_moderator_shadowbanned_approval_state`). None of the custom `pantry`/`products` files collide with upstream.

---

## 6. Ideas for Future Work (Optional)

- **Auto-deduct from Pantry:** Prompt to decrement or mark items Low/Out of Stock when marking a recipe as Made.
- **Bulk Recipe-to-Pantry Audit:** Check an entire Meal Plan against Pantry & Inventory in one screen.
- **Upstream Sync:** Merge `upstream/master` into `il00k/RecipeSage:master` whenever you want the upstream print layouts, scroll-jump fix, and dependency updates.
