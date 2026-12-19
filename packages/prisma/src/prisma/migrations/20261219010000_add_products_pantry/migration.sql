-- CreateTable
CREATE TABLE "Products" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "normalizedKey" VARCHAR(255) NOT NULL,
    "categoryTitle" VARCHAR(255),
    "storageLocation" VARCHAR(255) NOT NULL DEFAULT '',
    "inStock" BOOLEAN NOT NULL DEFAULT false,
    "quantity" VARCHAR(100) NOT NULL DEFAULT '',
    "unit" VARCHAR(100) NOT NULL DEFAULT '',
    "lowStock" BOOLEAN NOT NULL DEFAULT false,
    "isStaple" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Products_userId_normalizedKey_uk" ON "Products"("userId", "normalizedKey");

-- CreateIndex
CREATE INDEX "products_user_id" ON "Products"("userId");

-- CreateIndex
CREATE INDEX "products_user_in_stock" ON "Products"("userId", "inStock");

-- CreateIndex
CREATE INDEX "products_user_storage_location" ON "Products"("userId", "storageLocation");

-- CreateIndex
CREATE INDEX "products_user_category_title" ON "Products"("userId", "categoryTitle");

-- AddForeignKey
ALTER TABLE "Products" ADD CONSTRAINT "Products_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
