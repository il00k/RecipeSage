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
  IonFooter,
} from "@ionic/angular";
import { TranslateService } from "@ngx-translate/core";
import { addIcons } from "ionicons";
import {
  checkmarkOutline,
  closeOutline,
  cloudUploadOutline,
  documentTextOutline,
  listOutline,
  star,
  trashOutline,
} from "ionicons/icons";
import type { ProductSummary } from "@recipesage/prisma";
import {
  DEFAULT_STORAGE_LOCATIONS,
  PRODUCT_NOTES_LENGTH_LIMIT,
  PRODUCT_QUANTITY_LENGTH_LIMIT,
  PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT,
  PRODUCT_TITLE_LENGTH_LIMIT,
  PRODUCT_UNIT_LENGTH_LIMIT,
  SHOPPING_LIST_CATEGORY_I18N,
  formatProductStockSummary,
  getShoppingListCategoryI18nKey,
  parseProductsFromMarkdown,
  type MarkdownHeadingMode,
  type ParsedMarkdownProduct,
} from "@recipesage/util/shared";
import { SHARED_UI_IMPORTS } from "../../../providers/shared-ui.provider";
import { TextInputComponent } from "../../../components/forms/text-input/text-input.component";
import { TextAreaComponent } from "../../../components/forms/text-area/text-area.component";
import { LoadingService } from "../../../services/loading.service";
import { ServerActionsService } from "../../../services/server-actions.service";

const AUTO_CATEGORY_VALUE = "__auto__";
const MAX_MARKDOWN_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB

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
  @Input() initialMode: "single" | "bulk" | "markdown" = "single";
  @Input() existingLocations: string[] = [];

  mode: "single" | "bulk" | "markdown" = "single";

  readonly titleMaxLength = PRODUCT_TITLE_LENGTH_LIMIT;
  readonly quantityMaxLength = PRODUCT_QUANTITY_LENGTH_LIMIT;
  readonly unitMaxLength = PRODUCT_UNIT_LENGTH_LIMIT;
  readonly storageLocationMaxLength = PRODUCT_STORAGE_LOCATION_LENGTH_LIMIT;
  readonly notesMaxLength = PRODUCT_NOTES_LENGTH_LIMIT;
  readonly autoCategoryValue = AUTO_CATEGORY_VALUE;

  // Single product fields
  title = "";
  inStock = true;
  quantity = "";
  unit = "";
  storageLocation = "";
  categoryValue = AUTO_CATEGORY_VALUE;
  lowStock = false;
  isStaple = false;
  expiresAt = "";
  notes = "";

  // Bulk quick-add fields
  bulkText = "";
  bulkInStock = true;
  bulkIsStaple = false;
  bulkStorageLocation = "";

  // Markdown import fields
  markdownFileName = "";
  markdownText = "";
  markdownInStock = true;
  markdownIsStaple = false;
  markdownStorageLocation = "";
  markdownHeadingMode: MarkdownHeadingMode = "auto";
  markdownDragActive = false;
  parsedMarkdownProducts: ParsedMarkdownProduct[] = [];

  categoryOptions: { value: string; label: string }[] = [];
  locationSuggestions: string[] = [];

  constructor() {
    addIcons({
      checkmarkOutline,
      closeOutline,
      cloudUploadOutline,
      documentTextOutline,
      listOutline,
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
      this.inStock = this.product.inStock;
      this.quantity = this.product.quantity;
      this.unit = this.product.unit;
      this.storageLocation = this.product.storageLocation;
      this.lowStock = this.product.lowStock;
      this.isStaple = this.product.isStaple;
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
      this.bulkInStock = this.defaultInStock;
      this.markdownInStock = this.defaultInStock;
      this.storageLocation = this.defaultInStock ? "Pantry" : "";
      this.bulkStorageLocation = this.defaultInStock ? "Pantry" : "";
      this.markdownStorageLocation = this.defaultInStock ? "Pantry" : "";
    }
  }

  get isEditMode(): boolean {
    return !!this.product;
  }

  parseBulkLines(): string[] {
    return this.bulkText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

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
    if (file.size > MAX_MARKDOWN_FILE_BYTES) {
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
    if (this.mode === "bulk") {
      return this.parseBulkLines().length > 0;
    }
    if (this.mode === "markdown") {
      return this.parsedMarkdownProducts.length > 0;
    }
    return this.title.trim().length > 0;
  }

  selectLocation(location: string) {
    if (this.mode === "bulk") {
      this.bulkStorageLocation =
        this.bulkStorageLocation === location ? "" : location;
    } else if (this.mode === "markdown") {
      this.markdownStorageLocation =
        this.markdownStorageLocation === location ? "" : location;
      this.reparseMarkdown();
    } else {
      this.storageLocation = this.storageLocation === location ? "" : location;
    }
  }

  clearExpiresAt() {
    this.expiresAt = "";
  }

  async save() {
    if (!this.isFormValid()) return;

    const loading = this.loadingService.start();

    if (this.mode === "bulk") {
      const lines = this.parseBulkLines();
      const response = await this.serverActionsService.products.createProducts({
        items: lines.map((title) => ({
          title: title.slice(0, this.titleMaxLength),
          inStock: this.bulkInStock,
          isStaple: this.bulkIsStaple,
          storageLocation: this.bulkStorageLocation.trim(),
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
          categoryTitle: categoryTitle ?? null,
          storageLocation: this.storageLocation.trim(),
          inStock: this.inStock,
          quantity: this.quantity.trim(),
          unit: this.unit.trim(),
          lowStock: this.inStock ? this.lowStock : false,
          isStaple: this.isStaple,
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
        categoryTitle,
        storageLocation: this.storageLocation.trim(),
        inStock: this.inStock,
        quantity: this.quantity.trim(),
        unit: this.unit.trim(),
        lowStock: this.inStock ? this.lowStock : false,
        isStaple: this.isStaple,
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
