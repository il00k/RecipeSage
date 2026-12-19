import { prisma } from "@recipesage/prisma";
import { publicProcedure } from "../../trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
  getFriendshipIds,
  getRecipeConstraintsWhere,
} from "@recipesage/util/server/db";

export const getRecipeFacets = publicProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/recipes/getRecipeFacets",
      tags: ["recipes"],
      summary: "List distinct non-empty courses and categories for visible recipes",
      protect: false,
    },
  })
  .input(
    z
      .object({
        userIds: z.array(z.uuid()).optional(),
        folder: z.enum(["main", "inbox"]).optional(),
        includeAllFriends: z.boolean().optional(),
      })
      .optional(),
  )
  .output(
    z.object({
      courses: z.array(z.string()),
      categories: z.array(z.string()),
    }),
  )
  .query(async ({ ctx, input }) => {
    const userIds: string[] = [];
    if (input?.userIds) userIds.push(...input.userIds);
    else if (ctx.session) userIds.push(ctx.session.userId);
    else
      throw new TRPCError({
        message: "Must pass userIds or be logged in",
        code: "UNAUTHORIZED",
      });

    let friendIds: Set<string> | undefined;
    if (ctx.session?.userId) {
      const friendships = await getFriendshipIds(ctx.session.userId);
      friendIds = new Set(friendships.friends);
      if (input?.includeAllFriends) {
        userIds.push(...friendships.friends);
      }
    }

    const where = await getRecipeConstraintsWhere({
      sessionUserId: ctx.session?.userId,
      userIds,
      friendIds,
      folder: input?.folder ?? "main",
    });

    if (!where) return { courses: [], categories: [] };

    const [courseRows, categoryRows] = await Promise.all([
      prisma.recipe.findMany({
        where: {
          AND: [where, { course: { not: "" } }],
        },
        select: { course: true },
        distinct: ["course"],
        orderBy: { course: "asc" },
      }),
      prisma.recipe.findMany({
        where: {
          AND: [where, { category: { not: "" } }],
        },
        select: { category: true },
        distinct: ["category"],
        orderBy: { category: "asc" },
      }),
    ]);

    return {
      courses: courseRows
        .map((r) => r.course.trim())
        .filter((v): v is string => v.length > 0),
      categories: categoryRows
        .map((r) => r.category.trim())
        .filter((v): v is string => v.length > 0),
    };
  });
