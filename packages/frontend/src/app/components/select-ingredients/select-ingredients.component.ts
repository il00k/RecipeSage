import {
  Component,
  Input,
  Output,
  EventEmitter,
  inject,
  ChangeDetectionStrategy,
} from "@angular/core";
import { ModalController } from "@ionic/angular";
import { TranslateService } from "@ngx-translate/core";

import {
  ScaleRecipeComponent,
  type UnitSystem,
} from "../../modals/scale-recipe/scale-recipe.component";
import { PreferencesService } from "../../services/preferences.service";
import { ServerActionsService } from "../../services/server-actions.service";
import { UtilService } from "../../services/util.service";
import type { ProductSummary } from "@recipesage/prisma";
import {
  ShoppingListPreferenceKey,
  ParsedIngredient,
  decodeBasicHtmlEntities,
  parseIngredients,
  inferIngredientsNotation,
  applyDecimalNotation,
  evaluateIngredientAgainstCatalog,
  SHOPPING_LIST_ITEMS_TITLE_LENGTH_LIMIT,
  type DecimalNotation,
  type IngredientCatalogEvaluation,
} from "@recipesage/util/shared";
import { System } from "@recipesage/unitz-ts";
import { SHARED_UI_IMPORTS } from "../../providers/shared-ui.provider";
import {
  IonItem,
  IonCheckbox,
  IonList,
  IonItemGroup,
  IonButton,
  IonIcon,
  IonBadge,
  IonToggle,
} from "@ionic/angular";
import { addIcons } from "ionicons";
import { createOutline, swapHorizontalOutline } from "ionicons/icons";
import { AlertModalComponent } from "../alert-modal/alert-modal.component";
import { TextInputComponent } from "../forms/text-input/text-input.component";
import { IngredientTextComponent } from "../ingredient-text/ingredient-text.component";

export interface SelectedShoppingIngredient {
  title: string;
  categoryTitle?: string;
  productId?: string | null;
  recipeNote?: string;
  ingredient: ParsedIngredient;
}

@Component({
  standalone: true,
  selector: "select-ingredients",
  templateUrl: "select-ingredients.component.html",
  styleUrls: ["./select-ingredients.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    AlertModalComponent,
    TextInputComponent,
    IngredientTextComponent,
    IonItem,
    IonCheckbox,
    IonList,
    IonItemGroup,
    IonButton,
    IonIcon,
    IonBadge,
    IonToggle,
  ],
})
export class SelectIngredientsComponent {
  private modalCtrl = inject(ModalController);
  private preferencesService = inject(PreferencesService);
  private serverActionsService = inject(ServerActionsService);
  private translate = inject(TranslateService);
  private utilService = inject(UtilService);

  allSelected = true;
  useCatalogProducts = true;
  ingredientBinders: { [index: number]: boolean } = {};
  scaledIngredients: ParsedIngredient[] = [];
  allProducts: ProductSummary[] = [];
  evaluationsByIndex: Record<
    number,
    IngredientCatalogEvaluation<ProductSummary> | undefined
  > = {};
  useRecipeTextOverride = new Set<number>();
  private userToggledIndices = new Set<number>();

  scale: string = "1";
  unitSystem: UnitSystem = "original";
  decimalNotationMode: DecimalNotation = ".";
  editedTextByIngredientIndex = new Map<number, string>();
  isEditIngredientModalOpen = false;
  editIngredientIndex = 0;
  editIngredientInput = "";
  titleLengthLimit = SHOPPING_LIST_ITEMS_TITLE_LENGTH_LIMIT;

  constructor() {
    addIcons({ createOutline, swapHorizontalOutline });
    void this.loadCatalogProducts();
  }

  private async loadCatalogProducts() {
    if (!this.utilService.isLoggedIn()) return;
    const products = await this.serverActionsService.products.getProductsOnce({
      0: () => {},
      401: () => {},
      500: () => {},
    });
    if (!products) return;
    this.allProducts = products;
    if (this.scaledIngredients.length > 0) {
      this.syncCatalogEvaluations(true);
    }
  }

  get hasAnyCatalogMatch(): boolean {
    return Object.values(this.evaluationsByIndex).some(
      (ev) => ev && ev.status !== "unmatched",
    );
  }

