import type { Prisma } from "../prisma/generated/client";
import { z } from "zod";

export const productSummary = {
  select: {
    id: true,
    userId: true,
    title: true,
    normalizedKey: true,
    categoryTitle: true,
    storageLocation: true,
    inStock: true,
    quantity: true,
    unit: true,
    lowStock: true,
    isStaple: true,
    buyOnline: true,
    store: true,
    price: true,
    productUrl: true,
    expiresAt: true,
    notes: true,
    createdAt: true,
    updatedAt: true,
  },
} satisfies Prisma.ProductFindFirstArgs;

export type ProductSummary = Prisma.ProductGetPayload<typeof productSummary>;

export const productSummarySchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  title: z.string(),
  normalizedKey: z.string(),
  categoryTitle: z.string().nullable(),
  storageLocation: z.string(),
  inStock: z.boolean(),
  quantity: z.string(),
  unit: z.string(),
  lowStock: z.boolean(),
  isStaple: z.boolean(),
  buyOnline: z.boolean(),
  store: z.string(),
  price: z.string(),
  productUrl: z.string(),
  expiresAt: z.date().nullable(),
  notes: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const _checkSchemaSatisfiesType = {} as z.infer<
  typeof productSummarySchema
> satisfies ProductSummary;
const _checkTypeSatisfiesSchema = {} as ProductSummary satisfies z.infer<
  typeof productSummarySchema
>;
