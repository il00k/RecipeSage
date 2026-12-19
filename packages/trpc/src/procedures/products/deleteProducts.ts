import { prisma } from "@recipesage/prisma";
import { deleteProductsInput } from "@recipesage/util/shared";
import { z } from "zod";
import { authenticatedProcedure } from "../../trpc";

export const deleteProducts = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/deleteProducts",
      tags: ["products"],
      summary: "Delete multiple products from the user's inventory/pantry",
      protect: true,
    },
  })
  .input(deleteProductsInput)
  .output(
    z.object({
      deletedCount: z.number().int(),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    const result = await prisma.product.deleteMany({
      where: {
        userId: ctx.session.userId,
        id: {
          in: input.ids,
        },
      },
    });

    return {
      deletedCount: result.count,
    };
  });
