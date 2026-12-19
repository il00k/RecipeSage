import {
  Component,
  inject,
  OnDestroy,
  ChangeDetectionStrategy,
} from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { TranslateService } from "@ngx-translate/core";
import {
  NavController,
  AlertController,
  PopoverController,
} from "@ionic/angular";
import { Datasource, UiScrollModule } from "ngx-ui-scroll";

import { LoadingService } from "../../services/loading.service";
import { WebsocketService } from "../../services/websocket.service";
import { EventName, EventService } from "../../services/event.service";
import { RouteMap, UtilService } from "../../services/util.service";

import { PreferencesService } from "../../services/preferences.service";
import {
  MyRecipesPreferenceKey,
  MyRecipesGroupByOptions,
  GlobalPreferenceKey,
  DEFAULT_RECIPE_COURSES,
  DEFAULT_RECIPE_CATEGORIES,
  isRtlText,
  SEARCH_TERM_LENGTH_LIMIT,
} from "@recipesage/util/shared";
import dayjs from "dayjs";
import { HomePopoverPage } from "../home-popover/home-popover.page";
import { HomeSearchFilterPopoverPage } from "../home-search-popover/home-search-filter-popover.page";
import { ServerActionsService } from "../../services/server-actions.service";
import { CookingToolbarService } from "../../services/cooking-toolbar.service";
import { NativeTabBarService } from "../../services/native-tab-bar.service";
import type {
  LabelSummary,
  NutritionFilter,
  RecipeSummaryLite,
  UserPublic,
} from "@recipesage/prisma";
import { countActiveNutritionRanges } from "../../utils/nutritionFilter";
import { maybeRequestPersistentStorage } from "../../utils/persistentStorage";
import { SHARED_UI_IMPORTS } from "../../providers/shared-ui.provider";
import { IS_NATIVE_IOS } from "../../utils/isNativeIOS";
import { LogoIconComponent } from "../../components/logo-icon/logo-icon.component";
import { NullStateComponent } from "../../components/null-state/null-state.component";
import { getScrollbarWidth } from "../../utils/getScrollbarWidth";
import { RecipeListItemComponent } from "../../components/recipe-list-item/recipe-list-item.component";
import { RatingComponent } from "../../components/rating/rating.component";
import {
  IonHeader,
  IonToolbar,
  IonButtons,
  IonMenuButton,
  IonBackButton,
  IonButton,
  IonIcon,
  IonTitle,
  IonContent,
  IonSearchbar,
  IonBadge,
  IonLabel,
  IonFab,
  IonFabButton,
  IonSpinner,
} from "@ionic/angular";
import {
  addOutline,
  appsOutline,
  calendarOutline,
  chevronDown,
  chevronForward,
  closeOutline,
  downloadOutline,
  folderOutline,
  funnelOutline,
  heart,
  heartOutline,
  mailOpenOutline,
  optionsOutline,
  pricetagOutline,
  restaurantOutline,
  searchOutline,
  starOutline,
  timeOutline,
  trashOutline,
} from "ionicons/icons";
import { addIcons } from "ionicons";

const TILE_WIDTH = 200;
const TILE_PADD = 20;
const MOBILE_TWO_COLUMN_MIN_WIDTH = 375;
const TWO_COLUMN_TILE_GUTTER = 32;
const RESIZE_DEBOUNCE_MS = 150;
const COLLAPSED_LABEL_CHIP_GROUPS_LOCALSTORAGE_KEY =
  "myRecipes.collapsedLabelChipGroups";
const GROUPED_FETCH_PAGE_SIZE = 200;
const MAX_GROUPED_RECIPES = 2000;

interface RecipeGroupSection {
  key: string;
  title: string;
  recipes: RecipeSummaryLite[];
}

interface GroupByTabOption {
  value: MyRecipesGroupByOptions;
  icon: string;
  labelKey: string;
}

@Component({
  standalone: true,
  selector: "page-home",
  templateUrl: "home.page.html",
  styleUrls: ["home.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ...SHARED_UI_IMPORTS,
    LogoIconComponent,
    NullStateComponent,
    RecipeListItemComponent,
    RatingComponent,
    UiScrollModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonBackButton,
    IonButton,
    IonIcon,
    IonTitle,
    IonContent,
    IonSearchbar,
    IonBadge,
    IonLabel,
    IonFab,
    IonFabButton,
    IonSpinner,
  ],
})
export class HomePage implements OnDestroy {
  private navCtrl = inject(NavController);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private events = inject(EventService);
  private translate = inject(TranslateService);
  private popoverCtrl = inject(PopoverController);
  private loadingService = inject(LoadingService);
  private alertCtrl = inject(AlertController);
  private preferencesService = inject(PreferencesService);
  private websocketService = inject(WebsocketService);
  private serverActionsService = inject(ServerActionsService);
  private utilService = inject(UtilService);
  private cookingToolbarService = inject(CookingToolbarService);
  private nativeTabBarService = inject(NativeTabBarService);

  isNativeIOS = IS_NATIVE_IOS;

  defaultBackHref: string = RouteMap.PeoplePage.getPath();
  aboutHref: string = RouteMap.AboutPage.getPath();
  showBack: boolean = false;

  labels: LabelSummary[] = [];
  labelChipGroups: { title: string; labels: LabelSummary[] }[] = [];
  shouldShowLabelChipGroupTitles = false;
  collapsedLabelChipGroups = this.loadCollapsedLabelChipGroups();
  selectedLabels: string[] = [];

  recipes: RecipeSummaryLite[] = [];
  recipeFetchBuffer = 100;
  fetchPerPage = 50;
  totalRecipeCount?: number;
  inFlightFetches = new Map<number, Promise<void>>();

  loading = true;
  selectedRecipeIds: string[] = [];
  selectionMode = false;

  searchText = "";
  readonly searchTermMaxLength = SEARCH_TERM_LENGTH_LIMIT;

  folder: "main" | "inbox" = "main";

  preferences = this.preferencesService.preferences;
  preferenceKeys = MyRecipesPreferenceKey;

  reloadPending = true;
  recipeLoadGeneration = 0;

  userId?: string;

  private myProfileQuery = this.serverActionsService.users.getMe({
    401: () => {},
  });
  myProfile = this.myProfileQuery.value;
  friendsById?: {
    [key: string]: UserPublic;
  };
  otherUserProfile?: UserPublic;

  ratingFilter: (number | null)[] = [];
  nutritionFilter: NutritionFilter = {};
  availableCourses: string[] = [...DEFAULT_RECIPE_COURSES];
  availableCategories: string[] = [...DEFAULT_RECIPE_CATEGORIES];
  selectedCourses: string[] = [];
  selectedCategories: string[] = [];
  favoritesOnly = false;