  isUsingProductTitle(i: number): boolean {
    const ev = this.evaluationsByIndex[i];
    if (!ev || !ev.product || !ev.preferProductTitle) return false;
    if (!this.useCatalogProducts) return false;
    if (this.useRecipeTextOverride.has(i)) return false;
    if (this.editedTextByIngredientIndex.has(i)) return false;
    return true;
  }

  toggleUseProductForIndex(i: number) {
    if (this.useRecipeTextOverride.has(i)) {
      this.useRecipeTextOverride.delete(i);
    } else {
      this.useRecipeTextOverride.add(i);
    }
    this.emitSelections();
  }

  onUseCatalogProductsChange() {
    this.useRecipeTextOverride.clear();
    this.emitSelections();
  }

  getBadgeColor(
    ev: IngredientCatalogEvaluation<ProductSummary>,
  ): "success" | "warning" | "danger" | "tertiary" | "primary" {
    switch (ev.status) {
      case "pantry_enough":
        return "success";
      case "pantry_check":
        return "warning";
      case "pantry_short":
        return "danger";
      case "buy_online":
        return "tertiary";
      case "in_inventory":
      default:
        return "primary";
    }
  }

  getBadgeText(ev: IngredientCatalogEvaluation<ProductSummary>): string {
    const product = ev.product;
    if (!product) return "";

    const stockDetails = [ev.haveSummary, product.storageLocation]
      .filter(Boolean)
      .join(" · ");
    const storeDetails = [product.store, product.price]
      .filter(Boolean)
      .join(" · ");

    switch (ev.status) {
      case "pantry_enough": {
        const base = this.translate.instant(
          "components.selectIngredients.inPantry",
        );
        return stockDetails ? `${base} (${stockDetails})` : base;
      }
      case "pantry_check": {
        const base = this.translate.instant(
          product.frequentlyUsed
            ? "components.selectIngredients.checkStockFrequent"
            : "components.selectIngredients.checkStock",
        );
        return stockDetails ? `${base} · ${stockDetails}` : base;
      }
      case "pantry_short": {
        const base = this.translate.instant(
          product.lowStock
            ? "components.selectIngredients.lowInPantry"
            : "components.selectIngredients.shortInPantry",
        );
        return stockDetails ? `${base} (${stockDetails})` : base;
      }
      case "buy_online": {
        const base = this.translate.instant(
          "components.selectIngredients.buyOnline",
        );
        return storeDetails ? `${base} · ${storeDetails}` : base;
      }
      case "in_inventory": {
        const base = this.translate.instant(
          "components.selectIngredients.inInventory",
        );
        return storeDetails ? `${base} · ${storeDetails}` : base;
      }
      default:
        return "";
    }
  }

  private buildSelectedItems(): SelectedShoppingIngredient[] {
    const items: SelectedShoppingIngredient[] = [];
    for (let i = 0; i < (this.scaledIngredients || []).length; i++) {
      if (!this.ingredientBinders[i]) continue;
      const ingredient = this.scaledIngredients[i];
      const ev = this.evaluationsByIndex[i];
      const product = ev?.product;

      if (this.isUsingProductTitle(i) && product) {
        const recipeNote = ev?.neededAmountText
          ? this.translate.instant("components.selectIngredients.recipeNeeds", {
              amount: ev.neededAmountText,
            })
          : "";
        items.push({
          title: product.title.slice(0, this.titleLengthLimit),
          categoryTitle: product.categoryTitle || undefined,
          productId: product.id,
          recipeNote,
          ingredient,
        });
      } else {
        items.push({
          title: ingredient.plaintextContent.slice(0, this.titleLengthLimit),
          categoryTitle: product?.categoryTitle || undefined,
          productId: product?.id ?? null,
          recipeNote: "",
          ingredient,
        });
      }
    }
    return items;
  }

  private emitSelections() {
    this.selectedIngredients = [];
    for (let i = 0; i < (this.scaledIngredients || []).length; i++) {
      if (this.ingredientBinders[i]) {
        this.selectedIngredients.push(this.scaledIngredients[i]);
      }
    }
    this.selectedIngredientsChange.emit(this.selectedIngredients);
    this.selectedItemsChange.emit(this.buildSelectedItems());
  }

