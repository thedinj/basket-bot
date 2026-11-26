import type { RecipeWithDetails } from "@basket-bot/core";
import { describe, expect, it } from "vitest";
import {
    DEFAULT_FILTERS,
    DEFAULT_SORT,
    countActiveFilters,
    countRecipeGaps,
    describeActiveFilters,
    filterAndSortRecipes,
    matchesRecipeFilters,
    matchesRecipeSearch,
    matchesRecipeSearchFuzzy,
    recipeFiltersToSlotFilters,
    slotFiltersToRecipeFilters,
    sortRecipes,
    type RecipeFilters,
} from "./recipeSearch";

const makeRecipe = (overrides: Partial<RecipeWithDetails> = {}): RecipeWithDetails =>
    ({
        id: "r1",
        householdId: "h1",
        name: "Chicken Parmesan",
        description: null,
        steps: null,
        source: null,
        sourceUrl: null,
        isHidden: false,
        isPoolExcluded: false,
        cookingTimeMinutes: null,
        tags: [],
        ingredients: [],
        createdById: "u1",
        updatedById: "u1",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        ...overrides,
    }) as RecipeWithDetails;

const filters = (
    overrides: Partial<Omit<RecipeFilters, "tagIds">> & { tagIds?: string[] } = {}
): RecipeFilters => ({
    ...DEFAULT_FILTERS,
    ...overrides,
    tagIds: new Set(overrides.tagIds ?? []),
});

describe("matchesRecipeSearch", () => {
    it("matches a substring of the name", () => {
        expect(matchesRecipeSearch(makeRecipe(), "parme")).toBe(true);
    });

    it("matches the source when the name does not", () => {
        const recipe = makeRecipe({ source: "Grandma's Cookbook" });
        expect(matchesRecipeSearch(recipe, "cookbook")).toBe(true);
    });

    it("is case insensitive", () => {
        expect(matchesRecipeSearch(makeRecipe(), "CHICKEN")).toBe(true);
    });

    it("treats plurals and singulars as the same word", () => {
        expect(matchesRecipeSearch(makeRecipe({ name: "Apple Crisp" }), "apples")).toBe(true);
    });

    it("matches everything for an empty or whitespace query", () => {
        expect(matchesRecipeSearch(makeRecipe(), "")).toBe(true);
        expect(matchesRecipeSearch(makeRecipe(), "   ")).toBe(true);
    });

    it("does not throw on a null source", () => {
        expect(matchesRecipeSearch(makeRecipe({ source: null }), "cookbook")).toBe(false);
    });

    it("rejects an unrelated query", () => {
        expect(matchesRecipeSearch(makeRecipe(), "lasagna")).toBe(false);
    });
});

describe("matchesRecipeSearchFuzzy", () => {
    it("finds a recipe despite a misspelled word", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "chiken")).toBe(true);
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "parmesian")).toBe(true);
    });

    it("handles a misspelling in a multi-word query", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "chiken parmesan")).toBe(true);
    });

    it("finds a misspelled name with a different word count", () => {
        const recipe = makeRecipe({ name: "Spaghetti Bolognese" });
        expect(matchesRecipeSearchFuzzy(recipe, "spagetti")).toBe(true);
    });

    it("still matches plain substrings", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "chicken")).toBe(true);
    });

    it("rejects an unrelated query", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "salad")).toBe(false);
    });

    it("rejects a merely similar-looking word", () => {
        const recipe = makeRecipe({ name: "Beer Braised Ribs" });
        expect(matchesRecipeSearchFuzzy(recipe, "beef")).toBe(false);
    });

    it("does not fuzzy match on a query token too short to score meaningfully", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe({ name: "Pasta Bake" }), "ch")).toBe(false);
    });

    it("still finds a recipe whose name contains digits", () => {
        const recipe = makeRecipe({ name: "15 Minute Pasta" });
        expect(matchesRecipeSearchFuzzy(recipe, "pasta")).toBe(true);
        expect(matchesRecipeSearchFuzzy(recipe, "15")).toBe(true);
    });

    it("requires every query token to match something", () => {
        expect(matchesRecipeSearchFuzzy(makeRecipe(), "chiken lasagna")).toBe(false);
    });
});