  groupBy: MyRecipesGroupByOptions = MyRecipesGroupByOptions.None;
  readonly groupByOptions = MyRecipesGroupByOptions;
  readonly groupByTabs: GroupByTabOption[] = [
    {
      value: MyRecipesGroupByOptions.None,
      icon: "apps-outline",
      labelKey: "pages.home.groupBy.none",
    },
    {
      value: MyRecipesGroupByOptions.Course,
      icon: "restaurant-outline",
      labelKey: "pages.home.groupBy.course",
    },
    {
      value: MyRecipesGroupByOptions.Category,
      icon: "folder-outline",
      labelKey: "pages.home.groupBy.category",
    },
    {
      value: MyRecipesGroupByOptions.Favorites,
      icon: "heart-outline",
      labelKey: "pages.home.groupBy.favorites",
    },
    {
      value: MyRecipesGroupByOptions.LastViewed,
      icon: "time-outline",
      labelKey: "pages.home.groupBy.lastViewed",
    },
    {
      value: MyRecipesGroupByOptions.LastMade,
      icon: "calendar-outline",
      labelKey: "pages.home.groupBy.lastMade",
    },
    {
      value: MyRecipesGroupByOptions.Rating,
      icon: "star-outline",
      labelKey: "pages.home.groupBy.rating",
    },
  ];
  groupedSections: RecipeGroupSection[] = [];
  collapsedRecipeGroups = new Set<string>();
  private queryParamsSub?: { unsubscribe: () => void };
  private isSyncingUrl = false;

  tileColCount: number = 1;
  tileWidth = TILE_WIDTH;

  datasource = new Datasource<RecipeSummaryLite>({
    get: async (index: number, count: number) => {
      const isTiled =
        this.preferences[MyRecipesPreferenceKey.ViewType] === "tiles";
      if (isTiled) {
        index = index * this.tileColCount;
        count = count * this.tileColCount;
      }

      await this.fetchMoreRecipes(index + count);
      this.fetchMoreRecipes(index + count + this.recipeFetchBuffer).catch(
        () => {},
      );

      const recipes = this.recipes.slice(index, index + count);

      if (isTiled) {
        const recipeGroups = [];
        const groupCount = recipes.length / this.tileColCount;

        for (let i = 0; i < groupCount; i++) {
          const recipeIdx = i * this.tileColCount;
          recipeGroups.push(
            recipes.slice(recipeIdx, recipeIdx + this.tileColCount),
          );
        }

        return recipeGroups;
      }

      return recipes;
    },
    settings: {
      minIndex: 0,
      startIndex: 0,
      bufferSize: 5,
      padding: 0.5,
    },
  });

  constructor() {
    addIcons({
      addOutline,
      appsOutline,
      calendarOutline,
      chevronDown,
      chevronForward,
      closeOutline,
      downloadOutline,
      folderOutline,
      funnelOutline,
      heart,
      heartOutline,
      mailOpenOutline,
      optionsOutline,
      pricetagOutline,
      restaurantOutline,
      searchOutline,
      starOutline,
      timeOutline,
      trashOutline,
    });

    this.applyRouteParams();
    if (this.router.getCurrentNavigation()?.extras.state?.showBack) {
      this.showBack = true;
    }

    this.queryParamsSub = this.route.queryParamMap.subscribe(() => {
      if (this.isSyncingUrl) return;
      const changed = this.hasRouteParamsChanged();
      if (changed) {
        this.applyRouteParams();
        this.resetAndLoadAll(false);
      }
    });

    this.websocketService.on("messages:new", this.onWSEvent);
    this.events.subscribe(
      [
        EventName.RecipeCreated,
        EventName.RecipeUpdated,
        EventName.RecipeDeleted,
        EventName.LabelCreated,
        EventName.LabelUpdated,
        EventName.LabelDeleted,
        EventName.ApplicationOfflineModeChanged,
      ],
      this.setReloadPending,
    );
    this.events.subscribe(
      EventName.ImportPepperplateComplete,
      this.onImportComplete,
    );
  }

  ngOnDestroy() {
    this.queryParamsSub?.unsubscribe();
    this.websocketService.off("messages:new", this.onWSEvent);
    this.events.unsubscribe(
      [
        EventName.RecipeCreated,
        EventName.RecipeUpdated,
        EventName.RecipeDeleted,
        EventName.LabelCreated,
        EventName.LabelUpdated,
        EventName.LabelDeleted,
        EventName.ApplicationOfflineModeChanged,
      ],
      this.setReloadPending,
    );
    this.events.unsubscribe(
      EventName.ImportPepperplateComplete,
      this.onImportComplete,
    );
  }

  ionViewWillEnter() {
    window.addEventListener("resize", this.onWindowResize);
    this.events.subscribe(
      [
        EventName.ApplicationSplitPaneChanged,
        EventName.ApplicationVerticalBarInsetChanged,
        EventName.ApplicationFontSizeChanged,
      ],
      this.updateLayout,
    );
    this.updateLayout();

    this.clearSelectedRecipes();

    if (this.hasRouteParamsChanged()) {
      this.applyRouteParams();
      this.reloadPending = true;
    }

    if (this.reloadPending) {
      const loading = this.loadingService.start();
      this.resetAndLoadAll(true).finally(() => {
        loading.dismiss();
      });
    }

    this.fetchFriends();
  }

  ionViewWillLeave() {
    window.removeEventListener("resize", this.onWindowResize);
    this.events.unsubscribe(
      [
        EventName.ApplicationSplitPaneChanged,
        EventName.ApplicationVerticalBarInsetChanged,
        EventName.ApplicationFontSizeChanged,
      ],
      this.updateLayout,
    );
    clearTimeout(this.resizeTimeout);
  }

  private resizeTimeout: NodeJS.Timeout | undefined;
  private onWindowResize = () => {
    clearTimeout(this.resizeTimeout);
    this.resizeTimeout = setTimeout(this.updateLayout, RESIZE_DEBOUNCE_MS);
  };

  onWSEvent = (data: Record<string, string>) => {
    if (data.recipe && this.folder === "inbox") {
      this.resetAndLoadRecipes();
    }
  };

  onImportComplete = () => {
    this.resetAndLoadAllWithProgressIndicator(true);
  };

  resetAndLoadAllWithProgressIndicator(scrollToLastPosition?: boolean) {
    const loading = this.loadingService.start();
    this.resetAndLoadAll(scrollToLastPosition).finally(() => {
      loading.dismiss();
    });
  }

  setReloadPending = () => {
    this.reloadPending = true;
  };

  private parseGroupByParam(
    value: string | null,
  ): MyRecipesGroupByOptions | null {
    if (!value) return null;
    const allowed = Object.values(MyRecipesGroupByOptions) as string[];
    return allowed.includes(value)
      ? (value as MyRecipesGroupByOptions)
      : null;
  }

