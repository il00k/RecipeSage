import {
  prisma,
  productSummary,
  productSummarySchema,
} from "@recipesage/prisma";
import { getShoppingListItemCategories } from "@recipesage/util/server/general";
import {
  cleanRestockProductTitle,
  normalizeProductKey,
  restockFromShoppingListInput,
} from "@recipesage/util/shared";
import { z } from "zod";
import { authenticatedProcedure } from "../../trpc";

export const restockFromShoppingList = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/restockFromShoppingList",
      tags: ["products"],
      summary: "Restock shopping list items into the user's pantry",
      protect: true,
    },
  })
  .input(restockFromShoppingListInput)
  .output(
    z.object({
      restockedCount: z.number().int(),
      createdCount: z.number().int(),
      updatedCount: z.number().int(),
      products: z.array(productSummarySchema),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    const allExisting = await prisma.product.findMany({
      where: {
        userId: ctx.session.userId,
      },
      ...productSummary,
    });
    const existingById = new Map(
      allExisting.map((product) => [product.id, product]),
    );
    const existingByKey = new Map(
      allExisting.map((product) => [product.normalizedKey, product]),
    );

    const matchedIdsToRestock = new Map<
      string,
      {
        existing: (typeof allExisting)[number];
        categoryTitle?: string | null;
      }
    >();
    const newEntriesByKey = new Map<
      string,
      {
        title: string;
        normalizedKey: string;
        categoryTitle: string | null;
      }
    >();

    for (const item of input.items) {
      const byId = item.productId ? existingById.get(item.productId) : undefined;
      if (byId) {
        if (!matchedIdsToRestock.has(byId.id)) {
          matchedIdsToRestock.set(byId.id, {
            existing: byId,
            categoryTitle: item.categoryTitle,
          });
        }
        continue;
      }

      const rawKey = normalizeProductKey(item.title);
      const cleanedTitle = cleanRestockProductTitle(item.title);
      const cleanedKey = normalizeProductKey(cleanedTitle);
      if (!rawKey && !cleanedKey) continue;

      const existing =
        existingByKey.get(rawKey) ??
        (cleanedKey ? existingByKey.get(cleanedKey) : undefined);

      if (existing) {
        if (!matchedIdsToRestock.has(existing.id)) {
          matchedIdsToRestock.set(existing.id, {
            existing,
            categoryTitle: item.categoryTitle,
          });
        }
        continue;
      }

      const finalTitle = cleanedTitle || item.title.trim();
      const finalKey = normalizeProductKey(finalTitle);
      if (!finalKey || newEntriesByKey.has(finalKey)) continue;

      newEntriesByKey.set(finalKey, {
        title: finalTitle,
        normalizedKey: finalKey,
        categoryTitle: item.categoryTitle?.trim() || null,
      });
    }

    const newEntries = Array.from(newEntriesByKey.values());
    const titlesNeedingCategory = newEntries
      .filter((entry) => !entry.categoryTitle)
      .map((entry) => entry.title);
    const autoCategories =
      titlesNeedingCategory.length > 0
        ? await getShoppingListItemCategories(titlesNeedingCategory)
        : [];

    let autoCategoryIdx = 0;
    const products = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (const { existing, categoryTitle } of matchedIdsToRestock.values()) {
      const updated = await prisma.product.update({
        where: { id: existing.id },
        data: {
          inStock: true,
          lowStock: false,
          ...(!existing.storageLocation && input.storageLocation
            ? { storageLocation: input.storageLocation }
            : {}),
          ...(!existing.categoryTitle && categoryTitle?.trim()
            ? { categoryTitle: categoryTitle.trim() }
            : {}),
        },
        ...productSummary,
      });
      products.push(updated);
      updatedCount++;
    }

    for (const entry of newEntries) {
      let categoryTitle = entry.categoryTitle;
      if (!categoryTitle) {
        const autoCategory = autoCategories[autoCategoryIdx++];
        categoryTitle = autoCategory ? `::${autoCategory}` : "::uncategorized";
      }

      const created = await prisma.product.create({
        data: {
          userId: ctx.session.userId,
          title: entry.title,
          normalizedKey: entry.normalizedKey,
          categoryTitle,
          storageLocation: input.storageLocation ?? "",
          inStock: true,
          quantity: "",
          unit: "",
          lowStock: false,
          isStaple: false,
          expiresAt: null,
          notes: "",
        },
        ...productSummary,
      });
      products.push(created);
      createdCount++;
    }

    return {
      restockedCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      products,
    };
  });
