import type { RecipeWithDetails } from "@basket-bot/core";
import { compareTwoStrings } from "string-similarity";
import { normalizeForSearch } from "./stringUtils";

/**
 * Shared recipe search, filtering and sorting.
 *
 * This used to live in three places — the Recipes page, the meal-plan wizard's per-slot
 * filter, and the recipe picker modal — which had drifted apart: only one of them searched
 * `source`, none of them normalized plurals, and they disagreed about whether a recipe with
 * an unknown cooking time survives a max-cook-time filter. The backend's own rule
 * (`recipeRepo.ts`: recipes with a null `cookingTimeMinutes` fail the filter) is the one
 * encoded here, so the client and the server now select the same candidate set.
 */

/** A tri-state filter on whether a recipe has something: don't care, must have, must lack. */
export type Presence = "any" | "yes" | "no";

export interface RecipeFilters {
    tagIds: Set<string>;
    /** Only recipes with no tags at all. Never combined with `tagIds` — the setters clear one. */
    untagged: boolean;
    tagMode: "any" | "all";
    maxCookingTimeMinutes: number | null;
    /** Only recipes with no cook time. Never combined with `maxCookingTimeMinutes`. */
    cookTimeUnknown: boolean;
    pool: "any" | "in" | "excluded";
    steps: Presence;
    /** "yes" means a non-blank `source` or `sourceUrl`. */
    source: Presence;
    /** "unsure" means at least one non-excluded ingredient flagged `isUnsure`. */
    ingredients: "any" | "yes" | "none" | "unsure";
}

export interface RecipeSort {
    by: "name" | "cookTime" | "ingredientCount" | "dateAdded" | "updatedAt";
    dir: "asc" | "desc";
}

export const DEFAULT_FILTERS: RecipeFilters = {
    tagIds: new Set(),
    untagged: false,
    tagMode: "any",
    maxCookingTimeMinutes: null,
    cookTimeUnknown: false,
    pool: "any",
    steps: "any",
    source: "any",
    ingredients: "any",
};

export const DEFAULT_SORT: RecipeSort = { by: "name", dir: "asc" };

/**
 * The filter controls a surface chooses to offer. A surface that pins a filter (the meal
 * planner pins `pool`, and `tagMode` because a plan slot can't persist it) leaves that
 * section out, which also suppresses its active-filter chip — a chip for a filter the user
 * can't change would do nothing when tapped.
 *
 * `untagged` and `timeUnknown` are options *within* the tags and time sections, listed
 * separately because the meal-plan wizard persists its slot filters server-side and the
 * server's reroll can express neither of them.
 */
export type RecipeFilterSection =
    | "sort"
    | "time"
    | "timeUnknown"
    | "tags"
    | "untagged"
    | "tagMode"
    | "pool"
    | "steps"
    | "source"
    | "ingredients";

export const ALL_FILTER_SECTIONS: readonly RecipeFilterSection[] = [
    "sort",
    "time",
    "timeUnknown",
    "tags",
    "untagged",
    "tagMode",
    "pool",
    "steps",
    "source",
    "ingredients",
];

/** The meal-plan wizard's persisted per-slot filter shape (`planSlotSchema`). */
export interface SlotFilters {
    tagIds: string[];
    maxCookingTimeMinutes: number | null;
}

/**
 * Minimum Dice-coefficient similarity for two word tokens to count as the same word.
 *
 * 0.7 comfortably clears real misspellings ("chiken"/"chicken" scores 0.73,
 * "spagetti"/"spaghetti" 0.80) while rejecting merely similar-looking words
 * ("beef"/"beer" scores 0.67, "pasta"/"pesto" 0.25).
 */
export const RECIPE_FUZZY_THRESHOLD = 0.7;

/** Below this length a token has too few bigrams for a similarity score to mean anything. */
const MIN_FUZZY_TOKEN_LENGTH = 3;

type SearchableRecipe = Pick<RecipeWithDetails, "name" | "source">;
type FilterableRecipe = Pick<
    RecipeWithDetails,
    | "tags"
    | "cookingTimeMinutes"
    | "isPoolExcluded"
    | "steps"
    | "source"
    | "sourceUrl"
    | "ingredients"
>;
type SortableRecipe = Pick<
    RecipeWithDetails,
    "name" | "cookingTimeMinutes" | "ingredients" | "createdAt" | "updatedAt"
>;

const hasText = (value: string | null | undefined): boolean => !!value?.trim();

const matchesPresence = (presence: Presence, has: boolean): boolean =>
    presence === "any" || (presence === "yes") === has;

function tokenize(value: string): string[] {
    return normalizeForSearch(value).split(" ").filter(Boolean);
}

/**
 * Plain substring search over name and source.
 *
 * `normalizeForSearch` is applied to both sides, per its own contract, so "apples" finds
 * "Apple Crisp". An empty query matches everything, so callers don't need their own guard.
 */
export function matchesRecipeSearch(recipe: SearchableRecipe, query: string): boolean {
    const q = normalizeForSearch(query);
    if (!q) return true;
    if (normalizeForSearch(recipe.name).includes(q)) return true;
    return recipe.source ? normalizeForSearch(recipe.source).includes(q) : false;
}

