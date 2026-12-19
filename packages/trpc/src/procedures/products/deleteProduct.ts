import { prisma } from "@recipesage/prisma";
import { deleteProductInput } from "@recipesage/util/shared";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authenticatedProcedure } from "../../trpc";

export const deleteProduct = authenticatedProcedure
  .meta({
    openapi: {
      method: "DELETE",
      path: "/products/deleteProduct",
      tags: ["products"],
      summary: "Delete a product from the user's inventory/pantry",
      protect: true,
    },
  })
  .input(deleteProductInput)
  .output(z.string())
  .mutation(async ({ ctx, input }) => {
    const existing = await prisma.product.findFirst({
      where: {
        id: input.id,
        userId: ctx.session.userId,
      },
      select: { id: true },
    });

    if (!existing) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    await prisma.product.delete({
      where: { id: existing.id },
    });

    return "Ok";
  });