describe("matchesRecipeFilters", () => {
    const tagged = makeRecipe({
        tags: [{ id: "t1" }, { id: "t2" }],
    } as Partial<RecipeWithDetails>);

    it("matches any selected tag in 'any' mode", () => {
        expect(
            matchesRecipeFilters(tagged, filters({ tagIds: ["t2", "t9"], tagMode: "any" }))
        ).toBe(true);
    });

    it("requires every selected tag in 'all' mode", () => {
        expect(
            matchesRecipeFilters(tagged, filters({ tagIds: ["t1", "t2"], tagMode: "all" }))
        ).toBe(true);
        expect(
            matchesRecipeFilters(tagged, filters({ tagIds: ["t1", "t9"], tagMode: "all" }))
        ).toBe(false);
    });

    it("keeps a recipe within the max cooking time", () => {
        const recipe = makeRecipe({ cookingTimeMinutes: 20 });
        expect(matchesRecipeFilters(recipe, filters({ maxCookingTimeMinutes: 30 }))).toBe(true);
        expect(matchesRecipeFilters(recipe, filters({ maxCookingTimeMinutes: 15 }))).toBe(false);
    });

    it("excludes a recipe with an unknown cooking time when a time filter is active", () => {
        const recipe = makeRecipe({ cookingTimeMinutes: null });
        expect(matchesRecipeFilters(recipe, filters({ maxCookingTimeMinutes: 30 }))).toBe(false);
        expect(matchesRecipeFilters(recipe, filters())).toBe(true);
    });

    it("applies each randomizer pool state", () => {
        const excluded = makeRecipe({ isPoolExcluded: true });
        const inPool = makeRecipe({ isPoolExcluded: false });
        expect(matchesRecipeFilters(excluded, filters({ pool: "in" }))).toBe(false);
        expect(matchesRecipeFilters(inPool, filters({ pool: "in" }))).toBe(true);
        expect(matchesRecipeFilters(excluded, filters({ pool: "excluded" }))).toBe(true);
        expect(matchesRecipeFilters(inPool, filters({ pool: "excluded" }))).toBe(false);
        expect(matchesRecipeFilters(excluded, filters())).toBe(true);
    });

    it("applies each instructions state, treating blank steps as missing", () => {
        const blank = makeRecipe({ steps: "   " });
        const written = makeRecipe({ steps: "Preheat." });
        expect(matchesRecipeFilters(blank, filters({ steps: "yes" }))).toBe(false);
        expect(matchesRecipeFilters(written, filters({ steps: "yes" }))).toBe(true);
        expect(matchesRecipeFilters(blank, filters({ steps: "no" }))).toBe(true);
        expect(matchesRecipeFilters(written, filters({ steps: "no" }))).toBe(false);
    });

    it("counts either a source name or a source URL as having a source", () => {
        const none = makeRecipe({ source: " ", sourceUrl: null });
        const named = makeRecipe({ source: "Grandma" });
        const linked = makeRecipe({ sourceUrl: "https://example.com/r" });
        expect(matchesRecipeFilters(none, filters({ source: "no" }))).toBe(true);
        expect(matchesRecipeFilters(named, filters({ source: "no" }))).toBe(false);
        expect(matchesRecipeFilters(linked, filters({ source: "no" }))).toBe(false);
        expect(matchesRecipeFilters(linked, filters({ source: "yes" }))).toBe(true);
        expect(matchesRecipeFilters(none, filters({ source: "yes" }))).toBe(false);
    });

    it("applies each ingredients state", () => {
        const ing = (over: Partial<RecipeWithDetails["ingredients"][number]>) =>
            ({
                id: "i",
                excluded: false,
                isUnsure: null,
                ...over,
            }) as RecipeWithDetails["ingredients"][number];
        const empty = makeRecipe({ ingredients: [] });
        const sure = makeRecipe({ ingredients: [ing({})] });
        const unsure = makeRecipe({ ingredients: [ing({ isUnsure: true })] });
        // An excluded ingredient never reaches the list, so its doubt doesn't need review.
        const excludedUnsure = makeRecipe({
            ingredients: [ing({ isUnsure: true, excluded: true })],
        });
        expect(matchesRecipeFilters(empty, filters({ ingredients: "none" }))).toBe(true);
        expect(matchesRecipeFilters(sure, filters({ ingredients: "none" }))).toBe(false);
        expect(matchesRecipeFilters(sure, filters({ ingredients: "yes" }))).toBe(true);
        expect(matchesRecipeFilters(empty, filters({ ingredients: "yes" }))).toBe(false);
        expect(matchesRecipeFilters(unsure, filters({ ingredients: "unsure" }))).toBe(true);
        expect(matchesRecipeFilters(sure, filters({ ingredients: "unsure" }))).toBe(false);
        expect(matchesRecipeFilters(excludedUnsure, filters({ ingredients: "unsure" }))).toBe(
            false
        );
    });

    it("keeps only recipes with no tags when untagged is on", () => {
        expect(matchesRecipeFilters(makeRecipe(), filters({ untagged: true }))).toBe(true);
        expect(matchesRecipeFilters(tagged, filters({ untagged: true }))).toBe(false);
    });

    it("keeps only recipes with no cook time when unknown time is on", () => {
        expect(
            matchesRecipeFilters(
                makeRecipe({ cookingTimeMinutes: null }),
                filters({ cookTimeUnknown: true })
            )
        ).toBe(true);
        expect(
            matchesRecipeFilters(
                makeRecipe({ cookingTimeMinutes: 20 }),
                filters({ cookTimeUnknown: true })
            )
        ).toBe(false);
    });
});

