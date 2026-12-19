import { router } from "../../trpc";
import { getProducts } from "./getProducts";
import { createProduct } from "./createProduct";
import { createProducts } from "./createProducts";
import { updateProduct } from "./updateProduct";
import { deleteProduct } from "./deleteProduct";
import { deleteProducts } from "./deleteProducts";
import { restockFromShoppingList } from "./restockFromShoppingList";
import { scrapeProductsFromUrl } from "./scrapeProductsFromUrl";

export const productsRouter = router({
  getProducts,
  createProduct,
  createProducts,
  updateProduct,
  deleteProduct,
  deleteProducts,
  restockFromShoppingList,
  scrapeProductsFromUrl,
});