  private hasRouteParamsChanged(): boolean {
    const snapshotFolder =
      (this.route.snapshot.paramMap.get("folder") as "main" | "inbox") ||
      "main";
    const snapshotUserId =
      this.route.snapshot.queryParamMap.get("userId") || undefined;
    const snapshotLabels = (
      this.route.snapshot.queryParamMap.get("labels") || ""
    )
      .split(",")
      .filter((e) => e);
    const snapshotCourses = (
      this.route.snapshot.queryParamMap.get("courses") || ""
    )
      .split(",")
      .filter((e) => e);
    const snapshotCategories = (
      this.route.snapshot.queryParamMap.get("categories") || ""
    )
      .split(",")
      .filter((e) => e);
    const snapshotFavorites =
      this.route.snapshot.queryParamMap.get("favorites") === "true";
    const snapshotGroupByParam = this.parseGroupByParam(
      this.route.snapshot.queryParamMap.get("groupBy"),
    );

    return (
      snapshotFolder !== this.folder ||
      snapshotUserId !== this.userId ||
      snapshotLabels.join(",") !== this.selectedLabels.join(",") ||
      snapshotCourses.join(",") !== this.selectedCourses.join(",") ||
      snapshotCategories.join(",") !== this.selectedCategories.join(",") ||
      snapshotFavorites !== this.favoritesOnly ||
      (snapshotGroupByParam !== null && snapshotGroupByParam !== this.groupBy)
    );
  }

  private applyRouteParams() {
    this.folder =
      (this.route.snapshot.paramMap.get("folder") as "main" | "inbox") ||
      "main";
    this.selectedLabels = (
      this.route.snapshot.queryParamMap.get("labels") || ""
    )
      .split(",")
      .filter((e) => e);
    this.selectedCourses = (
      this.route.snapshot.queryParamMap.get("courses") || ""
    )
      .split(",")
      .filter((e) => e);
    this.selectedCategories = (
      this.route.snapshot.queryParamMap.get("categories") || ""
    )
      .split(",")
      .filter((e) => e);
    this.favoritesOnly =
      this.route.snapshot.queryParamMap.get("favorites") === "true";

    const groupByParam = this.parseGroupByParam(
      this.route.snapshot.queryParamMap.get("groupBy"),
    );
    if (this.folder === "inbox") {
      this.groupBy = MyRecipesGroupByOptions.None;
    } else if (groupByParam !== null) {
      this.groupBy = groupByParam;
    } else {
      this.groupBy =
        this.preferences[MyRecipesPreferenceKey.GroupBy] ||
        MyRecipesGroupByOptions.None;
    }

    this.userId = this.route.snapshot.queryParamMap.get("userId") || undefined;

    this.otherUserProfile = undefined;
    this.showBack = !!this.userId;
    this.defaultBackHref = RouteMap.PeoplePage.getPath();

    if (this.userId) {
      const expectedUserId = this.userId;
      this.serverActionsService.users
        .getUserProfilesById({
          ids: [expectedUserId],
        })
        .then((profileResponse) => {
          // Guard against stale pageload
          if (this.userId !== expectedUserId) return;

          const userProfile = profileResponse?.at(0);
          if (!userProfile) return;
          this.otherUserProfile = userProfile;
          this.defaultBackHref = RouteMap.ProfilePage.getPath(
            `@${userProfile.handle}`,
          );
        });
    }
  }

  private lastLayoutPageWidth?: number;
  private lastLayoutFontSize?: string;

  updateLayout = () => {
    const isSidebarEnabled =
      this.preferences[GlobalPreferenceKey.EnableSplitPane];
    const isSidebarOpen = window.innerWidth >= 1200;
    const sidebarWidth = isSidebarEnabled && isSidebarOpen ? 300 : 0;
    const homePageWidth =
      window.innerWidth -
      sidebarWidth -
      this.nativeTabBarService.getHorizontalContentInset();
    const minimumColumnCount =
      homePageWidth >= MOBILE_TWO_COLUMN_MIN_WIDTH ? 2 : 1;
    const tileColCount = Math.max(
      Math.floor(homePageWidth / (TILE_WIDTH + TILE_PADD)),
      minimumColumnCount,
    );

    const tileWidth =
      tileColCount === 2
        ? Math.min(
            TILE_WIDTH,
            Math.floor(
              (homePageWidth - getScrollbarWidth() - TWO_COLUMN_TILE_GUTTER) /
                2,
            ),
          )
        : TILE_WIDTH;
    const fontSize = getComputedStyle(document.documentElement).fontSize;

    if (
      tileColCount === this.tileColCount &&
      tileWidth === this.tileWidth &&
      homePageWidth === this.lastLayoutPageWidth &&
      fontSize === this.lastLayoutFontSize
    ) {
      return;
    }

    const previousTileColCount = this.tileColCount;
    this.tileColCount = tileColCount;
    this.tileWidth = tileWidth;
    this.lastLayoutPageWidth = homePageWidth;
    this.lastLayoutFontSize = fontSize;

    const firstVisibleIndex = this.datasource.adapter.firstVisible.$index ?? 0;
    const isTiled =
      this.preferences[MyRecipesPreferenceKey.ViewType] === "tiles";
    this.datasource.settings!.startIndex = isTiled
      ? Math.floor((firstVisibleIndex * previousTileColCount) / tileColCount)
      : firstVisibleIndex;
    this.datasource.adapter.reset();
  };

  async fetchMoreRecipes(target: number) {
    if (this.searchText) return;
    if (this.totalRecipeCount === undefined) return;

    const limit = Math.min(target, this.totalRecipeCount);
    const promises: Promise<void>[] = [];
    for (let offset = 0; offset < limit; offset += this.fetchPerPage) {
      if (this.recipes[offset] === undefined) {
        promises.push(this.loadRecipes(offset));
      }
    }

    await Promise.all(promises);
  }

  async resetAndLoadAll(
    scrollToLastPosition?: boolean,
  ): Promise<[void, void] | void> {
    this.reloadPending = false;

    // Load labels & recipes in parallel if user hasn't selected labels that need to be verified for existence
    // Or if we're loading someone elses collection (in which case we can't verify)
    if (this.selectedLabels.length === 0 || this.userId) {
      return Promise.all([
        this.resetAndLoadLabels(),
        this.loadRecipeFacets(),
        this.resetAndLoadRecipes(scrollToLastPosition),
      ]).then(() => undefined);
    }

    return Promise.all([
      this.resetAndLoadLabels(),
      this.loadRecipeFacets(),
    ]).then(() => {
      const labelNames = new Set(this.labels.map((e) => e.title));

      const previousLabels = this.selectedLabels;
      this.selectedLabels = this.selectedLabels.filter(
        (e) => labelNames.has(e) || e === "unlabeled",
      );
      if (this.selectedLabels.length !== previousLabels.length) {
        this.syncFiltersToUrl();
      }

      return this.resetAndLoadRecipes(scrollToLastPosition);
    });
  }

  resetAndLoadLabels() {
    this.setLabels([]);
    return this.loadLabels();
  }

