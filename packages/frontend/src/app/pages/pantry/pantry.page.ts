import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import {
  AlertController,
  ModalController,
  NavController,
  ToastController,
  IonHeader,
  IonToolbar,
  IonButtons,
  IonMenuButton,
  IonTitle,
  IonButton,
  IonIcon,
  IonContent,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonBadge,
  IonSearchbar,
  IonChip,
  IonList,
  IonListHeader,
  IonItemGroup,
  IonItem,
  IonCheckbox,
  IonFab,
  IonFabButton,
  IonSpinner,
} from "@ionic/angular";
import { TranslateService } from "@ngx-translate/core";
import { addIcons } from "ionicons";
import {
  addOutline,
  alertCircleOutline,
  basketOutline,
  cartOutline,
  checkboxOutline,
  checkmarkCircle,
  checkmarkCircleOutline,
  chevronDown,
  chevronForward,
  closeOutline,
  cloudUploadOutline,
  globeOutline,
  openOutline,
  removeOutline,
  restaurantOutline,
  star,
  trashOutline,
} from "ionicons/icons";
import type { ProductSummary, ShoppingListSummary } from "@recipesage/prisma";
import {
  adjustProductQuantity,
  formatProductPackageSummary,
  getProductExpiryStatus,
  getShoppingListCategoryI18nKey,
  isNumericProductQuantity,
  SEARCH_RECIPES_BY_INGREDIENTS_MAX_TERMS,
} from "@recipesage/util/shared";
import { SHARED_UI_IMPORTS } from "../../providers/shared-ui.provider";
import { NullStateComponent } from "../../components/null-state/null-state.component";
import { IS_NATIVE_IOS } from "../../utils/isNativeIOS";
import { LoadingService } from "../../services/loading.service";
import { ServerActionsService } from "../../services/server-actions.service";
import { RouteMap, UtilService } from "../../services/util.service";
import { EventName, EventService } from "../../services/event.service";
import {
  ProductModalPage,
  type ProductModalMode,
} from "./product-modal/product-modal.page";

type PantryTab = "on-hand" | "products";
type PantryGroupBy = "location" | "aisle" | "alpha";
type OnHandFilter = "all" | "low" | "expiring" | `loc:${string}`;
type InventoryFilter = "all" | "staples" | "online" | "out" | "low" | "in-stock";

interface ProductGroup {
  key: string;
  label: string;
  items: ProductSummary[];
}

const LAST_SHOPPING_LIST_KEY = "recipesage:pantryLastShoppingListId";

