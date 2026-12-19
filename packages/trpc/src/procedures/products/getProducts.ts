import {
  prisma,
  productSummary,
  productSummarySchema,
} from "@recipesage/prisma";
import { authenticatedProcedure } from "../../trpc";
import { z } from "zod";

export const getProducts = authenticatedProcedure
  .meta({
    openapi: {
      method: "GET",
      path: "/products/getProducts",
      tags: ["products"],
      summary: "Get all of the caller's products and pantry items",
      protect: true,
    },
  })
  .output(z.array(productSummarySchema))
  .query(async ({ ctx }) => {
    return prisma.product.findMany({
      where: {
        userId: ctx.session.userId,
      },
      ...productSummary,
      orderBy: {
        title: "asc",
      },
    });
  });
