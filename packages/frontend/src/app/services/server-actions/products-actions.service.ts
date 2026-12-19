import { Injectable, inject } from "@angular/core";
import { ErrorHandlers } from "../http-error-handler.service";
import { EventName, EventService } from "../event.service";
import {
  ActionsBase,
  RefreshableSignal,
  RouterInputs,
  RouterOutputs,
} from "./actions-base";

const PRODUCTS_CACHE_KEY = "recipesage:productsCache:v1";

type ProductList = RouterOutputs["products"]["getProducts"];

const serializeProductsCache = (products: ProductList) => {
  try {
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(products));
  } catch {
    // Ignore storage quota errors
  }
};

const readProductsCache = (): ProductList | undefined => {
  try {
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Array<
      Omit<ProductList[number], "createdAt" | "updatedAt" | "expiresAt"> & {
        createdAt: string;
        updatedAt: string;
        expiresAt: string | null;
      }
    >;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.map((item) => ({
      ...item,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.updatedAt),
      expiresAt: item.expiresAt ? new Date(item.expiresAt) : null,
    }));
  } catch {
    return undefined;
  }
};

@Injectable({
  providedIn: "root",
})
export class ProductsActionsService extends ActionsBase {
  private events = inject(EventService);

  getProducts(
    errorHandlers?: ErrorHandlers,
  ): RefreshableSignal<RouterOutputs["products"]["getProducts"]> {
    return this.executeQueryAsSignal(
      async () => {
        const products = await this.trpc.products.getProducts.query();
        serializeProductsCache(products);
        return products;
      },
      async () => readProductsCache(),
      errorHandlers,
    );
  }

  getProductsOnce(
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["getProducts"] | undefined> {
    return this.executeQuery(
      async () => {
        const products = await this.trpc.products.getProducts.query();
        serializeProductsCache(products);
        return products;
      },
      async () => readProductsCache(),
      errorHandlers,
    );
  }

  createProduct(
    input: RouterInputs["products"]["createProduct"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["createProduct"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.createProduct.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  createProducts(
    input: RouterInputs["products"]["createProducts"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["createProducts"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.createProducts.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  updateProduct(
    input: RouterInputs["products"]["updateProduct"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["updateProduct"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.updateProduct.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  deleteProduct(
    input: RouterInputs["products"]["deleteProduct"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["deleteProduct"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.deleteProduct.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  deleteProducts(
    input: RouterInputs["products"]["deleteProducts"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["deleteProducts"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.deleteProducts.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  restockFromShoppingList(
    input: RouterInputs["products"]["restockFromShoppingList"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["restockFromShoppingList"] | undefined> {
    return this.executeMutation(
      () => this.trpc.products.restockFromShoppingList.mutate(input),
      () => {
        this.events.publish(EventName.ProductsUpdated);
      },
      errorHandlers,
    );
  }

  scrapeProductsFromUrl(
    input: RouterInputs["products"]["scrapeProductsFromUrl"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["products"]["scrapeProductsFromUrl"] | undefined> {
    return this.passThrough(
      () => this.trpc.products.scrapeProductsFromUrl.mutate(input),
      errorHandlers,
    );
  }
}
