import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
} from "@angular/core";
import type {
  ProductSummary,
  ShoppingListItemSummary,
  ShoppingListSummary,
} from "@recipesage/prisma";
import { SHARED_UI_IMPORTS } from "../../providers/shared-ui.provider";
import { ShoppingListItemComponent } from "../shopping-list-item/shopping-list-item.component";
import { IonItem, IonCheckbox, IonButton, IonIcon } from "@ionic/angular";
import { chevronDown, chevronForward } from "ionicons/icons";
import { addIcons } from "ionicons";

@Component({
  standalone: true,
  selector: "shopping-list-group",
  templateUrl: "shopping-list-group.component.html",
  styleUrls: ["./shopping-list-group.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    ShoppingListItemComponent,
    IonItem,
    IonCheckbox,
    IonButton,
    IonIcon,
  ],
})
export class ShoppingListGroupComponent {
  completed = false;
  @Input() categoryTitle: string = "";
  @Input({
    required: true,
  })
  group!: { title: string; items: ShoppingListItemSummary[] };
  @Input({
    required: true,
  })
  groupTitleExpanded!: Record<string, boolean>;
  @Input({
    required: true,
  })
  showRecipeTitle!: boolean;
  @Input({
    required: true,
  })
  showAddedOn!: boolean;
  @Input({
    required: true,
  })
  showAddedBy!: boolean;
  @Input({
    required: false,
  })
  hideDeleteOption?: boolean;
  @Input({
    required: false,
  })
  otherShoppingLists?: ShoppingListSummary[];
  @Input({
    required: false,
  })
  getMatchedProduct?: (
    item: ShoppingListItemSummary,
  ) =>
    | {
        buyOnline: boolean;
        store: string;
        price: string;
        productUrl: string;
      }
    | undefined;
  @Output() completeToggle = new EventEmitter<ShoppingListItemSummary[]>();
  @Output() recategorize = new EventEmitter<
    [ShoppingListItemSummary[], string]
  >();
  @Output() titleUpdate = new EventEmitter<
    [ShoppingListItemSummary[], string]
  >();
  @Output() deleteClick = new EventEmitter<ShoppingListItemSummary[]>();
  @Output() moveToList = new EventEmitter<
    [ShoppingListItemSummary[], string]
  >();
  @Output() copyToList = new EventEmitter<
    [ShoppingListItemSummary[], string]
  >();
  @Output() restockToPantry = new EventEmitter<ShoppingListItemSummary[]>();

  constructor() {
    addIcons({ chevronDown, chevronForward });
  }

  getProductUrl(item: ShoppingListItemSummary): string | undefined {
    return this.getMatchedProduct?.(item)?.productUrl || undefined;
  }

  getBuyOnline(item: ShoppingListItemSummary): boolean {
    return !!this.getMatchedProduct?.(item)?.buyOnline;
  }

  getStoreLabel(item: ShoppingListItemSummary): string | undefined {
    const p = this.getMatchedProduct?.(item);
    if (!p) return undefined;
    const parts = [p.store, p.price].filter(Boolean);
    return parts.length ? parts.join(" · ") : undefined;
  }
}