  private setLabels(labels: LabelSummary[]) {
    this.labels = labels.sort((a, b) => a.title.localeCompare(b.title));

    const labelsByGroupTitle = new Map<string, LabelSummary[]>();
    for (const label of this.labels) {
      const groupTitle = label.labelGroup?.title ?? "";
      const groupLabels = labelsByGroupTitle.get(groupTitle) ?? [];
      groupLabels.push(label);
      labelsByGroupTitle.set(groupTitle, groupLabels);
    }

    this.labelChipGroups = Array.from(
      labelsByGroupTitle,
      ([title, groupLabels]) => ({ title, labels: groupLabels }),
    ).sort((a, b) => a.title.localeCompare(b.title));
    this.shouldShowLabelChipGroupTitles = this.labels.some(
      (label) => label.labelGroup,
    );
  }

  isLabelChipGroupCollapsed(groupTitle: string) {
    return (
      this.shouldShowLabelChipGroupTitles &&
      this.collapsedLabelChipGroups.includes(groupTitle)
    );
  }

  toggleLabelChipGroup(groupTitle: string) {
    this.collapsedLabelChipGroups = this.collapsedLabelChipGroups.includes(
      groupTitle,
    )
      ? this.collapsedLabelChipGroups.filter((title) => title !== groupTitle)
      : [...this.collapsedLabelChipGroups, groupTitle];

    try {
      localStorage.setItem(
        COLLAPSED_LABEL_CHIP_GROUPS_LOCALSTORAGE_KEY,
        JSON.stringify(this.collapsedLabelChipGroups),
      );
    } catch (e) {
      console.error(e);
    }

    this.resetScrollerAfterLabelChipsRender();
  }

  private resetScrollerAfterLabelChipsRender() {
    const settings = this.datasource.settings;
    if (!settings || !this.recipes.length) return;

    setTimeout(() => {
      settings.startIndex = this.datasource.adapter.firstVisible.$index ?? 0;
      this.datasource.adapter.reset();
    });
  }

