import {
  prisma,
  productSummary,
  productSummarySchema,
} from "@recipesage/prisma";
import {
  normalizeProductKey,
  updateProductInput,
} from "@recipesage/util/shared";
import { TRPCError } from "@trpc/server";
import { authenticatedProcedure } from "../../trpc";

const parseDateOnly = (dateStr: string | null | undefined): Date | null => {
  if (!dateStr) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
};

export const updateProduct = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/updateProduct",
      tags: ["products"],
      summary: "Update a product in the user's inventory/pantry",
      protect: true,
    },
  })
  .input(updateProductInput)
  .output(productSummarySchema)
  .mutation(async ({ ctx, input }) => {
    const existing = await prisma.product.findFirst({
      where: {
        id: input.id,
        userId: ctx.session.userId,
      },
    });

    if (!existing) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    let nextNormalizedKey: string | undefined;
    if (input.title !== undefined) {
      nextNormalizedKey = normalizeProductKey(input.title);
      if (!nextNormalizedKey) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Product title cannot be empty",
        });
      }

      if (nextNormalizedKey !== existing.normalizedKey) {
        const conflict = await prisma.product.findUnique({
          where: {
            userId_normalizedKey: {
              userId: ctx.session.userId,
              normalizedKey: nextNormalizedKey,
            },
          },
          select: { id: true },
        });
        if (conflict && conflict.id !== existing.id) {
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "Another product with this name already exists in your inventory",
          });
        }
      }
    }

    const nextInStock = input.inStock ?? existing.inStock;
    const nextLowStock =
      input.lowStock !== undefined
        ? nextInStock && input.lowStock
        : nextInStock
          ? existing.lowStock
          : false;

    return prisma.product.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined
          ? { title: input.title, normalizedKey: nextNormalizedKey }
          : {}),
        ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
        ...(input.categoryTitle !== undefined
          ? { categoryTitle: input.categoryTitle?.trim() || null }
          : {}),
        ...(input.storageLocation !== undefined
          ? { storageLocation: input.storageLocation }
          : {}),
        ...(input.inStock !== undefined ? { inStock: input.inStock } : {}),
        ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.packageSize !== undefined
          ? { packageSize: input.packageSize }
          : {}),
        ...(input.packageUnit !== undefined
          ? { packageUnit: input.packageUnit }
          : {}),
        lowStock: nextLowStock,
        ...(input.isStaple !== undefined ? { isStaple: input.isStaple } : {}),
        ...(input.frequentlyUsed !== undefined
          ? { frequentlyUsed: input.frequentlyUsed }
          : {}),
        ...(input.buyOnline !== undefined
          ? { buyOnline: input.buyOnline }
          : {}),
        ...(input.store !== undefined ? { store: input.store } : {}),
        ...(input.price !== undefined ? { price: input.price } : {}),
        ...(input.productUrl !== undefined
          ? { productUrl: input.productUrl }
          : {}),
        ...(input.expiresAt !== undefined
          ? { expiresAt: parseDateOnly(input.expiresAt) }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      ...productSummary,
    });
  });
