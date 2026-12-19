import {
  Component,
  EventEmitter,
  Input,
  Output,
  ChangeDetectionStrategy,
} from "@angular/core";
import { IonBadge, IonIcon } from "@ionic/angular";
import type { RecipeSummaryLite } from "@recipesage/prisma";
import { SHARED_UI_IMPORTS } from "../../providers/shared-ui.provider";
import { RatingComponent } from "../rating/rating.component";
import { heart, heartOutline } from "ionicons/icons";
import { addIcons } from "ionicons";
import dayjs from "dayjs";

@Component({
  standalone: true,
  selector: "recipe-list-item",
  templateUrl: "./recipe-list-item.component.html",
  styleUrls: ["./recipe-list-item.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [...SHARED_UI_IMPORTS, IonBadge, IonIcon, RatingComponent],
})
export class RecipeListItemComponent {
  constructor() {
    addIcons({ heart, heartOutline });
  }

  @Input({ required: true }) recipe!: RecipeSummaryLite;
  @Input() viewType: "list" | "compact" = "list";
  @Input() showImage = true;
  @Input() showDescription = true;
  @Input() showSource = true;
  @Input() showFromUser = false;
  @Input() showLabels = true;
  @Input() showRating = false;
  @Input() showCourse = true;
  @Input() showCategory = true;
  @Input() showFavorite = true;
  @Input() showLastMade = true;
  @Input() showLastViewed = false;
  @Input() canToggleFavorite = false;
  @Input() selected = false;
  @Input() badgeHandle?: string;
  @Input() fromSharedCollection = false;

  @Output() recipeClick = new EventEmitter<MouseEvent | KeyboardEvent>();
  @Output() favoriteToggle = new EventEmitter<MouseEvent>();

  onActivate(event: Event) {
    if (event instanceof KeyboardEvent) event.preventDefault();
    if (event instanceof MouseEvent || event instanceof KeyboardEvent) {
      this.recipeClick.emit(event);
    }
  }

  onFavoriteClick(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    this.favoriteToggle.emit(event);
  }

  formatDate(dateStr?: string | Date | null): string {
    if (!dateStr) return "";
    return dayjs(dateStr).format("MMM D, YYYY");
  }
}
