import {
  prisma,
  productSummary,
  productSummarySchema,
} from "@recipesage/prisma";
import { getShoppingListItemCategories } from "@recipesage/util/server/general";
import {
  createProductInput,
  normalizeProductKey,
} from "@recipesage/util/shared";
import { TRPCError } from "@trpc/server";
import { authenticatedProcedure } from "../../trpc";

const parseDateOnly = (dateStr: string | null | undefined): Date | null => {
  if (!dateStr) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
};

export const createProduct = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/createProduct",
      tags: ["products"],
      summary: "Create a product in the user's inventory/pantry",
      protect: true,
    },
  })
  .input(createProductInput)
  .output(productSummarySchema)
  .mutation(async ({ ctx, input }) => {
    const normalizedKey = normalizeProductKey(input.title);
    if (!normalizedKey) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Product title cannot be empty",
      });
    }

    const existing = await prisma.product.findUnique({
      where: {
        userId_normalizedKey: {
          userId: ctx.session.userId,
          normalizedKey,
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "A product with this name already exists in your inventory",
      });
    }

    let categoryTitle = input.categoryTitle?.trim() || null;
    if (!categoryTitle) {
      const [autoCategory] = await getShoppingListItemCategories([input.title]);
      categoryTitle = autoCategory ? `::${autoCategory}` : "::uncategorized";
    }

    const inStock = input.inStock ?? false;

    return prisma.product.create({
      data: {
        userId: ctx.session.userId,
        title: input.title,
        normalizedKey,
        aliases: input.aliases ?? "",
        categoryTitle,
        storageLocation: input.storageLocation ?? "",
        inStock,
        quantity: input.quantity ?? "",
        unit: input.unit ?? "",
        packageSize: input.packageSize ?? "",
        packageUnit: input.packageUnit ?? "",
        lowStock: inStock ? (input.lowStock ?? false) : false,
        isStaple: input.isStaple ?? false,
        frequentlyUsed: input.frequentlyUsed ?? false,
        buyOnline: input.buyOnline ?? Boolean(input.productUrl?.trim()),
        store: input.store ?? "",
        price: input.price ?? "",
        productUrl: input.productUrl ?? "",
        expiresAt: parseDateOnly(input.expiresAt),
        notes: input.notes ?? "",
      },
      ...productSummary,
    });
  });
