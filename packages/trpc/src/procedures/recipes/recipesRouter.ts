import { router } from "../../trpc";
import { createRecipe } from "./createRecipe";
import { createExampleRecipes } from "./createExampleRecipes";
import { deleteAllRecipes } from "./deleteAllRecipes";
import { deleteRecipe } from "./deleteRecipe";
import { deleteRecipesByIds } from "./deleteRecipesByIds";
import { deleteRecipesByLabelIds } from "./deleteRecipesByLabelIds";
import { getAllVisibleRecipesManifest } from "./getAllVisibleRecipesManifest";
import { getSyncRecipesManifestV1 } from "./getSyncRecipesManifestV1";
import { getRecipe } from "./getRecipe";
import { getRecipeCount } from "./getRecipeCount";
import { getRecipeFacets } from "./getRecipeFacets";
import { getRecipes } from "./getRecipes";
import { getRecipesByIds } from "./getRecipesByIds";
import { getRecipesByTitle } from "./getRecipesByTitle";
import { getRecipesByUrl } from "./getRecipesByUrl";
import { getSimilarRecipes } from "./getSimilarRecipes";
import { getUniqueRecipeTitle } from "./getUniqueRecipeTitle";
import { recordRecipeView } from "./recordRecipeView";
import { searchRecipes } from "./searchRecipes";
import { searchRecipesByIngredients } from "./searchRecipesByIngredients";
import { updateRecipe } from "./updateRecipe";

export const recipesRouter = router({
  createRecipe,
  createExampleRecipes,
  getRecipe,
  getRecipeCount,
  getRecipeFacets,
  recordRecipeView,
  updateRecipe,
  deleteRecipe,
  deleteRecipesByIds,
  deleteRecipesByLabelIds,
  deleteAllRecipes,
  getRecipes,
  getRecipesByIds,
  getAllVisibleRecipesManifest,
  getSyncRecipesManifestV1,
  searchRecipes,
  searchRecipesByIngredients,
  getSimilarRecipes,
  getRecipesByTitle,
  getRecipesByUrl,
  getUniqueRecipeTitle,
});