  private loadCollapsedLabelChipGroups(): string[] {
    try {
      const serialized = localStorage.getItem(
        COLLAPSED_LABEL_CHIP_GROUPS_LOCALSTORAGE_KEY,
      );
      const collapsedGroups: unknown = serialized ? JSON.parse(serialized) : [];

      return Array.isArray(collapsedGroups)
        ? collapsedGroups.filter((title) => typeof title === "string")
        : [];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  async resetAndLoadRecipes(scrollToLastPosition?: boolean) {
    const generation = ++this.recipeLoadGeneration;
    this.loading = true;
    this.resetRecipes();

    try {
      await this._resetAndLoadRecipes(scrollToLastPosition);

      if (
        this.recipeLoadGeneration === generation &&
        this.utilService.isLoggedIn() &&
        !this.userId &&
        this.folder === "main" &&
        this.totalRecipeCount
      ) {
        void maybeRequestPersistentStorage();
      }
    } finally {
      if (this.recipeLoadGeneration === generation) {
        this.loading = false;
      }
    }
  }

  async _resetAndLoadRecipes(scrollToLastPosition?: boolean) {
    const generation = this.recipeLoadGeneration;

    if (this.searchText && this.searchText.trim().length > 0) {
      await this.search(this.searchText, generation);
    } else if (this.isGroupedView) {
      await this.loadAllRecipesForGrouping(generation);
    } else {
      await this.loadRecipes(0);
    }

    if (this.recipeLoadGeneration !== generation) return;

    if (this.isGroupedView) {
      this.rebuildGroupedSections();
      return;
    }

    const startIndex = scrollToLastPosition
      ? (this.datasource.adapter.firstVisible.$index ?? 0)
      : 0;
    this.datasource.settings!.startIndex = startIndex;
    await this.datasource.adapter.reset();
  }

  resetRecipes() {
    this.datasource.settings!.startIndex = 0;
    this.recipes = [];
    this.groupedSections = [];
    this.totalRecipeCount = undefined;
    this.inFlightFetches.clear();
  }

  isIncludeFriendsEnabled() {
    const includeAllFriends =
      !this.userId &&
      (this.preferences[MyRecipesPreferenceKey.IncludeFriends] === "yes" ||
        this.preferences[MyRecipesPreferenceKey.IncludeFriends] === "browse");

    return includeAllFriends;
  }

  loadRecipes(offset: number): Promise<void> {
    const existing = this.inFlightFetches.get(offset);
    if (existing) return existing;

    const promise = this.doLoadRecipes(offset).finally(() => {
      if (this.inFlightFetches.get(offset) === promise) {
        this.inFlightFetches.delete(offset);
      }
    });
    this.inFlightFetches.set(offset, promise);
    return promise;
  }

  private getEffectiveOrder(): {
    orderBy:
      | "title"
      | "createdAt"
      | "updatedAt"
      | "lastMadeAt"
      | "lastViewedAt"
      | "rating"
      | "course"
      | "category";
    orderDirection: "asc" | "desc";
  } {
    if (this.groupBy === MyRecipesGroupByOptions.LastViewed) {
      return { orderBy: "lastViewedAt", orderDirection: "desc" };
    }
    if (this.groupBy === MyRecipesGroupByOptions.LastMade) {
      return { orderBy: "lastMadeAt", orderDirection: "desc" };
    }
    if (this.groupBy === MyRecipesGroupByOptions.Rating) {
      return { orderBy: "rating", orderDirection: "desc" };
    }

    const sortPreference = this.preferences[MyRecipesPreferenceKey.SortBy];
    return {
      orderBy: sortPreference.replace("-", "") as
        | "title"
        | "createdAt"
        | "updatedAt"
        | "lastMadeAt"
        | "lastViewedAt"
        | "rating",
      orderDirection: sortPreference.startsWith("-") ? "desc" : "asc",
    };
  }

  private getActiveFavoritesOnly(): boolean | undefined {
    return this.favoritesOnly ||
      this.groupBy === MyRecipesGroupByOptions.Favorites
      ? true
      : undefined;
  }

  private getActiveHasLastViewed(): boolean | undefined {
    return this.groupBy === MyRecipesGroupByOptions.LastViewed
      ? true
      : undefined;
  }

  private getActiveHasLastMade(): boolean | undefined {
    return this.groupBy === MyRecipesGroupByOptions.LastMade ? true : undefined;
  }

  async doLoadRecipes(offset: number) {
    const generation = this.recipeLoadGeneration;

    const { orderBy, orderDirection } = this.getEffectiveOrder();

    const result = await this.serverActionsService.recipes.getRecipes({
      folder: this.folder,
      orderBy,
      orderDirection,
      offset,
      limit: this.fetchPerPage,
      labels: this.selectedLabels.length ? this.selectedLabels : undefined,
      labelIntersection:
        this.preferences[MyRecipesPreferenceKey.EnableLabelIntersection],
      includeAllFriends: this.isIncludeFriendsEnabled(),
      ratings: this.ratingFilter.length ? this.ratingFilter : undefined,
      courses: this.selectedCourses.length ? this.selectedCourses : undefined,
      categories: this.selectedCategories.length
        ? this.selectedCategories
        : undefined,
      favoritesOnly: this.getActiveFavoritesOnly(),
      hasLastViewed: this.getActiveHasLastViewed(),
      hasLastMade: this.getActiveHasLastMade(),
      nutritionFilter: this.activeNutritionFilter(),
      userIds: this.userId ? [this.userId] : undefined,
    });

    if (this.recipeLoadGeneration !== generation) return;
    if (!result) throw new Error(`Failed to load recipes at offset ${offset}`);

    this.totalRecipeCount = result.totalCount;
    for (let i = 0; i < result.recipes.length; i++) {
      this.recipes[offset + i] = result.recipes[i];
    }
  }

  async loadAllRecipesForGrouping(generation: number) {
    const { orderBy, orderDirection } = this.getEffectiveOrder();
    const collected: RecipeSummaryLite[] = [];
    let offset = 0;
    let totalCount = 0;

    while (offset < MAX_GROUPED_RECIPES) {
      const result = await this.serverActionsService.recipes.getRecipes({
        folder: this.folder,
        orderBy,
        orderDirection,
        offset,
        limit: GROUPED_FETCH_PAGE_SIZE,
        labels: this.selectedLabels.length ? this.selectedLabels : undefined,
        labelIntersection:
          this.preferences[MyRecipesPreferenceKey.EnableLabelIntersection],
        includeAllFriends: this.isIncludeFriendsEnabled(),
        ratings: this.ratingFilter.length ? this.ratingFilter : undefined,
        courses: this.selectedCourses.length ? this.selectedCourses : undefined,
        categories: this.selectedCategories.length
          ? this.selectedCategories
          : undefined,
        favoritesOnly: this.getActiveFavoritesOnly(),
        hasLastViewed: this.getActiveHasLastViewed(),
        hasLastMade: this.getActiveHasLastMade(),
        nutritionFilter: this.activeNutritionFilter(),
        userIds: this.userId ? [this.userId] : undefined,
      });

      if (this.recipeLoadGeneration !== generation) return;
      if (!result) break;

      totalCount = result.totalCount;
      collected.push(...result.recipes);
      offset += result.recipes.length;

      if (offset >= totalCount || result.recipes.length < GROUPED_FETCH_PAGE_SIZE) {
        break;
      }
    }

    if (this.recipeLoadGeneration !== generation) return;
    this.recipes = collected;
    this.totalRecipeCount = totalCount;
  }

  async loadRecipeFacets() {
    const response = await this.serverActionsService.recipes.getRecipeFacets(
      {
        folder: this.folder,
        includeAllFriends: this.isIncludeFriendsEnabled(),
        userIds: this.userId ? [this.userId] : undefined,
      },
      { 401: () => {} },
    );
    if (!response) return;

    const mergedCourses = new Set<string>([
      ...DEFAULT_RECIPE_COURSES,
      ...response.courses,
    ]);
    const mergedCategories = new Set<string>([
      ...DEFAULT_RECIPE_CATEGORIES,
      ...response.categories,
    ]);
    this.availableCourses = Array.from(mergedCourses).sort((a, b) =>
      a.localeCompare(b),
    );
    this.availableCategories = Array.from(mergedCategories).sort((a, b) =>
      a.localeCompare(b),
    );
  }

  async loadLabels() {
    if (this.userId) {
      const response = await this.serverActionsService.labels.getLabelsByUserId(
        {
          userIds: [this.userId],
        },
        {
          401: () => {},
        },
      );
      if (!response) return;

      this.setLabels(response);
    } else if (this.isIncludeFriendsEnabled()) {
      const response =
        await this.serverActionsService.labels.getAllVisibleLabels({
          401: () => {},
        });
      if (!response) return;

      this.setLabels(response);
    } else {
      const response = await this.serverActionsService.labels.getLabels({
        401: () => {},
      });
      if (!response) return;

      this.setLabels(response);
    }
  }

  async fetchFriends() {
    const response = await this.serverActionsService.users.getMyFriends({
      401: () => {},
    });
    if (!response) return;

    this.friendsById = response.friends.reduce(
      (acc, friendEntry) => {
        acc[friendEntry.id] = friendEntry;
        return acc;
      },
      {} as Record<string, UserPublic>,
    );
  }

  toggleLabel(labelTitle: string) {
    const labelIdx = this.selectedLabels.indexOf(labelTitle);
    labelIdx > -1
      ? this.selectedLabels.splice(labelIdx, 1)
      : this.selectedLabels.push(labelTitle);
    this.syncFiltersToUrl();
    this.resetAndLoadRecipes();
  }

  private syncFiltersToUrl() {
    this.isSyncingUrl = true;
    this.router
      .navigate([], {
        relativeTo: this.route,
        queryParams: {
          labels: this.selectedLabels.length
            ? this.selectedLabels.join(",")
            : null,
          courses: this.selectedCourses.length
            ? this.selectedCourses.join(",")
            : null,
          categories: this.selectedCategories.length
            ? this.selectedCategories.join(",")
            : null,
          favorites: this.favoritesOnly ? "true" : null,
          groupBy:
            this.folder === "main" &&
            this.groupBy !== MyRecipesGroupByOptions.None
              ? this.groupBy
              : null,
        },
        queryParamsHandling: "merge",
        replaceUrl: true,
      })
      .finally(() => {
        this.isSyncingUrl = false;
      });
  }

  get isGroupedView(): boolean {
    return (
      this.folder === "main" && this.groupBy !== MyRecipesGroupByOptions.None
    );
  }

  setGroupBy(option: MyRecipesGroupByOptions) {
    if (this.groupBy === option) return;
    this.groupBy = option;
    this.collapsedRecipeGroups.clear();
    if (!this.userId) {
      this.preferences[MyRecipesPreferenceKey.GroupBy] = option;
      this.preferencesService.save();
    }
    this.syncFiltersToUrl();
    this.resetAndLoadRecipes();
  }

  isRecipeGroupCollapsed(key: string): boolean {
    return this.collapsedRecipeGroups.has(key);
  }

  toggleRecipeGroup(key: string) {
    if (this.collapsedRecipeGroups.has(key)) {
      this.collapsedRecipeGroups.delete(key);
    } else {
      this.collapsedRecipeGroups.add(key);
    }
  }

  private getRecencyBucket(
    dateVal: Date | string,
  ): { key: string; title: string; order: number } {
    const d = dayjs(dateVal);
    const today = dayjs().startOf("day");
    const diffDays = today.diff(d.startOf("day"), "day");
    if (diffDays <= 0) {
      return {
        key: "today",
        title: this.translate.instant("pages.home.groupBy.bucket.today"),
        order: 0,
      };
    }
    if (diffDays === 1) {
      return {
        key: "yesterday",
        title: this.translate.instant("pages.home.groupBy.bucket.yesterday"),
        order: 1,
      };
    }
    if (diffDays <= 7) {
      return {
        key: "thisWeek",
        title: this.translate.instant("pages.home.groupBy.bucket.thisWeek"),
        order: 2,
      };
    }
    if (diffDays <= 30) {
      return {
        key: "thisMonth",
        title: this.translate.instant("pages.home.groupBy.bucket.thisMonth"),
        order: 3,
      };
    }
    if (diffDays <= 365) {
      return {
        key: "thisYear",
        title: this.translate.instant("pages.home.groupBy.bucket.thisYear"),
        order: 4,
      };
    }
    return {
      key: "earlier",
      title: this.translate.instant("pages.home.groupBy.bucket.earlier"),
      order: 5,
    };
  }

  rebuildGroupedSections() {
    const validRecipes = this.recipes.filter(
      (r): r is RecipeSummaryLite => !!r,
    );
    if (!validRecipes.length) {
      this.groupedSections = [];
      return;
    }

    if (this.groupBy === MyRecipesGroupByOptions.Course) {
      const noCourseTitle = this.translate.instant(
        "pages.home.groupBy.noCourse",
      );
      const map = new Map<string, RecipeSummaryLite[]>();
      for (const recipe of validRecipes) {
        const key = recipe.course?.trim() || "";
        const list = map.get(key) ?? [];
        list.push(recipe);
        map.set(key, list);
      }
      this.groupedSections = Array.from(map.entries())
        .sort(([a], [b]) => {
          if (!a && !b) return 0;
          if (!a) return 1;
          if (!b) return -1;
          return a.localeCompare(b);
        })
        .map(([key, recipes]) => ({
          key: key || "__none__",
          title: key || noCourseTitle,
          recipes,
        }));
      return;
    }

    if (this.groupBy === MyRecipesGroupByOptions.Category) {
      const noCategoryTitle = this.translate.instant(
        "pages.home.groupBy.noCategory",
      );
      const map = new Map<string, RecipeSummaryLite[]>();
      for (const recipe of validRecipes) {
        const key = recipe.category?.trim() || "";
        const list = map.get(key) ?? [];
        list.push(recipe);
        map.set(key, list);
      }
      this.groupedSections = Array.from(map.entries())
        .sort(([a], [b]) => {
          if (!a && !b) return 0;
          if (!a) return 1;
          if (!b) return -1;
          return a.localeCompare(b);
        })
        .map(([key, recipes]) => ({
          key: key || "__none__",
          title: key || noCategoryTitle,
          recipes,
        }));
      return;
    }

    if (this.groupBy === MyRecipesGroupByOptions.Favorites) {
      const favoritesTitle = this.translate.instant(
        "pages.home.groupBy.favorites",
      );
      this.groupedSections = [
        {
          key: "favorites",
          title: favoritesTitle,
          recipes: validRecipes,
        },
      ];
      return;
    }

    if (
      this.groupBy === MyRecipesGroupByOptions.LastViewed ||
      this.groupBy === MyRecipesGroupByOptions.LastMade
    ) {
      const map = new Map<
        string,
        { title: string; order: number; recipes: RecipeSummaryLite[] }
      >();
      for (const recipe of validRecipes) {
        const rawDate =
          this.groupBy === MyRecipesGroupByOptions.LastViewed
            ? recipe.lastViewedAt
            : recipe.lastMadeAt;
        if (!rawDate) continue;
        const bucket = this.getRecencyBucket(rawDate);
        const existing = map.get(bucket.key) ?? {
          title: bucket.title,
          order: bucket.order,
          recipes: [],
        };
        existing.recipes.push(recipe);
        map.set(bucket.key, existing);
      }
      this.groupedSections = Array.from(map.entries())
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([key, val]) => ({
          key,
          title: val.title,
          recipes: val.recipes,
        }));
      return;
    }

    if (this.groupBy === MyRecipesGroupByOptions.Rating) {
      const map = new Map<number, RecipeSummaryLite[]>();
      for (const recipe of validRecipes) {
        const ratingKey = recipe.rating ?? 0;
        const list = map.get(ratingKey) ?? [];
        list.push(recipe);
        map.set(ratingKey, list);
      }
      const unratedTitle = this.translate.instant(
        "pages.home.groupBy.unrated",
      );
      const starsOrder = [5, 4, 3, 2, 1, 0];
      this.groupedSections = starsOrder
        .filter((stars) => (map.get(stars)?.length ?? 0) > 0)
        .map((stars) => ({
          key: `rating-${stars}`,
          title:
            stars > 0
              ? `${"★".repeat(stars)} (${this.translate.instant(
                  "pages.home.groupBy.starsCount",
                  { count: stars },
                )})`
              : unratedTitle,
          recipes: map.get(stars)!,
        }));
      return;
    }

    this.groupedSections = [];
  }

  canToggleFavorite(recipe: RecipeSummaryLite): boolean {
    const myProfileValue = this.myProfile();
    return (
      !this.userId &&
      this.folder === "main" &&
      !!myProfileValue &&
      recipe.userId === myProfileValue.id
    );
  }

  async toggleFavorite(recipe: RecipeSummaryLite, event?: MouseEvent) {
    event?.stopPropagation();
    event?.preventDefault();
    if (!this.canToggleFavorite(recipe)) return;

    const nextValue = !recipe.isFavorite;
    recipe.isFavorite = nextValue;

    const response = await this.serverActionsService.recipes.updateRecipe({
      id: recipe.id,
      isFavorite: nextValue,
    });
    if (!response) {
      recipe.isFavorite = !nextValue;
      return;
    }

    if (
      (this.groupBy === MyRecipesGroupByOptions.Favorites ||
        this.favoritesOnly) &&
      !nextValue
    ) {
      this.recipes = this.recipes.filter((r) => r?.id !== recipe.id);
      if (this.totalRecipeCount !== undefined) {
        this.totalRecipeCount = Math.max(0, this.totalRecipeCount - 1);
      }
      if (this.isGroupedView) {
        this.rebuildGroupedSections();
      } else {
        await this.datasource.adapter.reset();
      }
    }
  }

  formatCardDate(dateVal?: string | Date | null): string {
    if (!dateVal) return "";
    return dayjs(dateVal).format("MMM D, YYYY");
  }

  openRecipe(recipe: RecipeSummaryLite, event?: MouseEvent | KeyboardEvent) {
    this.utilService.openRecipe(this.navCtrl, recipe.id, event);
  }

  async presentPopover(event: Event) {
    const popover = await this.popoverCtrl.create({
      component: HomePopoverPage,
      componentProps: {
        guestMode: !!this.userId,
      },
      event,
    });

    popover.onDidDismiss().then(({ data }) => {
      if (!data) return;

      if (data.selectionMode) this.selectionMode = true;
      if (data.refreshSearch) this.resetAndLoadRecipes();
    });

    popover.present();
  }

  newRecipe() {
    this.navCtrl.navigateForward(RouteMap.EditRecipePage.getPath("new"));
  }

  searchFieldEnter(event: any) {
    this.search(event.target.value);
    event.target.blur();
  }

  async search(text: string, existingGeneration?: number) {
    if (text.trim().length === 0) {
      this.searchText = "";
      this.resetAndLoadRecipes();
      return;
    }

    const generation = existingGeneration ?? ++this.recipeLoadGeneration;
    const loading = this.loadingService.start();

    this.searchText = text;

    const includeAllFriends =
      !this.userId &&
      (this.preferences[MyRecipesPreferenceKey.IncludeFriends] === "yes" ||
        this.preferences[MyRecipesPreferenceKey.IncludeFriends] === "search");

    const result = await this.serverActionsService.recipes
      .searchRecipes({
        searchTerm: text,
        folder: this.folder,
        labels: this.selectedLabels.length ? this.selectedLabels : undefined,
        labelIntersection:
          this.preferences[MyRecipesPreferenceKey.EnableLabelIntersection],
        includeAllFriends,
        ratings: this.ratingFilter.length ? this.ratingFilter : undefined,
        courses: this.selectedCourses.length ? this.selectedCourses : undefined,
        categories: this.selectedCategories.length
          ? this.selectedCategories
          : undefined,
        favoritesOnly: this.getActiveFavoritesOnly(),
        hasLastViewed: this.getActiveHasLastViewed(),
        hasLastMade: this.getActiveHasLastMade(),
        nutritionFilter: this.activeNutritionFilter(),
        userIds: this.userId ? [this.userId] : undefined,
      })
      .finally(loading.dismiss);

    if (this.recipeLoadGeneration !== generation) return;

    this.resetRecipes();
    this.recipes = result?.recipes || [];
    this.totalRecipeCount = result?.totalCount ?? this.recipes.length;
    if (this.isGroupedView) {
      this.rebuildGroupedSections();
    } else {
      await this.datasource.adapter.reset();
    }
  }

  selectRecipe(recipe: RecipeSummaryLite) {
    const index = this.selectedRecipeIds.indexOf(recipe.id);
    if (index > -1) {
      this.selectedRecipeIds.splice(index, 1);
    } else {
      this.selectedRecipeIds.push(recipe.id);
    }
  }

  clearSelectedRecipes() {
    this.selectionMode = false;
    this.selectedRecipeIds = [];
  }

  isRtlText(text: string, firstWordOnly = false): boolean {
    return isRtlText(text, firstWordOnly);
  }

  private async blockedBySelectedRecipesFromOtherUsers(): Promise<boolean> {
    const myProfileValue = this.myProfile();
    if (!myProfileValue) return false;

    const fromOtherUsers = this.recipes.filter(
      (recipe) =>
        !!recipe &&
        this.selectedRecipeIds.includes(recipe.id) &&
        recipe.userId !== myProfileValue.id,
    );
    if (!fromOtherUsers.length) return false;

    const recipeNames = fromOtherUsers.map((recipe) => recipe.title).join(", ");
    const header = await this.translate
      .get("pages.home.selectionNotOwned.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.selectionNotOwned.message", { recipeNames })
      .toPromise();
    const okay = await this.translate.get("generic.okay").toPromise();

    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [{ text: okay }],
    });
    alert.present();

