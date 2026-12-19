BEGIN;

SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Recipes"
  ADD COLUMN "course" VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN "category" VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN "isFavorite" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lastViewedAt" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "recipes_user_folder_is_favorite" ON "Recipes"("userId", "folder", "isFavorite");
CREATE INDEX "recipes_user_folder_last_viewed_at" ON "Recipes"("userId", "folder", "lastViewedAt" DESC);
CREATE INDEX "recipes_user_folder_course" ON "Recipes"("userId", "folder", "course");
CREATE INDEX "recipes_user_folder_category" ON "Recipes"("userId", "folder", "category");

-- Update FTS trigger so course and category are also indexed in full-text search
CREATE OR REPLACE FUNCTION recipes_tsv_trigger() RETURNS trigger AS $$
BEGIN
  NEW.tsv :=
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.title, ''), 255))), 'A') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.course, ''), 255))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.category, ''), 255))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.description, ''), 255))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.ingredients, ''), 3000))), 'B') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.source, ''), 255))), 'C') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.notes, ''), 3000))), 'C') ||
    setweight(to_tsvector('simple', immutable_unaccent(left(coalesce(NEW.instructions, ''), 3000))), 'C');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS recipes_tsv_update ON "Recipes";
CREATE TRIGGER recipes_tsv_update
  BEFORE INSERT OR UPDATE OF title, course, category, description, ingredients, source, notes, instructions
  ON "Recipes"
  FOR EACH ROW
  EXECUTE FUNCTION recipes_tsv_trigger();

COMMIT;
