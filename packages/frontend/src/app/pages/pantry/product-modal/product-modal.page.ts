import {
  Component,
  Input,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  AlertController,
  ModalController,
  ToastController,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonContent,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonList,
  IonItem,
  IonToggle,
  IonSelect,
  IonSelectOption,
  IonChip,
  IonBadge,
  IonCheckbox,
  IonSearchbar,
  IonSpinner,
  IonFooter,
} from "@ionic/angular";
import { TranslateService } from "@ngx-translate/core";
import { addIcons } from "ionicons";
import {
  checkmarkOutline,
  closeOutline,
  cloudUploadOutline,
  documentTextOutline,
  downloadOutline,
  globeOutline,
  openOutline,
  star,
  trashOutline,
} from "ionicons/icons";
import type { ProductSummary } from "@recipesage/prisma";
import {
  DEFAULT_STORAGE_LOCATIONS,
  PRODUCT_ALIASES_LENGTH_LIMIT,
  PRODUCT_NOTES_LENGTH_LIMIT,
  PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT,
  PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT,
  PRODUCT_PRICE_LENGTH_LIMIT,
  PRODUCT_QUANTITY_LENGTH_LIMIT,
  PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT,
  PRODUCT_STORE_LENGTH_LIMIT,
  PRODUCT_TITLE_LENGTH_LIMIT,
  PRODUCT_UNIT_LENGTH_LIMIT,
  PRODUCT_URL_LENGTH_LIMIT,
  SHOPPING_LIST_CATEGORY_I18N,
  formatProductStockSummary,
  generateProductsCsvTemplate,
  getShoppingListCategoryI18nKey,
  parseProductsFromCsv,
  parseProductsFromMarkdown,
  serializeProductsToCsv,
  type MarkdownHeadingMode,
  type ParsedMarkdownProduct,
  type ScrapedProduct,
} from "@recipesage/util/shared";
import { SHARED_UI_IMPORTS } from "../../../providers/shared-ui.provider";
import { TextInputComponent } from "../../../components/forms/text-input/text-input.component";
import { TextAreaComponent } from "../../../components/forms/text-area/text-area.component";
import { LoadingService } from "../../../services/loading.service";
import { ServerActionsService } from "../../../services/server-actions.service";

const AUTO_CATEGORY_VALUE = "__auto__";
const MAX_UPLOAD_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB

export type ProductModalMode = "single" | "csv" | "markdown" | "web";

interface SelectableImportedItem {
  selected: boolean;
  inStock: boolean;
  item: ParsedMarkdownProduct;
}

interface SelectableScrapedItem {
  selected: boolean;
  inStock: boolean;
  product: ScrapedProduct;
}

