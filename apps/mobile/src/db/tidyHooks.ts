import type { ApplyTidyFixRequest, TidySuggestion } from "@basket-bot/core";
import {
    skipToken,
    useQueryClient,
    useMutation as useTanstackMutation,
    useQuery as useTanstackQuery,
    useSuspenseQuery,
} from "@tanstack/react-query";
import { tidyApi } from "../lib/api/tidy";
import { queryKeys } from "./queryKeys";

/**
 * Diagnostics ("Tidy Up" in code) hooks. Cascades are pinned in `tidyCascade.test.ts` and
 * documented in `docs/CACHE_KEYS.md`.
 *
 * The report is never invalidated by ordinary item edits elsewhere in the app (it would have to
 * be added to every item mutation's cascade for a screen that is rarely open), so it refetches
 * whenever the Diagnostics screen mounts instead (`staleTime: 0`, the default).
 */

/** For the menu's count pill: never suspends, so the menu renders before the report arrives. */
export function useTidyReport() {
    return useTanstackQuery({
        queryKey: queryKeys.tidy.report(),
        queryFn: () => tidyApi.getReport(),
    });
}

export function useTidyReportSuspense() {
    return useSuspenseQuery({
        queryKey: queryKeys.tidy.report(),
        queryFn: () => tidyApi.getReport(),
    });
}

/**
 * What the user's stores already call things. Slow-moving, so cached a few minutes. Exported as
 * options too, for flows that need it imperatively (`queryClient.fetchQuery`) mid-import.
 */
export const itemVocabularyQueryOptions = () => ({
    queryKey: queryKeys.tidy.vocabulary(),
    queryFn: async () => (await tidyApi.getVocabulary()).names,
    staleTime: 5 * 60 * 1000,
});

export function useItemVocabulary(enabled = true) {
    return useTanstackQuery({ ...itemVocabularyQueryOptions(), enabled });
}

/** What the last AI scan found and its batch tally. Written by `useTidyAiScan`, never fetched. */
export type TidyAiScanState = {
    suggestions: TidySuggestion[];
    /** Calls that failed; their part of the scan is missing. */
    failures: number;
    /** Calls made. */
    calls: number;
    /** The user stopped it part-way; the suggestions cover what finished. */
    stopped: boolean;
    /** Recipe lines the AI judged; its verdict replaces the rules' suggestion for them. */
    reviewedIngredientIds: string[];
    finishedAt: string;
};

/**
 * The last AI scan's results, held for the session so closing and reopening Diagnostics doesn't
 * throw away calls already paid for. Populated with `setQueryData`; `skipToken` means it is
 * never fetched.
 */
export function useTidyAiScanResults() {
    return useTanstackQuery<TidyAiScanState>({
        queryKey: queryKeys.tidy.aiScan(),
        queryFn: skipToken,
        staleTime: Infinity,
        gcTime: Infinity,
    });
}

type ItemFix = Extract<ApplyTidyFixRequest, { kind: "mergeItems" | "renameItem" }>;
type ShoppingNameFix = Extract<ApplyTidyFixRequest, { kind: "setShoppingName" }>;

/**
 * Accept a merge or rename. Names and rows change, so everything that shows a store's items —
 * the list included — goes stale, plus the obliteration candidates (a merge can make an item
 * placed, or remove one) and the vocabulary.
 */
export function useApplyTidyItemFix() {
    const queryClient = useQueryClient();

    return useTanstackMutation({
        mutationFn: (fix: ItemFix) => tidyApi.applyFix(fix),
        meta: { operation: "repair item name" },
        onSuccess: (_, fix) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.report() });
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.vocabulary() });
            queryClient.invalidateQueries({ queryKey: queryKeys.items.byStore(fix.storeId) });
            queryClient.invalidateQueries({ queryKey: queryKeys.items.withDetails(fix.storeId) });
            queryClient.invalidateQueries({ queryKey: queryKeys.items.orphans(fix.storeId) });
            queryClient.invalidateQueries({
                queryKey: queryKeys.storeItemSearch.byStore(fix.storeId),
            });
            queryClient.invalidateQueries({
                queryKey: queryKeys.shoppingListItems.byStore(fix.storeId),
            });
        },
    });
}

/**
 * Accept a recipe shopping name. Like any ingredient edit it must refresh both the recipe and
 * the household's recipe list (which carries full ingredient details).
 */
export function useApplyTidyShoppingName() {
    const queryClient = useQueryClient();

    return useTanstackMutation({
        mutationFn: (fix: ShoppingNameFix) => tidyApi.applyFix(fix),
        meta: { operation: "set shopping name" },
        onSuccess: (_, fix) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.report() });
            queryClient.invalidateQueries({
                queryKey: queryKeys.recipes.detail(fix.householdId, fix.recipeId),
            });
            queryClient.invalidateQueries({
                queryKey: queryKeys.recipes.byHousehold(fix.householdId),
            });
        },
    });
}

export function useDismissTidySuggestion() {
    const queryClient = useQueryClient();

    return useTanstackMutation({
        mutationFn: ({ key }: { key: string }) => tidyApi.dismiss(key),
        meta: { operation: "dismiss suggestion" },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.report() });
        },
    });
}

export function useRestoreTidyDismissals() {
    const queryClient = useQueryClient();

    return useTanstackMutation({
        mutationFn: () => tidyApi.restoreDismissed(),
        meta: { operation: "restore dismissed suggestions" },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.report() });
        },
    });
}

/** Forgetting a remembered name changes resolution only; nothing on screen shows it but the report. */
export function useDeleteItemAlias() {
    const queryClient = useQueryClient();

    return useTanstackMutation({
        mutationFn: ({ aliasId }: { aliasId: string }) => tidyApi.deleteAlias(aliasId),
        meta: { operation: "forget remembered name" },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.tidy.report() });
        },
    });
}