/**
 * Compare single words, tolerating misspellings.
 *
 * Deliberately not `fuzzyMatch` from `stringMatch.ts`: that compares whole strings, so a
 * one-word query scores near zero against a multi-word recipe name, and it rejects anything
 * containing a digit outright — which would make "15 Minute Pasta" unfindable. The digit
 * rule still applies per token, for the reason given there: shared prefixes make numbered
 * strings ("Aisle 1"/"Aisle 2") score misleadingly high.
 */
function tokensMatch(queryToken: string, nameToken: string): boolean {
    if (queryToken === nameToken) return true;
    if (/\d/.test(queryToken) || /\d/.test(nameToken)) return false;
    if (queryToken.length < MIN_FUZZY_TOKEN_LENGTH) return false;
    return compareTwoStrings(queryToken, nameToken) >= RECIPE_FUZZY_THRESHOLD;
}

/**
 * Substring search with a typo-tolerant fallback, so a bad speller still finds their recipe.
 *
 * Substring stays authoritative — fuzzy matching only runs on recipes it rejected, and only
 * against the name (a misspelled `source` is not worth the false positives it would add).
 * Matching is pass/fail rather than scored, so the caller's chosen sort order still governs
 * the result list.
 */
export function matchesRecipeSearchFuzzy(recipe: SearchableRecipe, query: string): boolean {
    if (matchesRecipeSearch(recipe, query)) return true;

    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) return true;

    const nameTokens = tokenize(recipe.name);
    return queryTokens.every((qTok) => nameTokens.some((nTok) => tokensMatch(qTok, nTok)));
}

export function matchesRecipeFilters(recipe: FilterableRecipe, filters: RecipeFilters): boolean {
    if (filters.untagged && recipe.tags.length > 0) return false;
    if (filters.tagIds.size > 0) {
        const matchesTags =
            filters.tagMode === "any"
                ? recipe.tags.some((t) => filters.tagIds.has(t.id))
                : [...filters.tagIds].every((id) => recipe.tags.some((t) => t.id === id));
        if (!matchesTags) return false;
    }

    // Recipes with null cookingTimeMinutes are excluded when a time filter is active —
    // unknown cook time might be 3 hours, so we can't promise it fits. The backend's
    // reroll applies the same rule, so both sides pick from the same set.
    if (filters.maxCookingTimeMinutes !== null) {
        if (recipe.cookingTimeMinutes === null) return false;
        if (recipe.cookingTimeMinutes > filters.maxCookingTimeMinutes) return false;
    }
    if (filters.cookTimeUnknown && recipe.cookingTimeMinutes !== null) return false;

    if (filters.pool === "in" && recipe.isPoolExcluded) return false;
    if (filters.pool === "excluded" && !recipe.isPoolExcluded) return false;

    if (!matchesPresence(filters.steps, hasText(recipe.steps))) return false;
    if (!matchesPresence(filters.source, hasText(recipe.source) || hasText(recipe.sourceUrl)))
        return false;

    switch (filters.ingredients) {
        case "yes":
            if (recipe.ingredients.length === 0) return false;
            break;
        case "none":
            if (recipe.ingredients.length > 0) return false;
            break;
        case "unsure":
            if (!recipe.ingredients.some((i) => !i.excluded && i.isUnsure)) return false;
            break;
    }

    return true;
}

/**
 * How many recipes each "something is missing" option would select on its own, out of the
 * whole list, so the sheet can show how much cleanup is left before the user taps. Built on
 * `matchesRecipeFilters` itself so a count can never disagree with what its option selects.
 */
export function countRecipeGaps(recipes: FilterableRecipe[]) {
    const count = (overrides: Partial<RecipeFilters>) =>
        recipes.filter((r) => matchesRecipeFilters(r, { ...DEFAULT_FILTERS, ...overrides })).length;
    return {
        untagged: count({ untagged: true }),
        cookTimeUnknown: count({ cookTimeUnknown: true }),
        poolExcluded: count({ pool: "excluded" }),
        stepsMissing: count({ steps: "no" }),
        sourceMissing: count({ source: "no" }),
        ingredientsNone: count({ ingredients: "none" }),
        ingredientsUnsure: count({ ingredients: "unsure" }),
    };
}

export type RecipeGapCounts = ReturnType<typeof countRecipeGaps>;