    return true;
  }

  async addLabelToSelectedRecipes() {
    if (!this.selectedRecipeIds.length) return;
    if (await this.blockedBySelectedRecipesFromOtherUsers()) return;

    const header = await this.translate
      .get("pages.home.addLabel.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.addLabel.message")
      .toPromise();
    const placeholder = await this.translate
      .get("pages.home.addLabel.placeholder")
      .toPromise();
    const cancel = await this.translate.get("generic.cancel").toPromise();
    const save = await this.translate.get("generic.save").toPromise();

    const prompt = await this.alertCtrl.create({
      header,
      message,
      inputs: [
        {
          name: "labelName",
          placeholder,
        },
      ],
      buttons: [
        {
          text: cancel,
        },
        {
          text: save,
          handler: async ({ labelName }) => {
            if (!this.selectedRecipeIds.length) return;

            const loading = this.loadingService.start();
            const response = await this.serverActionsService.labels.upsertLabel(
              {
                title: labelName.toLowerCase(),
                addToRecipeIds: this.selectedRecipeIds,
              },
            );
            if (!response) return loading.dismiss();
            await this.resetAndLoadAll();
            loading.dismiss();
          },
        },
      ],
    });
    prompt.present();
  }

  async exportSelectedRecipes() {
    if (!this.selectedRecipeIds.length) return;

    const header = await this.translate
      .get("pages.home.exportSelected.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.exportSelected.message")
      .toPromise();
    const cancel = await this.translate.get("generic.cancel").toPromise();
    const pdfFormat = await this.translate
      .get("pages.home.exportSelected.pdf")
      .toPromise();
    const textFormat = await this.translate
      .get("pages.home.exportSelected.text")
      .toPromise();

    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        {
          text: cancel,
          role: "cancel",
          handler: () => {},
        },
        {
          text: pdfFormat,
          handler: () => {
            this.startExport(this.selectedRecipeIds, "pdf");
          },
        },
        {
          text: textFormat,
          handler: () => {
            this.startExport(this.selectedRecipeIds, "txt");
          },
        },
      ],
    });
    await alert.present();
    await alert.onDidDismiss();
  }

  async startExport(recipeIds: string[], format: "txt" | "pdf" | "jsonld") {
    if (!recipeIds.length) return;

    const result = await this.serverActionsService.jobs.startExportJob({
      format,
      recipeIds,
    });

    if (!result) return;

    const header = await this.translate
      .get("pages.home.exportSelected.processing.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.exportSelected.processing.message")
      .toPromise();
    const dismiss = await this.translate.get("generic.close").toPromise();
    const view = await this.translate
      .get("pages.home.exportSelected.processing.view")
      .toPromise();

    const processingAlert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        {
          text: dismiss,
          role: "cancel",
        },
        {
          text: view,
          handler: async () => {
            this.navCtrl.navigateForward(RouteMap.ExportPage.getPath());
          },
        },
      ],
    });
    await processingAlert.present();
  }

  async deleteSelectedRecipes() {
    if (!this.selectedRecipeIds.length) return;
    if (await this.blockedBySelectedRecipesFromOtherUsers()) return;

    const recipeNames = this.selectedRecipeIds
      .map(
        (recipeId) =>
          this.recipes.find((recipe) => recipe?.id === recipeId)?.title,
      )
      .filter((title): title is string => !!title)
      .join(", ");

    const header = await this.translate
      .get("pages.home.deleteSelected.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.deleteSelected.message", { recipeNames })
      .toPromise();
    const cancel = await this.translate.get("generic.cancel").toPromise();
    const del = await this.translate.get("generic.delete").toPromise();

    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        {
          text: cancel,
          role: "cancel",
          handler: () => {},
        },
        {
          text: del,
          cssClass: "alertDanger",
          handler: async () => {
            if (!this.selectedRecipeIds.length) return;

            const loading = this.loadingService.start();
            try {
              const response =
                await this.serverActionsService.recipes.deleteRecipesByIds({
                  ids: this.selectedRecipeIds,
                });
              if (!response) return;
              for (const id of this.selectedRecipeIds) {
                this.cookingToolbarService.unpinRecipe(id);
              }
              this.clearSelectedRecipes();
              await this.resetAndLoadAll();
            } finally {
              loading.dismiss();
            }
          },
        },
      ],
    });
    alert.present();
  }

  async organizeSelectedRecipes() {
    if (!this.selectedRecipeIds.length) return;
    if (await this.blockedBySelectedRecipesFromOtherUsers()) return;

    const header = await this.translate
      .get("pages.home.organizeSelected.header")
      .toPromise();
    const message = await this.translate
      .get("pages.home.organizeSelected.message")
      .toPromise();
    const coursePlaceholder = await this.translate
      .get("pages.home.organizeSelected.coursePlaceholder")
      .toPromise();
    const categoryPlaceholder = await this.translate
      .get("pages.home.organizeSelected.categoryPlaceholder")
      .toPromise();
    const cancel = await this.translate.get("generic.cancel").toPromise();
    const save = await this.translate.get("generic.save").toPromise();

    const prompt = await this.alertCtrl.create({
      header,
      message,
      inputs: [
        {
          name: "course",
          type: "text",
          placeholder: coursePlaceholder,
        },
        {
          name: "category",
          type: "text",
          placeholder: categoryPlaceholder,
        },
      ],
      buttons: [
        {
          text: cancel,
          role: "cancel",
        },
        {
          text: save,
          handler: async ({ course, category }) => {
            const trimmedCourse = (course || "").trim();
            const trimmedCategory = (category || "").trim();
            if (!trimmedCourse && !trimmedCategory) return;

            const loading = this.loadingService.start();
            try {
              await Promise.all(
                this.selectedRecipeIds.map((id) =>
                  this.serverActionsService.recipes.updateRecipe({
                    id,
                    ...(trimmedCourse ? { course: trimmedCourse } : {}),
                    ...(trimmedCategory ? { category: trimmedCategory } : {}),
                  }),
                ),
              );
              this.clearSelectedRecipes();
              await this.resetAndLoadAll();
            } finally {
              loading.dismiss();
            }
          },
        },
      ],
    });
    await prompt.present();
  }

  getCardClass(recipe: RecipeSummaryLite) {
    return {
      selected: this.selectedRecipeIds.includes(recipe.id),

      // The following should be generic to all recipes listed for height consistency
      showImage: this.preferences[this.preferenceKeys.ShowImages],
      showOrgTags:
        this.preferences[this.preferenceKeys.ShowCourse] ||
        this.preferences[this.preferenceKeys.ShowCategory],
      showDescription:
        this.preferences[this.preferenceKeys.ShowRecipeDescription],
      showSource: this.preferences[this.preferenceKeys.ShowSource],
      showFromUser: this.folder === "inbox",
      showLabels: this.preferences[this.preferenceKeys.ShowLabels],
      showRating: this.preferences[this.preferenceKeys.ShowRating],
      showDateMeta:
        this.preferences[this.preferenceKeys.ShowLastMade] ||
        this.preferences[this.preferenceKeys.ShowLastViewed] ||
        this.groupBy === MyRecipesGroupByOptions.LastMade ||
        this.groupBy === MyRecipesGroupByOptions.LastViewed,
    };
  }

  getLabelList(recipe: RecipeSummaryLite) {
    return recipe.recipeLabels
      .map((recipeLabel) => recipeLabel.label.title)
      .join(", ");
  }

  private isFromAnotherUser(recipe: RecipeSummaryLite): boolean {
    const myProfileValue = this.myProfile();
    if (!myProfileValue) return false;
    return !this.userId && myProfileValue.id !== recipe.userId;
  }

  getRecipeBadgeHandle(recipe: RecipeSummaryLite): string | undefined {
    if (!this.isFromAnotherUser(recipe)) return undefined;
    return this.friendsById?.[recipe.userId]?.handle ?? undefined;
  }

  isFromSharedCollection(recipe: RecipeSummaryLite): boolean {
    if (!this.isFromAnotherUser(recipe)) return false;
    return !this.friendsById?.[recipe.userId]?.handle;
  }

  getShouldShowLabelChips() {
    return (
      this.labels.length &&
      !this.userId &&
      this.preferences[this.preferenceKeys.ShowLabelChips] &&
      this.folder === "main"
    );
  }

  async showSearchFilter(event: Event) {
    const modal = await this.popoverCtrl.create({
      event,
      component: HomeSearchFilterPopoverPage,
      componentProps: {
        contextUserId: this.myProfile()?.id || null,
        guestMode: !!this.userId,
        labels: this.labels,
        selectedLabels: this.selectedLabels,
        ratingFilter: this.ratingFilter,
        nutritionFilter: this.nutritionFilter,
        availableCourses: this.availableCourses,
        selectedCourses: this.selectedCourses,
        availableCategories: this.availableCategories,
        selectedCategories: this.selectedCategories,
        favoritesOnly: this.favoritesOnly,
      },
    });

    await modal.present();
    const { data } = await modal.onDidDismiss();

    if (!data) return;

    if (data.selectedLabels) this.selectedLabels = data.selectedLabels;
    if (data.ratingFilter) this.ratingFilter = data.ratingFilter;
    if (data.nutritionFilter) this.nutritionFilter = data.nutritionFilter;
    if (data.selectedCourses) this.selectedCourses = data.selectedCourses;
    if (data.selectedCategories)
      this.selectedCategories = data.selectedCategories;
    if (typeof data.favoritesOnly === "boolean")
      this.favoritesOnly = data.favoritesOnly;
    this.syncFiltersToUrl();
    if (data.refreshSearch) this.resetAndLoadAll();
  }

  get activeFilterCount(): number {
    return (
      this.selectedLabels.length +
      this.selectedCourses.length +
      this.selectedCategories.length +
      (this.favoritesOnly ? 1 : 0) +
      this.ratingFilter.length +
      countActiveNutritionRanges(this.nutritionFilter)
    );
  }

  get hasAnyFilter(): boolean {
    return (
      this.selectedLabels.length > 0 ||
      this.selectedCourses.length > 0 ||
      this.selectedCategories.length > 0 ||
      this.favoritesOnly ||
      this.ratingFilter.length > 0 ||
      this.hasActiveNutritionFilter
    );
  }

  get shouldShowLastMadeOnCards(): boolean {
    return (
      this.preferences[this.preferenceKeys.ShowLastMade] ||
      this.groupBy === MyRecipesGroupByOptions.LastMade
    );
  }

  get shouldShowLastViewedOnCards(): boolean {
    return (
      this.preferences[this.preferenceKeys.ShowLastViewed] ||
      this.groupBy === MyRecipesGroupByOptions.LastViewed
    );
  }

  get hasActiveNutritionFilter(): boolean {
    return countActiveNutritionRanges(this.nutritionFilter) > 0;
  }

  private activeNutritionFilter(): NutritionFilter | undefined {
    return this.hasActiveNutritionFilter ? this.nutritionFilter : undefined;
  }
}
