-- AlterTable Products
ALTER TABLE "Products"
ADD COLUMN "aliases" TEXT NOT NULL DEFAULT '',
ADD COLUMN "packageSize" VARCHAR(64) NOT NULL DEFAULT '',
ADD COLUMN "packageUnit" VARCHAR(64) NOT NULL DEFAULT '',
ADD COLUMN "frequentlyUsed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable ShoppingListItems
ALTER TABLE "ShoppingListItems"
ADD COLUMN "productId" UUID,
ADD COLUMN "recipeNote" VARCHAR(255) NOT NULL DEFAULT '';

-- CreateIndex
CREATE INDEX "shopping_list_items_product_id" ON "ShoppingListItems"("productId");

-- AddForeignKey
ALTER TABLE "ShoppingListItems" ADD CONSTRAINT "ShoppingListItems_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
