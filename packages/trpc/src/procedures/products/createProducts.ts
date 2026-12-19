import {
  prisma,
  productSummary,
  productSummarySchema,
} from "@recipesage/prisma";
import { getShoppingListItemCategories } from "@recipesage/util/server/general";
import {
  createProductsInput,
  normalizeProductKey,
} from "@recipesage/util/shared";
import { z } from "zod";
import { authenticatedProcedure } from "../../trpc";

const parseDateOnly = (dateStr: string | null | undefined): Date | null => {
  if (!dateStr) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
};

export const createProducts = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/createProducts",
      tags: ["products"],
      summary: "Bulk create or restock products in the user's inventory/pantry",
      protect: true,
    },
  })
  .input(createProductsInput)
  .output(
    z.object({
      createdCount: z.number().int(),
      updatedCount: z.number().int(),
      products: z.array(productSummarySchema),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    // Deduplicate incoming items by normalizedKey
    const deduped = new Map<
      string,
      (typeof input.items)[number] & { normalizedKey: string }
    >();
    for (const item of input.items) {
      const normalizedKey = normalizeProductKey(item.title);
      if (!normalizedKey) continue;
      if (!deduped.has(normalizedKey)) {
        deduped.set(normalizedKey, { ...item, normalizedKey });
      }
    }

    const entries = Array.from(deduped.values());
    if (entries.length === 0) {
      return { createdCount: 0, updatedCount: 0, products: [] };
    }

    const existingProducts = await prisma.product.findMany({
      where: {
        userId: ctx.session.userId,
        normalizedKey: {
          in: entries.map((entry) => entry.normalizedKey),
        },
      },
      ...productSummary,
    });
    const existingByKey = new Map(
      existingProducts.map((product) => [product.normalizedKey, product]),
    );

    const toCreate = entries.filter(
      (entry) => !existingByKey.has(entry.normalizedKey),
    );
    const toUpdate = entries.filter((entry) =>
      existingByKey.has(entry.normalizedKey),
    );

    const titlesNeedingCategory = toCreate
      .filter((entry) => !entry.categoryTitle?.trim())
      .map((entry) => entry.title);
    const autoCategories =
      titlesNeedingCategory.length > 0
        ? await getShoppingListItemCategories(titlesNeedingCategory)
        : [];

    let autoCategoryIdx = 0;
    const results = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (const entry of toCreate) {
      let categoryTitle = entry.categoryTitle?.trim() || null;
      if (!categoryTitle) {
        const autoCategory = autoCategories[autoCategoryIdx++];
        categoryTitle = autoCategory ? `::${autoCategory}` : "::uncategorized";
      }

      const inStock = entry.inStock ?? false;
      const created = await prisma.product.create({
        data: {
          userId: ctx.session.userId,
          title: entry.title,
          normalizedKey: entry.normalizedKey,
          aliases: entry.aliases ?? "",
          categoryTitle,
          storageLocation: entry.storageLocation ?? "",
          inStock,
          quantity: entry.quantity ?? "",
          unit: entry.unit ?? "",
          packageSize: entry.packageSize ?? "",
          packageUnit: entry.packageUnit ?? "",
          lowStock: inStock ? (entry.lowStock ?? false) : false,
          isStaple: entry.isStaple ?? false,
          frequentlyUsed: entry.frequentlyUsed ?? false,
          buyOnline: entry.buyOnline ?? Boolean(entry.productUrl?.trim()),
          store: entry.store ?? "",
          price: entry.price ?? "",
          productUrl: entry.productUrl ?? "",
          expiresAt: parseDateOnly(entry.expiresAt),
          notes: entry.notes ?? "",
        },
        ...productSummary,
      });
      results.push(created);
      createdCount++;
    }

    for (const entry of toUpdate) {
      const existing = existingByKey.get(entry.normalizedKey)!;
      const updateData: Record<string, unknown> = {};

      if (entry.inStock === true) {
        if (!existing.inStock) updateData.inStock = true;
        if (entry.lowStock !== undefined) {
          if (existing.lowStock !== entry.lowStock)
            updateData.lowStock = entry.lowStock;
        } else if (existing.lowStock) {
          updateData.lowStock = false;
        }
      }
      if (entry.storageLocation && !existing.storageLocation) {
        updateData.storageLocation = entry.storageLocation;
      }
      if (entry.categoryTitle?.trim() && !existing.categoryTitle) {
        updateData.categoryTitle = entry.categoryTitle.trim();
      }
      if (entry.quantity && !existing.quantity) {
        updateData.quantity = entry.quantity;
      }
      if (entry.unit && !existing.unit) {
        updateData.unit = entry.unit;
      }
      if (entry.aliases && !existing.aliases) {
        updateData.aliases = entry.aliases;
      }
      if (entry.packageSize && !existing.packageSize) {
        updateData.packageSize = entry.packageSize;
      }
      if (entry.packageUnit && !existing.packageUnit) {
        updateData.packageUnit = entry.packageUnit;
      }
      if (entry.isStaple === true && !existing.isStaple) {
        updateData.isStaple = true;
      }
      if (entry.frequentlyUsed === true && !existing.frequentlyUsed) {
        updateData.frequentlyUsed = true;
      }
      if (entry.buyOnline === true && !existing.buyOnline) {
        updateData.buyOnline = true;
      }
      if (entry.store && !existing.store) {
        updateData.store = entry.store;
      }
      if (entry.price && !existing.price) {
        updateData.price = entry.price;
      }
      if (entry.productUrl && !existing.productUrl) {
        updateData.productUrl = entry.productUrl;
        if (!existing.buyOnline) updateData.buyOnline = true;
      }
      if (entry.expiresAt && !existing.expiresAt) {
        updateData.expiresAt = parseDateOnly(entry.expiresAt);
      }
      if (entry.notes && !existing.notes) {
        updateData.notes = entry.notes;
      }

      if (Object.keys(updateData).length > 0) {
        const updated = await prisma.product.update({
          where: { id: existing.id },
          data: updateData,
          ...productSummary,
        });
        results.push(updated);
        updatedCount++;
      } else {
        results.push(existing);
      }
    }

    return {
      createdCount,
      updatedCount,
      products: results,
    };
  });