describe("countRecipeGaps", () => {
    it("counts what each missing option selects on its own", () => {
        const recipes = [
            makeRecipe({ id: "a", steps: "Stir.", cookingTimeMinutes: 10 }),
            makeRecipe({ id: "b", isPoolExcluded: true }),
            makeRecipe({ id: "c", tags: [{ id: "t1" }] } as Partial<RecipeWithDetails>),
        ];
        expect(countRecipeGaps(recipes)).toEqual({
            untagged: 2,
            cookTimeUnknown: 2,
            poolExcluded: 1,
            stepsMissing: 2,
            sourceMissing: 3,
            ingredientsNone: 3,
            ingredientsUnsure: 0,
        });
    });
});

describe("sortRecipes", () => {
    it("sorts unknown cooking times last in both directions", () => {
        const recipes = [
            makeRecipe({ id: "a", cookingTimeMinutes: null }),
            makeRecipe({ id: "b", cookingTimeMinutes: 30 }),
            makeRecipe({ id: "c", cookingTimeMinutes: 10 }),
        ];
        expect(sortRecipes(recipes, { by: "cookTime", dir: "asc" }).map((r) => r.id)).toEqual([
            "c",
            "b",
            "a",
        ]);
        expect(sortRecipes(recipes, { by: "cookTime", dir: "desc" }).map((r) => r.id)).toEqual([
            "b",
            "c",
            "a",
        ]);
    });

    it("sorts by last edit", () => {
        const recipes = [
            makeRecipe({ id: "old", updatedAt: "2026-01-01T00:00:00.000Z" }),
            makeRecipe({ id: "new", updatedAt: "2026-03-01T00:00:00.000Z" }),
        ];
        expect(sortRecipes(recipes, { by: "updatedAt", dir: "desc" }).map((r) => r.id)).toEqual([
            "new",
            "old",
        ]);
    });

    it("does not mutate the input array", () => {
        const recipes = [makeRecipe({ id: "b", name: "B" }), makeRecipe({ id: "a", name: "A" })];
        sortRecipes(recipes, DEFAULT_SORT);
        expect(recipes.map((r) => r.id)).toEqual(["b", "a"]);
    });
});

