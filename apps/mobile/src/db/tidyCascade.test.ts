import { beforeEach, describe, expect, it, vi } from "vitest";
import { configureHarness, harness } from "./testSupport/hookHarness";
import { queryKeys } from "./queryKeys";

/**
 * The Diagnostics ("Tidy Up") rows of `docs/CACHE_KEYS.md` §2, made executable — the companion
 * to `cacheCascade.test.ts` (store domain) and `mealsCascade.test.ts` (recipes/plans).
 *
 * The cascade worth pinning: an accepted merge or rename changes item names a store's list,
 * editors, autocomplete and obliteration screen all show, so it reaches every one of those for
 * that store — and a shopping-name fix is an ingredient edit, so it reaches the recipe list as
 * well as the recipe.
 */

vi.mock("@tanstack/react-query", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@tanstack/react-query")>();
    const { harness: h } = await import("./testSupport/hookHarness");
    return {
        ...actual,
        useQueryClient: () => h.client,
        useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
        useSuspenseQuery: () => ({ data: undefined }),
        useMutation: (options: never) => h.register(options),
    };
});

vi.mock("../lib/api/tidy", () => ({
    tidyApi: {
        getReport: vi.fn().mockResolvedValue({}),
        getScanInput: vi.fn().mockResolvedValue({}),
        getVocabulary: vi.fn().mockResolvedValue({ names: [] }),
        applyFix: vi.fn().mockResolvedValue(undefined),
        dismiss: vi.fn().mockResolvedValue(undefined),
        restoreDismissed: vi.fn().mockResolvedValue(0),
        deleteAlias: vi.fn().mockResolvedValue(undefined),
    },
}));

import { QueryClient } from "@tanstack/react-query";
configureHarness(QueryClient);

import * as tidyHooks from "./tidyHooks";

const STORE = "store-1";
const HOUSEHOLD = "household-1";
const RECIPE = "recipe-1";

type AnyMutationHook = () => { mutateAsync: (variables: never) => Promise<unknown> };

const itemFixInvalidates = [
    queryKeys.tidy.report(),
    queryKeys.tidy.vocabulary(),
    queryKeys.items.byStore(STORE),
    queryKeys.items.withDetails(STORE),
    queryKeys.items.orphans(STORE),
    queryKeys.storeItemSearch.byStore(STORE),
    queryKeys.shoppingListItems.byStore(STORE),
];

const CASCADES: { name: string; hook: AnyMutationHook; vars: unknown; invalidates: unknown[][] }[] =
    [
        {
            name: "useApplyTidyItemFix",
            hook: tidyHooks.useApplyTidyItemFix,
            vars: {
                kind: "mergeItems",
                storeId: STORE,
                itemIds: ["a", "b"],
                intoItemId: "a",
                canonicalName: "Lemon",
            },
            invalidates: itemFixInvalidates,
        },
        {
            name: "useApplyTidyShoppingName",
            hook: tidyHooks.useApplyTidyShoppingName,
            vars: {
                kind: "setShoppingName",
                householdId: HOUSEHOLD,
                recipeId: RECIPE,
                ingredientId: "ingredient-1",
                shoppingName: "Onion",
            },
            invalidates: [
                queryKeys.tidy.report(),
                queryKeys.recipes.detail(HOUSEHOLD, RECIPE),
                queryKeys.recipes.byHousehold(HOUSEHOLD),
            ],
        },
        {
            name: "useDismissTidySuggestion",
            hook: tidyHooks.useDismissTidySuggestion,
            vars: { key: "merge:store-1:a,b" },
            invalidates: [queryKeys.tidy.report()],
        },
        {
            name: "useRestoreTidyDismissals",
            hook: tidyHooks.useRestoreTidyDismissals,
            vars: undefined,
            invalidates: [queryKeys.tidy.report()],
        },
        {
            name: "useDeleteItemAlias",
            hook: tidyHooks.useDeleteItemAlias,
            vars: { aliasId: "alias-1" },
            invalidates: [queryKeys.tidy.report()],
        },
    ];

const NON_MUTATION_HOOKS = new Set([
    "useTidyReport",
    "useTidyReportSuspense",
    "useItemVocabulary",
    "useTidyAiScanResults",
]);

const asSortedJson = (keys: unknown[][]): string[] => keys.map((k) => JSON.stringify(k)).sort();

describe("tidy mutation cache cascades", () => {
    beforeEach(() => {
        harness.reset();
    });

    it.each(CASCADES.map((c) => [c.name, c] as const))(
        "%s invalidates exactly its documented keys",
        async (_name, cascade) => {
            const mutation = cascade.hook();
            const mutateAsync = mutation.mutateAsync as (variables: unknown) => Promise<unknown>;
            await mutateAsync(cascade.vars);

            const actual = [
                ...harness.invalidatedIn("success"),
                ...harness.invalidatedIn("settled"),
            ].sort();

            expect([...new Set(actual)]).toEqual([...new Set(asSortedJson(cascade.invalidates))]);
        }
    );

    it("a rename invalidates the same store keys as a merge", async () => {
        const mutation = tidyHooks.useApplyTidyItemFix();
        const mutateAsync = mutation.mutateAsync as (variables: unknown) => Promise<unknown>;
        await mutateAsync({ kind: "renameItem", storeId: STORE, itemId: "a", name: "Fresh thyme" });

        expect([...new Set(harness.invalidatedIn("success"))].sort()).toEqual(
            asSortedJson(itemFixInvalidates)
        );
    });
});

describe("tidy cascade coverage", () => {
    it("documents a cascade for every mutation hook", () => {
        const mutationHooks = Object.entries(tidyHooks)
            .filter(([name, value]) => name.startsWith("use") && typeof value === "function")
            .map(([name]) => name)
            .filter((name) => !NON_MUTATION_HOOKS.has(name))
            .sort();

        expect(mutationHooks).toEqual(CASCADES.map((c) => c.name).sort());
    });
});
