import { prisma } from "@recipesage/prisma";
import { authenticatedProcedure } from "../../trpc";
import { z } from "zod";

export const recordRecipeView = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/recipes/recordRecipeView",
      tags: ["recipes"],
      summary: "Record that the owner viewed a recipe without bumping updatedAt",
      protect: true,
    },
  })
  .input(
    z.object({
      id: z.uuid(),
    }),
  )
  .output(
    z.object({
      id: z.uuid(),
      lastViewedAt: z.date().nullable(),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    const now = new Date();
    const updatedCount = await prisma.$executeRaw`
      UPDATE "Recipes"
      SET "lastViewedAt" = ${now}
      WHERE id = ${input.id}::uuid
        AND "userId" = ${ctx.session.userId}::uuid
    `;

    return {
      id: input.id,
      lastViewedAt: updatedCount > 0 ? now : null,
    };
  });