describe("filterAndSortRecipes", () => {
    it("applies search and filters together, then sorts", () => {
        const recipes = [
            makeRecipe({ id: "a", name: "Chicken Soup", cookingTimeMinutes: 45 }),
            makeRecipe({ id: "b", name: "Chicken Salad", cookingTimeMinutes: 10 }),
            makeRecipe({ id: "c", name: "Beef Stew", cookingTimeMinutes: 20 }),
        ];
        const result = filterAndSortRecipes(recipes, {
            query: "chiken",
            filters: filters({ maxCookingTimeMinutes: 30 }),
            sort: DEFAULT_SORT,
        });
        expect(result.map((r) => r.id)).toEqual(["b"]);
    });
});

describe("countActiveFilters", () => {
    it("counts each active filter and a non-default sort", () => {
        expect(countActiveFilters(filters(), DEFAULT_SORT)).toBe(0);
        expect(countActiveFilters(filters({ tagIds: ["t1"] }), DEFAULT_SORT)).toBe(1);
        expect(
            countActiveFilters(filters({ tagIds: ["t1"], steps: "yes" }), {
                by: "cookTime",
                dir: "asc",
            })
        ).toBe(3);
    });

    it("ignores filters the surface does not expose", () => {
        // The planner pins the pool, so it must not show up as a clearable filter.
        const pinned = filters({ pool: "in", tagIds: ["t1"] });
        expect(countActiveFilters(pinned, DEFAULT_SORT)).toBe(2);
        expect(countActiveFilters(pinned, DEFAULT_SORT, ["sort", "time", "tags"])).toBe(1);
    });

    it("never offers untagged or unknown-time chips on a surface without them", () => {
        const f = filters({ untagged: true, cookTimeUnknown: true });
        expect(countActiveFilters(f, DEFAULT_SORT)).toBe(2);
        expect(countActiveFilters(f, DEFAULT_SORT, ["time", "tags"])).toBe(0);
    });
});

describe("describeActiveFilters", () => {
    it("labels each chip and clears only its own filter", () => {
        const f = filters({ pool: "excluded", steps: "no", untagged: true });
        const chips = describeActiveFilters(f, { by: "updatedAt", dir: "desc" });
        expect(chips.map((c) => c.label)).toEqual(["Untagged", "Excluded", "No steps", "Edited ↓"]);

        const steps = chips.find((c) => c.key === "steps")!;
        expect(steps.kind).toBe("filter");
        if (steps.kind === "filter") {
            expect(steps.cleared.steps).toBe("any");
            expect(steps.cleared.pool).toBe("excluded");
            expect(steps.cleared.untagged).toBe(true);
        }

        const sort = chips.find((c) => c.key === "sort")!;
        expect(sort.cleared).toEqual(DEFAULT_SORT);
    });
});

describe("slot filter adapters", () => {
    it("pins tagMode to 'all', matching the server's reroll", () => {
        const result = slotFiltersToRecipeFilters({
            tagIds: ["t1", "t2"],
            maxCookingTimeMinutes: 30,
        });
        expect(result.tagMode).toBe("all");
        expect([...result.tagIds]).toEqual(["t1", "t2"]);
        expect(result.maxCookingTimeMinutes).toBe(30);
    });

    it("round-trips the persisted fields without loss", () => {
        const slot = { tagIds: ["t1"], maxCookingTimeMinutes: 45 };
        expect(recipeFiltersToSlotFilters(slotFiltersToRecipeFilters(slot))).toEqual(slot);
    });
});
