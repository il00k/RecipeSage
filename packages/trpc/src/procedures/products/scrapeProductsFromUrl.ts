import {
  ProductScrapeError,
  scrapeProductsFromUrl as scrapeProductsFromUrlUtil,
} from "@recipesage/util/server/general";
import {
  scrapeProductsFromUrlInput,
  scrapeProductsFromUrlOutput,
} from "@recipesage/util/shared";
import { TRPCError } from "@trpc/server";
import { authenticatedProcedure } from "../../trpc";

export const scrapeProductsFromUrl = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/products/scrapeProductsFromUrl",
      tags: ["products"],
      summary: "Scrape purchasable products from a store webpage URL",
      protect: true,
    },
  })
  .input(scrapeProductsFromUrlInput)
  .output(scrapeProductsFromUrlOutput)
  .mutation(async ({ input }) => {
    try {
      return await scrapeProductsFromUrlUtil(input.url);
    } catch (e) {
      if (e instanceof ProductScrapeError) {
        if (e.reason === "invalid_url") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: e.message,
          });
        }
        if (e.reason === "bot_blocked") {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: e.message,
          });
        }
        if (e.reason === "no_products") {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: e.message,
          });
        }
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: e.message,
        });
      }

      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to scrape products from that website.",
      });
    }
  });