  private syncCatalogEvaluations(applyRecommendations: boolean) {
    this.evaluationsByIndex = {};

    for (let i = 0; i < (this.scaledIngredients || []).length; i++) {
      const ev = evaluateIngredientAgainstCatalog(
        this.scaledIngredients[i].plaintextContent,
        this.allProducts,
      );
      this.evaluationsByIndex[i] = ev;

      if (applyRecommendations && !this.userToggledIndices.has(i)) {
        const isIgnored = this.isIngredientIgnored(this.scaledIngredients[i]);
        this.ingredientBinders[i] = !isIgnored && ev.recommendedChecked;
      }
    }

    this.emitSelections();
  }

  _ingredients!: string;
  @Input({
    required: true,
  })
  get ingredients() {
    return this._ingredients;
  }

  set ingredients(val: string) {
    this._ingredients = decodeBasicHtmlEntities(val);

    this.selectedIngredients = [];
    this.ingredientBinders = {};
    this.editedTextByIngredientIndex.clear();
    this.userToggledIndices.clear();
    this.useRecipeTextOverride.clear();

    this.applyScale(true);
  }

  selectedIngredients: ParsedIngredient[] = [];

  @Output() selectedIngredientsChange = new EventEmitter<ParsedIngredient[]>();
  @Output() selectedItemsChange = new EventEmitter<
    SelectedShoppingIngredient[]
  >();

  get scaleDisplay(): string {
    return applyDecimalNotation(this.scale, this.decimalNotationMode);
  }

  @Input()
  set initialScale(val: string) {
    this.scale = val;
    this.applyScale();
  }

  @Input()
  set initialUnitSystem(val: UnitSystem) {
    this.unitSystem = val;
    this.applyScale();
  }

  async changeScale() {
    const modal = await this.modalCtrl.create({
      component: ScaleRecipeComponent,
      componentProps: {
        scale: this.scale,
        unitSystem: this.unitSystem,
        ingredients: this.scaledIngredients ?? [],
        decimalNotationMode: this.decimalNotationMode,
      },
      cssClass: "scaleRecipeModal",
    });

    await modal.present();
    const { data } = await modal.onDidDismiss();

    if (!data) return;

    if (data.scale) {
      this.scale = data.scale;
    }
    if (data.unitSystem) {
      this.unitSystem = data.unitSystem;
    }
    this.applyScale();
  }

  isIngredientIgnored(ingredient: ParsedIngredient) {
    const ignoredIngredients = this.preferencesService.preferences[
      ShoppingListPreferenceKey.IgnoreItemTitles
    ]
      .split("\n")
      .filter((el) => el.trim())
      .map((el) => el.toLowerCase());

    const ingredientLowerCase = ingredient.originalContent.toLowerCase();
    for (const ignoredIngredient of ignoredIngredients) {
      if (ingredientLowerCase.includes(ignoredIngredient)) {
        return true;
      }
    }

    return false;
  }

  applyScale(init?: boolean) {
    this.decimalNotationMode = inferIngredientsNotation(
      this._ingredients,
      this.utilService.getCurrentLocale(),
    );
    const targetSystem =
      this.unitSystem === "metric"
        ? System.METRIC
        : this.unitSystem === "imperial"
          ? System.US
          : undefined;

    this.scaledIngredients = parseIngredients(this._ingredients, this.scale, {
      targetSystem,
      decimalNotationMode: this.decimalNotationMode,
    })
      .filter((e) => !e.isHeader)
      .map((ingredient, index) => {
        const editedText = this.editedTextByIngredientIndex.get(index);
        return editedText === undefined
          ? ingredient
          : { ...ingredient, plaintextContent: editedText };
      });

    this.syncCatalogEvaluations(!!init);
  }

  showEditIngredientInput(i: number) {
    this.editIngredientIndex = i;
    this.editIngredientInput = this.scaledIngredients[i].plaintextContent;
    this.isEditIngredientModalOpen = true;
  }

  submitEditIngredient() {
    const editedText = this.editIngredientInput.trim();
    if (!editedText) return;

    this.isEditIngredientModalOpen = false;
    const currentText =
      this.scaledIngredients[this.editIngredientIndex].plaintextContent;
    if (editedText === currentText) return;

    this.editedTextByIngredientIndex.set(this.editIngredientIndex, editedText);
    this.applyScale();
  }

  toggleIngredient(i: number) {
    this.userToggledIndices.add(i);
    this.emitSelections();
  }

  resetAll() {
    for (let i = 0; i < this.scaledIngredients.length; i++) {
      this.userToggledIndices.add(i);
      this.ingredientBinders[i] = this.allSelected;
    }
    this.emitSelections();
  }
}