const formatDateForInput = (date: Date | string | null | undefined): string => {
  if (!date) return "";
  if (typeof date === "string") {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(date);
    return match ? match[1] : "";
  }
  if (Number.isNaN(date.getTime())) return "";
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const triggerBrowserDownload = (
  filename: string,
  content: string,
  mimeType = "text/csv;charset=utf-8;",
) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

@Component({
  standalone: true,
  selector: "page-product-modal",
  templateUrl: "product-modal.page.html",
  styleUrls: ["product-modal.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    FormsModule,
    TextInputComponent,
    TextAreaComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonList,
    IonItem,
    IonToggle,
    IonSelect,
    IonSelectOption,
    IonChip,
    IonBadge,
    IonCheckbox,
    IonSearchbar,
    IonSpinner,
    IonFooter,
  ],
})
export class ProductModalPage implements OnInit {
  private modalCtrl = inject(ModalController);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);
  private translate = inject(TranslateService);
  private loadingService = inject(LoadingService);
  private serverActionsService = inject(ServerActionsService);

  @Input() product?: ProductSummary;
  @Input() defaultInStock = true;
  @Input() initialMode: ProductModalMode = "single";
  @Input() existingLocations: string[] = [];
  @Input() existingProducts: ProductSummary[] = [];

  mode: ProductModalMode = "single";

  readonly titleMaxLength = PRODUCT_TITLE_LENGTH_LIMIT;
  readonly aliasesMaxLength = PRODUCT_ALIASES_LENGTH_LIMIT;
  readonly quantityMaxLength = PRODUCT_QUANTITY_LENGTH_LIMIT;
  readonly unitMaxLength = PRODUCT_UNIT_LENGTH_LIMIT;
  readonly packageSizeMaxLength = PRODUCT_PACKAGE_SIZE_LENGTH_LIMIT;
  readonly packageUnitMaxLength = PRODUCT_PACKAGE_UNIT_LENGTH_LIMIT;
  readonly storageLocationMaxLength = PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT;
  readonly storeMaxLength = PRODUCT_STORE_LENGTH_LIMIT;
  readonly priceMaxLength = PRODUCT_PRICE_LENGTH_LIMIT;
  readonly urlMaxLength = PRODUCT_URL_LENGTH_LIMIT;
  readonly notesMaxLength = PRODUCT_NOTES_LENGTH_LIMIT;
  readonly autoCategoryValue = AUTO_CATEGORY_VALUE;

  // Single product fields
  title = "";
  aliases = "";
  inStock = true;
  quantity = "";
  unit = "";
  packageSize = "";
  packageUnit = "";
  storageLocation = "";
  categoryValue = AUTO_CATEGORY_VALUE;
  lowStock = false;
  isStaple = false;
  frequentlyUsed = false;
  buyOnline = false;
  store = "";
  price = "";
  productUrl = "";
  expiresAt = "";
  notes = "";

  // CSV import fields
  csvFileName = "";
  csvText = "";
  csvDefaultInStock = true;
  csvDefaultBuyOnline = false;
  csvStorageLocation = "";
  csvDragActive = false;
  parsedCsvRows: SelectableImportedItem[] = [];

  // Markdown import fields
  markdownFileName = "";
  markdownText = "";
  markdownInStock = true;
  markdownIsStaple = false;
  markdownStorageLocation = "";
  markdownHeadingMode: MarkdownHeadingMode = "auto";
  markdownDragActive = false;
  parsedMarkdownProducts: ParsedMarkdownProduct[] = [];

  // Website scrape fields
  webUrl = "";
  webScraping = false;
  webError = "";
  webStoreName = "";
  webMethod = "";
  webSearchQuery = "";
  webMarkBuyOnline = true;
  webStorageLocation = "";
  webAlsoAddToShoppingList = false;
  scrapedItems: SelectableScrapedItem[] = [];

  categoryOptions: { value: string; label: string }[] = [];
  locationSuggestions: string[] = [];

  constructor() {
    addIcons({
      checkmarkOutline,
      closeOutline,
      cloudUploadOutline,
      documentTextOutline,
      downloadOutline,
      globeOutline,
      openOutline,
      star,
      trashOutline,
    });
  }

  ngOnInit() {
    this.mode = this.product ? "single" : this.initialMode;

    const locationSet = new Set<string>(DEFAULT_STORAGE_LOCATIONS);
    for (const loc of this.existingLocations) {
      const trimmed = loc.trim();
      if (trimmed) locationSet.add(trimmed);
    }
    this.locationSuggestions = Array.from(locationSet);

    this.categoryOptions = Object.entries(SHOPPING_LIST_CATEGORY_I18N).map(
      ([key, i18nKey]) => ({
        value: `::${key}`,
        label: this.translate.instant(i18nKey),
      }),
    );

    if (this.product) {
      this.title = this.product.title;
      this.aliases = this.product.aliases;
      this.inStock = this.product.inStock;
      this.quantity = this.product.quantity;
      this.unit = this.product.unit;
      this.packageSize = this.product.packageSize;
      this.packageUnit = this.product.packageUnit;
      this.storageLocation = this.product.storageLocation;
      this.lowStock = this.product.lowStock;
      this.isStaple = this.product.isStaple;
      this.frequentlyUsed = this.product.frequentlyUsed;
      this.buyOnline = this.product.buyOnline;
      this.store = this.product.store;
      this.price = this.product.price;
      this.productUrl = this.product.productUrl;
      this.expiresAt = formatDateForInput(this.product.expiresAt);
      this.notes = this.product.notes;

      if (this.product.categoryTitle) {
        const hasOption = this.categoryOptions.some(
          (opt) => opt.value === this.product!.categoryTitle,
        );
        if (!hasOption) {
          this.categoryOptions = [
            {
              value: this.product.categoryTitle,
              label: this.product.categoryTitle,
            },
            ...this.categoryOptions,
          ];
        }
        this.categoryValue = this.product.categoryTitle;
      } else {
        this.categoryValue = "::uncategorized";
      }
    } else {
      this.inStock = this.defaultInStock;
      this.csvDefaultInStock = this.defaultInStock;
      this.markdownInStock = this.defaultInStock;
      this.storageLocation = this.defaultInStock ? "Pantry" : "";
      this.csvStorageLocation = this.defaultInStock ? "Pantry" : "";
      this.markdownStorageLocation = this.defaultInStock ? "Pantry" : "";
    }
  }

  get isEditMode(): boolean {
    return !!this.product;
  }

  // ---- CSV helpers ----

  downloadCsvTemplate() {
    const csv = generateProductsCsvTemplate();
    triggerBrowserDownload("pantry-products-template.csv", csv);
  }

  exportCurrentProductsCsv() {
    if (!this.existingProducts.length) return;
    const csv = serializeProductsToCsv(this.existingProducts);
    triggerBrowserDownload("pantry-products-export.csv", csv);
  }

  reparseCsv() {
    if (!this.csvText.trim()) {
      this.parsedCsvRows = [];
      return;
    }
    const parsed = parseProductsFromCsv(this.csvText, {
      defaultInStock: this.csvDefaultInStock,
      defaultBuyOnline: this.csvDefaultBuyOnline,
      defaultStorageLocation: this.csvStorageLocation,
    });
    this.parsedCsvRows = parsed.map((item) => ({
      selected: true,
      inStock: item.inStock,
      item,
    }));
  }

  get selectedCsvRows(): SelectableImportedItem[] {
    return this.parsedCsvRows.filter((row) => row.selected);
  }

  setAllCsvSelected(selected: boolean) {
    for (const row of this.parsedCsvRows) row.selected = selected;
  }

  setAllCsvInStock(inStock: boolean) {
    for (const row of this.parsedCsvRows) {
      if (row.selected) row.inStock = inStock;
    }
  }

  async onCsvFileSelected(event: Event) {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (input) input.value = "";
    if (!file) return;
    await this.loadCsvFile(file);
  }

  onCsvDragOver(event: DragEvent) {
    event.preventDefault();
    this.csvDragActive = true;
  }

  onCsvDragLeave(event: DragEvent) {
    event.preventDefault();
    this.csvDragActive = false;
  }

  async onCsvDrop(event: DragEvent) {
    event.preventDefault();
    this.csvDragActive = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    await this.loadCsvFile(file);
  }

  private async loadCsvFile(file: File) {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.productModal.markdown.tooLarge"),
        duration: 4000,
      });
      toast.present();
      return;
    }
    try {
      this.csvText = await file.text();
      this.csvFileName = file.name;
      this.reparseCsv();
    } catch {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.productModal.markdown.readError"),
        duration: 4000,
      });
      toast.present();
    }
  }

  clearCsvFile() {
    this.csvFileName = "";
    this.csvText = "";
    this.parsedCsvRows = [];
  }

  // ---- Markdown helpers ----

  reparseMarkdown() {
    if (!this.markdownText.trim()) {
      this.parsedMarkdownProducts = [];
      return;
    }
    this.parsedMarkdownProducts = parseProductsFromMarkdown(this.markdownText, {
      defaultInStock: this.markdownInStock,
      defaultIsStaple: this.markdownIsStaple,
      defaultStorageLocation: this.markdownStorageLocation,
      headingMode: this.markdownHeadingMode,
    });
  }

  async onMarkdownFileSelected(event: Event) {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (input) input.value = "";
    if (!file) return;
    await this.loadMarkdownFile(file);
  }

  onMarkdownDragOver(event: DragEvent) {
    event.preventDefault();
    this.markdownDragActive = true;
  }

  onMarkdownDragLeave(event: DragEvent) {
    event.preventDefault();
    this.markdownDragActive = false;
  }

  async onMarkdownDrop(event: DragEvent) {
    event.preventDefault();
    this.markdownDragActive = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    await this.loadMarkdownFile(file);
  }

  private async loadMarkdownFile(file: File) {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.productModal.markdown.tooLarge"),
        duration: 4000,
      });
      toast.present();
      return;
    }

    try {
      this.markdownText = await file.text();
      this.markdownFileName = file.name;
      this.reparseMarkdown();
    } catch {
      const toast = await this.toastCtrl.create({
        message: this.translate.instant("pages.productModal.markdown.readError"),
        duration: 4000,
      });
      toast.present();
    }
  }

  clearMarkdownFile() {
    this.markdownFileName = "";
    this.markdownText = "";
    this.parsedMarkdownProducts = [];
  }

  // ---- Website scrape helpers ----

  async fetchProductsFromWeb() {
    const trimmedUrl = this.webUrl.trim();
    if (!trimmedUrl || this.webScraping) return;

    this.webScraping = true;
    this.webError = "";
    this.scrapedItems = [];
    this.webStoreName = "";
    this.webMethod = "";

    const response = await this.serverActionsService.products.scrapeProductsFromUrl(
      { url: trimmedUrl },
      {
        "*": (err: unknown) => {
          const message =
            err instanceof Error && err.message
              ? err.message
              : this.translate.instant("pages.productModal.web.genericError");
          this.webError = message;
        },
      },
    );

    this.webScraping = false;
    if (!response) return;

    this.webStoreName = response.storeName;
    this.webMethod = response.method;
    this.scrapedItems = response.products.map((product) => ({
      selected: true,
      inStock: false,
      product,
    }));
  }

  get filteredScrapedItems(): SelectableScrapedItem[] {
    const query = this.webSearchQuery.trim().toLowerCase();
    if (!query) return this.scrapedItems;
    return this.scrapedItems.filter(
      (entry) =>
        entry.product.title.toLowerCase().includes(query) ||
        entry.product.notes.toLowerCase().includes(query) ||
        entry.product.price.toLowerCase().includes(query),
    );
  }

  get selectedScrapedItems(): SelectableScrapedItem[] {
    return this.scrapedItems.filter((entry) => entry.selected);
  }

  get selectedScrapedOnHandCount(): number {
    return this.scrapedItems.filter((entry) => entry.selected && entry.inStock)
      .length;
  }

  setAllScrapedSelected(selected: boolean) {
    for (const entry of this.filteredScrapedItems) {
      entry.selected = selected;
    }
  }

  setSelectedScrapedInStock(inStock: boolean) {
    for (const entry of this.filteredScrapedItems) {
      if (entry.selected) entry.inStock = inStock;
    }
  }

  openExternalUrl(url: string, event?: Event) {
    event?.stopPropagation();
    const trimmed = url.trim();
    if (!trimmed) return;
    window.open(trimmed, "_blank", "noopener,noreferrer");
  }

  // ---- Shared UI helpers ----

  formatPreviewStock(item: ParsedMarkdownProduct): string {
    return formatProductStockSummary(item);
  }

  parseCategoryLabel(categoryTitle?: string): string {
    if (!categoryTitle) return "";
    const i18nKey = getShoppingListCategoryI18nKey(categoryTitle);
    if (i18nKey) return this.translate.instant(i18nKey);
    return categoryTitle;
  }

  isFormValid(): boolean {
    if (this.mode === "csv") {
      return this.selectedCsvRows.length > 0;
    }
    if (this.mode === "markdown") {
      return this.parsedMarkdownProducts.length > 0;
    }
    if (this.mode === "web") {
      return this.selectedScrapedItems.length > 0;
    }
    return this.title.trim().length > 0;
  }

  selectLocation(location: string) {
    if (this.mode === "csv") {
      this.csvStorageLocation =
        this.csvStorageLocation === location ? "" : location;
      this.reparseCsv();
    } else if (this.mode === "markdown") {
      this.markdownStorageLocation =
        this.markdownStorageLocation === location ? "" : location;
      this.reparseMarkdown();
    } else if (this.mode === "web") {
      this.webStorageLocation =
        this.webStorageLocation === location ? "" : location;
    } else {
      this.storageLocation = this.storageLocation === location ? "" : location;
    }
  }

  clearExpiresAt() {
    this.expiresAt = "";
  }

  onProductUrlChange() {
    if (this.productUrl.trim() && !this.buyOnline) {
      this.buyOnline = true;
    }
  }

  async save() {
    if (!this.isFormValid()) return;

    const loading = this.loadingService.start();

    if (this.mode === "csv") {
      const selected = this.selectedCsvRows.slice(0, 1000);
      const response = await this.serverActionsService.products.createProducts({
        items: selected.map(({ item, inStock }) => ({
          title: item.title,
          aliases: item.aliases ?? "",
          categoryTitle: item.categoryTitle,
          storageLocation: item.storageLocation,
          inStock,
          quantity: item.quantity,
          unit: item.unit,
          packageSize: item.packageSize ?? "",
          packageUnit: item.packageUnit ?? "",
          lowStock: inStock ? item.lowStock : false,
          isStaple: item.isStaple,
          frequentlyUsed: item.frequentlyUsed ?? false,
          buyOnline: item.buyOnline ?? this.csvDefaultBuyOnline,
          store: item.store ?? "",
          price: item.price ?? "",
          productUrl: item.productUrl ?? "",
          expiresAt: item.expiresAt ?? null,
          notes: item.notes,
        })),
      });
      loading.dismiss();
      if (!response) return;

      this.modalCtrl.dismiss({
        saved: true,
        bulkResult: response,
      });
      return;
    }

    if (this.mode === "markdown") {
      const itemsToImport = this.parsedMarkdownProducts.slice(0, 1000);
      const response = await this.serverActionsService.products.createProducts({
        items: itemsToImport.map((item) => ({
          title: item.title,
          categoryTitle: item.categoryTitle,
          storageLocation: item.storageLocation,
          inStock: item.inStock,
          quantity: item.quantity,
          unit: item.unit,
          lowStock: item.lowStock,
          isStaple: item.isStaple,
          buyOnline: item.buyOnline ?? false,
          store: item.store ?? "",
          price: item.price ?? "",
          productUrl: item.productUrl ?? "",
          expiresAt: item.expiresAt ?? null,
          notes: item.notes,
        })),
      });
      loading.dismiss();
      if (!response) return;

      this.modalCtrl.dismiss({
        saved: true,
        bulkResult: response,
      });
      return;
    }

    if (this.mode === "web") {
      const selected = this.selectedScrapedItems.slice(0, 1000);
      const response = await this.serverActionsService.products.createProducts({
        items: selected.map(({ product, inStock }) => ({
          title: product.title,
          categoryTitle: product.categoryTitle ?? undefined,
          storageLocation: this.webStorageLocation.trim(),
          inStock,
          quantity: "",
          unit: product.unit,
          lowStock: false,
          isStaple: false,
          buyOnline: this.webMarkBuyOnline,
          store: product.store || this.webStoreName,
          price: product.price,
          productUrl: product.productUrl,
          expiresAt: null,
          notes: product.notes,
        })),
      });
      loading.dismiss();
      if (!response) return;

      this.modalCtrl.dismiss({
        saved: true,
        bulkResult: response,
        addToShoppingListProducts: this.webAlsoAddToShoppingList
          ? response.products.filter((p) => !p.inStock)
          : undefined,
      });
      return;
    }

    const trimmedTitle = this.title.trim();
    const categoryTitle =
      this.categoryValue === AUTO_CATEGORY_VALUE
        ? undefined
        : this.categoryValue;
    const expiresAtValue = this.expiresAt.trim() ? this.expiresAt.trim() : null;

    if (this.product) {
      const updated = await this.serverActionsService.products.updateProduct(
        {
          id: this.product.id,
          title: trimmedTitle,
          aliases: this.aliases.trim(),
          categoryTitle: categoryTitle ?? null,
          storageLocation: this.storageLocation.trim(),
          inStock: this.inStock,
          quantity: this.quantity.trim(),
          unit: this.unit.trim(),
          packageSize: this.packageSize.trim(),
          packageUnit: this.packageUnit.trim(),
          lowStock: this.inStock ? this.lowStock : false,
          isStaple: this.isStaple,
          frequentlyUsed: this.frequentlyUsed,
          buyOnline: this.buyOnline,
          store: this.store.trim(),
          price: this.price.trim(),
          productUrl: this.productUrl.trim(),
          expiresAt: expiresAtValue,
          notes: this.notes.trim(),
        },
        {
          409: async () => {
            const toast = await this.toastCtrl.create({
              message: this.translate.instant("pages.productModal.duplicate"),
              duration: 4000,
            });
            toast.present();
          },
        },
      );
      loading.dismiss();
      if (!updated) return;

      this.modalCtrl.dismiss({
        saved: true,
        product: updated,
      });
      return;
    }

    const created = await this.serverActionsService.products.createProduct(
      {
        title: trimmedTitle,
        aliases: this.aliases.trim(),
        categoryTitle,
        storageLocation: this.storageLocation.trim(),
        inStock: this.inStock,
        quantity: this.quantity.trim(),
        unit: this.unit.trim(),
        packageSize: this.packageSize.trim(),
        packageUnit: this.packageUnit.trim(),
        lowStock: this.inStock ? this.lowStock : false,
        isStaple: this.isStaple,
        frequentlyUsed: this.frequentlyUsed,
        buyOnline: this.buyOnline,
        store: this.store.trim(),
        price: this.price.trim(),
        productUrl: this.productUrl.trim(),
        expiresAt: expiresAtValue,
        notes: this.notes.trim(),
      },
      {
        409: async () => {
          const toast = await this.toastCtrl.create({
            message: this.translate.instant("pages.productModal.duplicate"),
            duration: 4000,
          });
          toast.present();
        },
      },
    );
    loading.dismiss();
    if (!created) return;

    this.modalCtrl.dismiss({
      saved: true,
      product: created,
    });
  }

  async confirmDelete() {
    if (!this.product) return;

    const alert = await this.alertCtrl.create({
      header: this.translate.instant("pages.productModal.delete.header"),
      message: this.translate.instant("pages.productModal.delete.message", {
        title: this.product.title,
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
            if (!this.product) return;
            const loading = this.loadingService.start();
            const res = await this.serverActionsService.products.deleteProduct({
              id: this.product.id,
            });
            loading.dismiss();
            if (!res) return;
            this.modalCtrl.dismiss({ deleted: true });
          },
        },
      ],
    });
    await alert.present();
  }

  cancel() {
    this.modalCtrl.dismiss();
  }
}
