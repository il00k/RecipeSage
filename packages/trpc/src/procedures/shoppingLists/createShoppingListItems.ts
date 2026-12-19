import { authenticatedProcedure } from "../../trpc";
import {
  WSBroadcastEventType,
  broadcastWSEventIgnoringErrors,
  getShoppingListItemCategories,
} from "@recipesage/util/server/general";
import { prisma } from "@recipesage/prisma";
import { TRPCError } from "@trpc/server";
import {
  ShoppingListAccessLevel,
  getAccessToShoppingList,
} from "@recipesage/util/server/db";
import { createShoppingListItemsInput } from "@recipesage/util/shared";
import { z } from "zod";

export const createShoppingListItems = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/shoppingLists/createShoppingListItems",
      tags: ["shoppingLists"],
      summary: "Create multiple shopping list items",
      protect: true,
    },
  })
  .input(createShoppingListItemsInput)
  .output(
    z.object({
      reference: z.uuid(),
    }),
  )
  .mutation(async ({ ctx, input }) => {
    const access = await getAccessToShoppingList(
      ctx.session.userId,
      input.shoppingListId,
    );

    if (access.level === ShoppingListAccessLevel.None) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message:
          "Shopping list with that id does not exist or you do not have access",
      });
    }

    const requestedProductIds = Array.from(
      new Set(
        input.items
          .map((item) => item.productId)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    );
    const ownedProductIds = new Set(
      requestedProductIds.length > 0
        ? (
            await prisma.product.findMany({
              where: {
                userId: ctx.session.userId,
                id: { in: requestedProductIds },
              },
              select: { id: true },
            })
          ).map((p) => p.id)
        : [],
    );

    const autoCategories = await getShoppingListItemCategories(
      input.items.map((el) => el.title),
    );
    const itemsWithCategoryTitles = input.items.map((item, idx) => ({
      title: item.title,
      recipeId: item.recipeId,
      productId:
        item.productId && ownedProductIds.has(item.productId)
          ? item.productId
          : null,
      recipeNote: item.recipeNote ?? "",
      completed: item.completed ?? false,
      categoryTitle: item.categoryTitle ?? `::${autoCategories[idx]}`,
      userId: ctx.session.userId,
      shoppingListId: input.shoppingListId,
    }));

    await prisma.shoppingListItem.createMany({
      data: itemsWithCategoryTitles,
    });

    const reference = input.reference ?? crypto.randomUUID();
    for (const subscriberId of access.subscriberIds) {
      broadcastWSEventIgnoringErrors(
        subscriberId,
        WSBroadcastEventType.ShoppingListUpdated,
        {
          reference,
          shoppingListId: input.shoppingListId,
        },
      );
    }

    return {
      reference,
    };
  });
