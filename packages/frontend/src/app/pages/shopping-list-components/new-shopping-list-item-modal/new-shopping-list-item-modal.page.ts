import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from "@angular/core";
import { ModalController } from "@ionic/angular";
import { TranslateService } from "@ngx-translate/core";
import { SHARED_UI_IMPORTS } from "../../../providers/shared-ui.provider";
import {
  SelectIngredientsComponent,
  type SelectedShoppingIngredient,
} from "../../../components/select-ingredients/select-ingredients.component";
import { SelectRecipeComponent } from "../../../components/select-recipe/select-recipe.component";
import { PreferencesService } from "../../../services/preferences.service";
import { ServerActionsService } from "../../../services/server-actions.service";
import { TextAreaComponent } from "../../../components/forms/text-area/text-area.component";
import type { ProductSummary, RecipeSummary } from "@recipesage/prisma";
import {
  SHOPPING_LIST_ITEMS_TITLE_LENGTH_LIMIT,
  MyRecipesIncludeFriendsOptions,
  MyRecipesPreferenceKey,
  ParsedIngredient,
  getShoppingListCategoryI18nKey,
} from "@recipesage/util/shared";
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonContent,
  IonSegment,
  IonSegmentButton,
  IonFooter,
  IonLabel,
  IonSearchbar,
  IonChip,
  IonList,
  IonItem,
  IonCheckbox,
  IonBadge,
  IonSpinner,
} from "@ionic/angular";
import { closeOutline, listOutline, star } from "ionicons/icons";
import { addIcons } from "ionicons";

type InventoryPickerFilter = "all" | "restock" | "staples" | "online";

@Component({
  standalone: true,
  selector: "page-new-shopping-list-item-modal",
  templateUrl: "new-shopping-list-item-modal.page.html",
  styleUrls: ["new-shopping-list-item-modal.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    SelectIngredientsComponent,
    SelectRecipeComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonFooter,
    IonLabel,
    IonSearchbar,
    IonChip,
    IonList,
    IonItem,
    IonCheckbox,
    IonBadge,
    IonSpinner,
    TextAreaComponent,
  ],
})
export class NewShoppingListItemModalPage {
  constructor() {
    addIcons({ closeOutline, listOutline, star });
  }

  private modalCtrl = inject(ModalController);
  private preferencesService = inject(PreferencesService);
  private serverActionsService = inject(ServerActionsService);
  private translate = inject(TranslateService);

  private productsQuery = this.serverActionsService.products.getProducts();
  products = this.productsQuery.value;

  includeAllFriends =
    this.preferencesService.preferences[
      MyRecipesPreferenceKey.IncludeFriends
    ] === MyRecipesIncludeFriendsOptions.Yes ||
    this.preferencesService.preferences[
      MyRecipesPreferenceKey.IncludeFriends
    ] === MyRecipesIncludeFriendsOptions.Search;

  inputType: "items" | "inventory" | "recipe" = "items";

  readonly titleMaxLength = SHOPPING_LIST_ITEMS_TITLE_LENGTH_LIMIT;

  itemsText = "";

  selectedRecipe: RecipeSummary | undefined;
  selectedRecipeItems: SelectedShoppingIngredient[] = [];

  inventorySearch = signal("");
  inventoryFilter = signal<InventoryPickerFilter>("all");
  selectedProductIds = signal<Set<string>>(new Set());

  filteredInventoryProducts = computed<ProductSummary[]>(() => {
    const all = this.products() || [];
    const filter = this.inventoryFilter();
    const query = this.inventorySearch().trim().toLowerCase();

    let list = all;
    if (filter === "restock") {
      list = list.filter((p) => !p.inStock || p.lowStock);
    } else if (filter === "staples") {
      list = list.filter((p) => p.isStaple);
    } else if (filter === "online") {
      list = list.filter((p) => p.buyOnline);
    }

    if (query) {
      list = list.filter((p) => {
        const aisle = this.parseCategoryTitle(p.categoryTitle).toLowerCase();
        return (
          p.title.toLowerCase().includes(query) ||
          aisle.includes(query) ||
          p.storageLocation.toLowerCase().includes(query) ||
          p.store.toLowerCase().includes(query) ||
          p.notes.toLowerCase().includes(query)
        );
      });
    }

    return [...list].sort((a, b) => a.title.localeCompare(b.title));
  });

  selectedProducts = computed<ProductSummary[]>(() => {
    const ids = this.selectedProductIds();
    return (this.products() || []).filter((p) => ids.has(p.id));
  });

  inputTypeChanged(event: any) {
    this.inputType = event.detail.value;
    if (this.inputType === "inventory") {
      this.productsQuery.refresh();
    }
  }

  toggleProduct(productId: string) {
    const next = new Set(this.selectedProductIds());
    if (next.has(productId)) next.delete(productId);
    else next.add(productId);
    this.selectedProductIds.set(next);
  }

  isProductSelected(productId: string): boolean {
    return this.selectedProductIds().has(productId);
  }

  parseCategoryTitle(categoryTitle: string | null): string {
    const i18nKey = getShoppingListCategoryI18nKey(
      categoryTitle || "::uncategorized",
    );
    if (i18nKey) return this.translate.instant(i18nKey);
    return categoryTitle || "";
  }

  parseItemTitles() {
    return this.itemsText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  isFormValid() {
    if (
      this.inputType === "recipe" &&
      this.selectedRecipe &&
      this.selectedRecipe.id
    ) {
      return this.selectedRecipeItems.length > 0;
    }
    if (this.inputType === "inventory") {
      return this.selectedProducts().length > 0;
    }
    if (this.inputType === "items") {
      return this.parseItemTitles().length > 0;
    }
    return false;
  }

  save() {
    let items: {
      title: string;
      completed: boolean;
      recipeId: string | null;
      productId?: string | null;
      recipeNote?: string;
      categoryTitle?: string;
    }[];

    if (this.inputType === "recipe") {
      if (!this.selectedRecipe) return;

      items = this.selectedRecipeItems.map((entry) => ({
        title: entry.title.slice(0, this.titleMaxLength),
        completed: false,
        recipeId: this.selectedRecipe?.id || null,
        productId: entry.productId ?? null,
        recipeNote: entry.recipeNote || undefined,
        categoryTitle: entry.categoryTitle || undefined,
      }));
    } else if (this.inputType === "inventory") {
      items = this.selectedProducts().map((product) => ({
        title: product.title.slice(0, this.titleMaxLength),
        completed: false,
        recipeId: null,
        productId: product.id,
        categoryTitle: product.categoryTitle || undefined,
      }));
    } else {
      items = this.parseItemTitles().map((title) => ({
        title: title.slice(0, this.titleMaxLength),
        completed: false,
        recipeId: null,
      }));
    }

    this.modalCtrl.dismiss({
      items,
    });
  }

  cancel() {
    this.modalCtrl.dismiss();
  }
}