export function sortRecipes<T extends SortableRecipe>(recipes: T[], sort: RecipeSort): T[] {
    const d = sort.dir === "asc" ? 1 : -1;
    return [...recipes].sort((a, b) => {
        switch (sort.by) {
            case "name":
                return d * a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
            case "cookTime": {
                // Unknown cook times sort last in both directions, rather than bunching at
                // whichever end the direction happens to put them.
                if (a.cookingTimeMinutes == null && b.cookingTimeMinutes == null) return 0;
                if (a.cookingTimeMinutes == null) return 1;
                if (b.cookingTimeMinutes == null) return -1;
                return d * (a.cookingTimeMinutes - b.cookingTimeMinutes);
            }
            case "ingredientCount": {
                const ca = a.ingredients.filter((i) => !i.excluded).length;
                const cb = b.ingredients.filter((i) => !i.excluded).length;
                return d * (ca - cb);
            }
            case "dateAdded":
                return d * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
            case "updatedAt":
                return d * (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
        }
    });
}

export function filterAndSortRecipes(
    recipes: RecipeWithDetails[],
    options: { query: string; filters: RecipeFilters; sort: RecipeSort }
): RecipeWithDetails[] {
    const matched = recipes.filter(
        (r) =>
            matchesRecipeSearchFuzzy(r, options.query) && matchesRecipeFilters(r, options.filters)
    );
    return sortRecipes(matched, options.sort);
}

/**
 * One removable chip per active filter, carrying the state that clearing it produces.
 *
 * The single source for both the header's chips and the filter button's badge count, so the
 * two can't drift apart as filters are added. Only filters the surface exposes are listed:
 * see {@link RecipeFilterSection}.
 */
export type ActiveFilterChip = { key: string; label: string } & (
    | { kind: "filter"; cleared: RecipeFilters }
    | { kind: "sort"; cleared: RecipeSort }
);

const SORT_CHIP_LABELS: Record<RecipeSort["by"], string> = {
    name: "Name",
    cookTime: "Time",
    ingredientCount: "Ingr.",
    dateAdded: "Added",
    updatedAt: "Edited",
};

const POOL_LABELS = { in: "In pool", excluded: "Excluded" } as const;
const STEPS_LABELS = { yes: "Has steps", no: "No steps" } as const;
const SOURCE_LABELS = { yes: "Has source", no: "No source" } as const;
const INGREDIENT_LABELS = { yes: "Has ingr.", none: "No ingr.", unsure: "Unsure ingr." } as const;

export function describeActiveFilters(
    filters: RecipeFilters,
    sort: RecipeSort,
    sections: readonly RecipeFilterSection[] = ALL_FILTER_SECTIONS
): ActiveFilterChip[] {
    const shows = (section: RecipeFilterSection) => sections.includes(section);
    const chips: ActiveFilterChip[] = [];
    const add = (key: RecipeFilterSection, label: string, cleared: Partial<RecipeFilters>) =>
        chips.push({ key, label, kind: "filter", cleared: { ...filters, ...cleared } });

    if (shows("time") && filters.maxCookingTimeMinutes !== null)
        add("time", `≤ ${filters.maxCookingTimeMinutes} min`, { maxCookingTimeMinutes: null });
    if (shows("timeUnknown") && filters.cookTimeUnknown)
        add("timeUnknown", "No cook time", { cookTimeUnknown: false });
    if (shows("tags") && filters.tagIds.size > 0)
        add("tags", `${filters.tagIds.size} ${filters.tagIds.size === 1 ? "tag" : "tags"}`, {
            tagIds: new Set(),
        });
    if (shows("untagged") && filters.untagged) add("untagged", "Untagged", { untagged: false });
    if (shows("pool") && filters.pool !== "any")
        add("pool", POOL_LABELS[filters.pool], { pool: "any" });
    if (shows("steps") && filters.steps !== "any")
        add("steps", STEPS_LABELS[filters.steps], { steps: "any" });
    if (shows("source") && filters.source !== "any")
        add("source", SOURCE_LABELS[filters.source], { source: "any" });
    if (shows("ingredients") && filters.ingredients !== "any")
        add("ingredients", INGREDIENT_LABELS[filters.ingredients], { ingredients: "any" });
    if (shows("sort") && (sort.by !== DEFAULT_SORT.by || sort.dir !== DEFAULT_SORT.dir))
        chips.push({
            key: "sort",
            label: `${SORT_CHIP_LABELS[sort.by]} ${sort.dir === "asc" ? "↑" : "↓"}`,
            kind: "sort",
            cleared: DEFAULT_SORT,
        });
    return chips;
}

export function countActiveFilters(
    filters: RecipeFilters,
    sort: RecipeSort,
    sections: readonly RecipeFilterSection[] = ALL_FILTER_SECTIONS
): number {
    return describeActiveFilters(filters, sort, sections).length;
}

/**
 * Adapt a wizard slot's persisted filters into the shared shape.
 *
 * `tagMode` is pinned to "all" because that is what the server's reroll does; the wizard
 * therefore hides the any/all control rather than offering one the server would ignore.
 */
export function slotFiltersToRecipeFilters(slot: SlotFilters): RecipeFilters {
    return {
        ...DEFAULT_FILTERS,
        tagIds: new Set(slot.tagIds),
        tagMode: "all",
        maxCookingTimeMinutes: slot.maxCookingTimeMinutes,
    };
}

export function recipeFiltersToSlotFilters(filters: RecipeFilters): SlotFilters {
    return {
        tagIds: [...filters.tagIds],
        maxCookingTimeMinutes: filters.maxCookingTimeMinutes,
    };
}