@Component({
  standalone: true,
  selector: "page-pantry",
  templateUrl: "pantry.page.html",
  styleUrls: ["pantry.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    FormsModule,
    NullStateComponent,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonBadge,
    IonSearchbar,
    IonChip,
    IonList,
    IonListHeader,
    IonItemGroup,
    IonItem,
    IonCheckbox,
    IonFab,
    IonFabButton,
    IonSpinner,
  ],
})
export class PantryPage {
  private route = inject(ActivatedRoute);
  private navCtrl = inject(NavController);
  private modalCtrl = inject(ModalController);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);
  private translate = inject(TranslateService);
  private loadingService = inject(LoadingService);
  private serverActionsService = inject(ServerActionsService);
  private utilService = inject(UtilService);
  private events = inject(EventService);

  isNativeIOS = IS_NATIVE_IOS;

  private productsQuery = this.serverActionsService.products.getProducts();
  private shoppingListsQuery =
    this.serverActionsService.shoppingLists.getShoppingLists();

  products = this.productsQuery.value;
  shoppingLists = this.shoppingListsQuery.value;

  activeTab = signal<PantryTab>("on-hand");
  searchQuery = signal("");
  onHandFilter = signal<OnHandFilter>("all");
  inventoryFilter = signal<InventoryFilter>("all");
  groupByOnHand = signal<PantryGroupBy>("location");
  groupByInventory = signal<PantryGroupBy>("aisle");

  selectMode = signal(false);
  selectedIds = signal<Set<string>>(new Set());
  collapsedGroups: Record<string, boolean> = {};

  private onProductsUpdated = () => {
    this.productsQuery.refresh();
  };

  inStockProducts = computed(() =>
    (this.products() || []).filter((p) => p.inStock),
  );

  allProductsCount = computed(() => (this.products() || []).length);
  inStockCount = computed(() => this.inStockProducts().length);
  lowStockCount = computed(
    () => this.inStockProducts().filter((p) => p.lowStock).length,
  );
  expiringCount = computed(
    () =>
      this.inStockProducts().filter((p) => {
        const status = getProductExpiryStatus(p.expiresAt);
        return status === "expired" || status === "expiringSoon";
      }).length,
  );
  staplesCount = computed(
    () => (this.products() || []).filter((p) => p.isStaple).length,
  );
  onlineCount = computed(
    () => (this.products() || []).filter((p) => p.buyOnline).length,
  );
  outOfStockCount = computed(
    () => (this.products() || []).filter((p) => !p.inStock).length,
  );

  staplesNeedingRestock = computed(() =>
    (this.products() || []).filter(
      (p) => p.isStaple && (!p.inStock || p.lowStock),
    ),
  );

  allStorageLocations = computed(() => {
    const locs = new Set<string>();
    for (const product of this.products() || []) {
      const trimmed = product.storageLocation.trim();
      if (trimmed) locs.add(trimmed);
    }
    return Array.from(locs).sort((a, b) => a.localeCompare(b));
  });

  inStockStorageLocations = computed(() => {
    const locs = new Set<string>();
    for (const product of this.inStockProducts()) {
      const trimmed = product.storageLocation.trim();
      if (trimmed) locs.add(trimmed);
    }
    return Array.from(locs).sort((a, b) => a.localeCompare(b));
  });

  currentGroupBy = computed<PantryGroupBy>(() =>
    this.activeTab() === "on-hand"
      ? this.groupByOnHand()
      : this.groupByInventory(),
  );

  filteredProducts = computed<ProductSummary[]>(() => {
    const all = this.products() || [];
    const tab = this.activeTab();
    const query = this.searchQuery().trim().toLowerCase();

    let list = tab === "on-hand" ? all.filter((p) => p.inStock) : all;

    if (tab === "on-hand") {
      const filter = this.onHandFilter();
      if (filter === "low") {
        list = list.filter((p) => p.lowStock);
      } else if (filter === "expiring") {
        list = list.filter((p) => {
          const status = getProductExpiryStatus(p.expiresAt);
          return status === "expired" || status === "expiringSoon";
        });
      } else if (filter.startsWith("loc:")) {
        const loc = filter.slice(4);
        list = list.filter((p) => p.storageLocation.trim() === loc);
      }
    } else {
      const filter = this.inventoryFilter();
      if (filter === "staples") {
        list = list.filter((p) => p.isStaple);
      } else if (filter === "online") {
        list = list.filter((p) => p.buyOnline);
      } else if (filter === "out") {
        list = list.filter((p) => !p.inStock);
      } else if (filter === "low") {
        list = list.filter((p) => p.inStock && p.lowStock);
      } else if (filter === "in-stock") {
        list = list.filter((p) => p.inStock);
      }
    }

    if (query) {
      list = list.filter((p) => {
        const aisleLabel = this.parseCategoryTitle(p.categoryTitle).toLowerCase();
        return (
          p.title.toLowerCase().includes(query) ||
          p.aliases.toLowerCase().includes(query) ||
          p.storageLocation.toLowerCase().includes(query) ||
          p.store.toLowerCase().includes(query) ||
          p.price.toLowerCase().includes(query) ||
          aisleLabel.includes(query) ||
          p.notes.toLowerCase().includes(query)
        );
      });
    }

    return [...list].sort((a, b) => a.title.localeCompare(b.title));
  });

  groupedProducts = computed<ProductGroup[]>(() => {
    const items = this.filteredProducts();
    const groupBy = this.currentGroupBy();

    if (items.length === 0) return [];

    if (groupBy === "alpha") {
      return [
        {
          key: "all",
          label: this.translate.instant("pages.pantry.groupBy.allItems"),
          items,
        },
      ];
    }

    const groupsMap = new Map<string, ProductGroup>();
    const unassignedLocationLabel = this.translate.instant(
      "pages.pantry.unassignedLocation",
    );

    for (const item of items) {
      let key: string;
      let label: string;

      if (groupBy === "location") {
        const loc = item.storageLocation.trim();
        key = loc ? `loc:${loc.toLowerCase()}` : "loc:__none__";
        label = loc || unassignedLocationLabel;
      } else {
        const cat = item.categoryTitle || "::uncategorized";
        key = `aisle:${cat}`;
        label = this.parseCategoryTitle(cat);
      }

      let group = groupsMap.get(key);
      if (!group) {
        group = { key, label, items: [] };
        groupsMap.set(key, group);
      }
      group.items.push(item);
    }

    return Array.from(groupsMap.values()).sort((a, b) => {
      if (a.key.endsWith("__none__") || a.key === "aisle:::uncategorized")
        return 1;
      if (b.key.endsWith("__none__") || b.key === "aisle:::uncategorized")
        return -1;
      return a.label.localeCompare(b.label);
    });
  });

  selectedProducts = computed(() => {
    const ids = this.selectedIds();
    return (this.products() || []).filter((p) => ids.has(p.id));
  });

  constructor() {
    addIcons({
      addOutline,
      alertCircleOutline,
      basketOutline,
      cartOutline,
      checkboxOutline,
      checkmarkCircle,
      checkmarkCircleOutline,
      chevronDown,
      chevronForward,
      closeOutline,
      cloudUploadOutline,
      globeOutline,
      openOutline,
      removeOutline,
      restaurantOutline,
      star,
      trashOutline,
    });

    const tabParam = this.route.snapshot.queryParamMap.get("tab");
    if (tabParam === "products" || tabParam === "on-hand") {
      this.activeTab.set(tabParam);
    }
  }

  ionViewWillEnter() {
    this.productsQuery.refresh();
    this.shoppingListsQuery.refresh();
    this.events.subscribe(EventName.ProductsUpdated, this.onProductsUpdated);
  }

  ionViewWillLeave() {
    this.events.unsubscribe(EventName.ProductsUpdated, this.onProductsUpdated);
  }

  onTabChange(event: CustomEvent) {
    const value = event.detail.value as PantryTab;
    if (value === "on-hand" || value === "products") {
      this.activeTab.set(value);
      this.exitSelectMode();
    }
  }

  setGroupBy(groupBy: PantryGroupBy) {
    if (this.activeTab() === "on-hand") {
      this.groupByOnHand.set(groupBy);
    } else {
      this.groupByInventory.set(groupBy);
    }
  }

  selectOnHandLocation(loc: string) {
    this.onHandFilter.set(`loc:${loc}`);
  }

  toggleGroupCollapsed(key: string) {
    this.collapsedGroups[key] = !this.collapsedGroups[key];
  }

  toggleSelectMode() {
    if (this.selectMode()) {
      this.exitSelectMode();
    } else {
      this.selectMode.set(true);
    }
  }

  exitSelectMode() {
    this.selectMode.set(false);
    this.selectedIds.set(new Set());
  }

  toggleProductSelected(id: string) {
    const next = new Set(this.selectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedIds.set(next);
  }

  isProductSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  parseCategoryTitle(categoryTitle: string | null): string {
    const i18nKey = getShoppingListCategoryI18nKey(
      categoryTitle || "::uncategorized",
    );
    if (i18nKey) return this.translate.instant(i18nKey);
    return categoryTitle || "";
  }

  formatStockSummary(product: ProductSummary): string {
    return formatProductPackageSummary(product);
  }

  canStepQuantity(product: ProductSummary): boolean {
    return isNumericProductQuantity(product.quantity);
  }

  getExpiryStatus(product: ProductSummary) {
    return getProductExpiryStatus(product.expiresAt);
  }

  formatExpiryDate(date: Date | null): string {
    if (!date) return "";
    return this.utilService.formatDate(date, { now: false });
  }

  openProductUrl(url: string, event: Event) {
    event.stopPropagation();
    const trimmed = url.trim();
    if (!trimmed) return;
    window.open(trimmed, "_blank", "noopener,noreferrer");
  }

  async openAddProductModal(initialMode: ProductModalMode = "single") {
    const modal = await this.modalCtrl.create({
      component: ProductModalPage,
      componentProps: {
        defaultInStock: this.activeTab() === "on-hand",
        initialMode,
        existingLocations: this.allStorageLocations(),
        existingProducts: this.products() || [],
      },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss();
    if (!data?.saved) return;

    await this.productsQuery.refresh();
    if (data.bulkResult) {
      const { createdCount, updatedCount } = data.bulkResult;
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.pantry.bulkAddedToast", {
          count: createdCount + updatedCount,
        }),
        duration: 3000,
      });
      toast.present();
    }
    if (data.addToShoppingListProducts?.length) {
      await this.addProductsToShoppingList(data.addToShoppingListProducts);
    }
  }

  async openEditProductModal(product: ProductSummary) {
    if (this.selectMode()) {
      this.toggleProductSelected(product.id);
      return;
    }

    const modal = await this.modalCtrl.create({
      component: ProductModalPage,
      componentProps: {
        product,
        existingLocations: this.allStorageLocations(),
      },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss();
    if (data?.saved || data?.deleted) {
      await this.productsQuery.refresh();
    }
  }

  async toggleInStock(product: ProductSummary, event?: Event) {
    event?.stopPropagation();

    const nextInStock = !product.inStock;
    const updated = await this.serverActionsService.products.updateProduct({
      id: product.id,
      inStock: nextInStock,
      lowStock: nextInStock ? false : false,
    });
    if (!updated) return;

    await this.productsQuery.refresh();

    if (!nextInStock && this.activeTab() === "on-hand") {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.pantry.markedOutOfStockToast", {
          title: product.title,
        }),
        duration: 4500,
        buttons: [
          {
            text: this.translate.instant("pages.pantry.addToShoppingListShort"),
            handler: () => {
              void this.addProductsToShoppingList([product]);
            },
          },
          {
            text: this.translate.instant("pages.shoppingList.removed.undo"),
            handler: () => {
              void this.serverActionsService.products
                .updateProduct({
                  id: product.id,
                  inStock: true,
                  quantity: product.quantity,
                  lowStock: product.lowStock,
                })
                .then(() => this.productsQuery.refresh());
            },
          },
        ],
      });
      toast.present();
    }
  }

  async stepQuantity(product: ProductSummary, delta: number, event: Event) {
    event.stopPropagation();

    const adjusted = adjustProductQuantity(product.quantity, delta);
    if (!adjusted) return;

    const updated = await this.serverActionsService.products.updateProduct({
      id: product.id,
      quantity: adjusted.quantity,
      inStock: adjusted.inStock,
      ...(adjusted.inStock ? {} : { lowStock: false }),
    });
    if (!updated) return;

    await this.productsQuery.refresh();

    if (!adjusted.inStock) {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.pantry.markedOutOfStockToast", {
          title: product.title,
        }),
        duration: 4500,
        buttons: [
          {
            text: this.translate.instant("pages.pantry.addToShoppingListShort"),
            handler: () => {
              void this.addProductsToShoppingList([product]);
            },
          },
          {
            text: this.translate.instant("pages.shoppingList.removed.undo"),
            handler: () => {
              void this.serverActionsService.products
                .updateProduct({
                  id: product.id,
                  inStock: true,
                  quantity: product.quantity,
                  lowStock: product.lowStock,
                })
                .then(() => this.productsQuery.refresh());
            },
          },
        ],
      });
      toast.present();
    }
  }

  async toggleLowStock(product: ProductSummary, event: Event) {
    event.stopPropagation();

    const updated = await this.serverActionsService.products.updateProduct({
      id: product.id,
      lowStock: !product.lowStock,
    });
    if (!updated) return;

    await this.productsQuery.refresh();
  }

  async addProductsToShoppingList(products: ProductSummary[], event?: Event) {
    event?.stopPropagation();
    if (!products.length) return;

    let lists = this.shoppingLists();
    if (!lists) {
      await this.shoppingListsQuery.refresh();
      lists = this.shoppingLists() || [];
    }

    if (lists.length === 0) {
      const alert = await this.alertCtrl.create({
        header: this.translate.instant("pages.pantry.noShoppingLists.header"),
        message: this.translate.instant("pages.pantry.noShoppingLists.message"),
        buttons: [
          {
            text: this.translate.instant("generic.cancel"),
            role: "cancel",
          },
          {
            text: this.translate.instant("pages.pantry.noShoppingLists.create"),
            handler: async () => {
              const loading = this.loadingService.start();
              const created =
                await this.serverActionsService.shoppingLists.createShoppingList(
                  {
                    title: this.translate.instant(
                      "pages.pantry.defaultShoppingListTitle",
                    ),
                    collaboratorUserIds: [],
                  },
                );
              loading.dismiss();
              if (!created) return;
              await this.shoppingListsQuery.refresh();
              await this.commitAddToShoppingList(
                products,
                created.id,
                this.translate.instant("pages.pantry.defaultShoppingListTitle"),
              );
            },
          },
        ],
      });
      await alert.present();
      return;
    }

    if (lists.length === 1) {
      await this.commitAddToShoppingList(products, lists[0].id, lists[0].title);
      return;
    }

    const lastListId = localStorage.getItem(LAST_SHOPPING_LIST_KEY);
    const defaultSelectedId = lists.some((l) => l.id === lastListId)
      ? lastListId
      : lists[0].id;

    const alert = await this.alertCtrl.create({
      header: this.translate.instant("pages.pantry.pickShoppingList.header"),
      inputs: lists.map((list: ShoppingListSummary) => ({
        type: "radio" as const,
        label: list.title,
        value: list.id,
        checked: list.id === defaultSelectedId,
      })),
      buttons: [
        {
          text: this.translate.instant("generic.cancel"),
          role: "cancel",
        },
        {
          text: this.translate.instant("pages.pantry.pickShoppingList.add"),
          handler: (selectedListId: string) => {
            const target = lists!.find((l) => l.id === selectedListId);
            if (!target) return;
            void this.commitAddToShoppingList(products, target.id, target.title);
          },
        },
      ],
    });
    await alert.present();
  }

  private async commitAddToShoppingList(
    products: ProductSummary[],
    shoppingListId: string,
    shoppingListTitle: string,
  ) {
    const loading = this.loadingService.start();
    const response =
      await this.serverActionsService.shoppingLists.createShoppingListItems({
        shoppingListId,
        items: products.map((product) => ({
          title: product.title,
          completed: false,
          recipeId: null,
          productId: product.id,
          categoryTitle: product.categoryTitle || undefined,
        })),
      });
    loading.dismiss();
    if (!response) return;

    localStorage.setItem(LAST_SHOPPING_LIST_KEY, shoppingListId);
    this.exitSelectMode();

    const toast = await this.toastCtrl.create({
      message: this.translate.instant("pages.pantry.addedToShoppingListToast", {
        count: products.length,
        title: shoppingListTitle,
      }),
      duration: 4000,
      buttons: [
        {
          text: this.translate.instant("pages.pantry.viewShoppingList"),
          handler: () => {
            this.navCtrl.navigateForward(
              RouteMap.ShoppingListPage.getPath(shoppingListId),
            );
          },
        },
      ],
    });
    toast.present();
  }

  async bulkSetInStock(inStock: boolean) {
    const items = this.selectedProducts();
    if (!items.length) return;

    const loading = this.loadingService.start();
    await Promise.all(
      items.map((item) =>
        this.serverActionsService.products.updateProduct({
          id: item.id,
          inStock,
          lowStock: false,
        }),
      ),
    );
    loading.dismiss();
    this.exitSelectMode();
    await this.productsQuery.refresh();
  }

  async bulkDeleteSelected() {
    const items = this.selectedProducts();
    if (!items.length) return;

    const alert = await this.alertCtrl.create({
      header: this.translate.instant("pages.pantry.deleteSelected.header"),
      message: this.translate.instant("pages.pantry.deleteSelected.message", {
        count: items.length,
      }),
      buttons: [
        {
          text: this.translate.instant("generic.cancel"),
          role: "cancel",
        },
        {
          text: this.translate.instant("generic.delete"),
          cssClass: "alertDanger",
          handler: async () => {
            const loading = this.loadingService.start();
            const res = await this.serverActionsService.products.deleteProducts({
              ids: items.map((item) => item.id),
            });
            loading.dismiss();
            if (!res) return;
            this.exitSelectMode();
            await this.productsQuery.refresh();
          },
        },
      ],
    });
    await alert.present();
  }

  openWhatCanICook() {
    const ingredients = this.inStockProducts()
      .slice(0, SEARCH_RECIPES_BY_INGREDIENTS_MAX_TERMS)
      .map((p) => p.title);

    if (ingredients.length === 0) {
      void this.toastCtrl
        .create({
          message: this.translate.instant("pages.pantry.whatCanICook.empty"),
          duration: 3000,
        })
        .then((toast) => toast.present());
      return;
    }

    this.navCtrl.navigateForward(RouteMap.SearchByIngredientsPage.getPath(), {
      queryParams: {
        ingredients: ingredients.join("\n"),
      },
    });
  }
}
