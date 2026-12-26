import {
    MAX_NAME_LENGTH,
    normalizeItemName,
    type ApplyTidyFixRequest,
    type TidyReason,
    type TidyReport,
    type TidySuggestion,
} from "@basket-bot/core";
import type { TidyAiScanState } from "../../db/tidyHooks";

/**
 * What the user has made of a suggestion before accepting it. Every suggestion is only a
 * proposal: the name is editable, and a merge's members can be left out.
 */
export type TidyDraft = {
    name: string;
    /** Merge only: members the user unticked. */
    excludedIds: string[];
};

export const initialDraft = (suggestion: TidySuggestion): TidyDraft => ({
    name:
        suggestion.type === "merge"
            ? suggestion.canonicalName
            : suggestion.type === "rename"
              ? suggestion.suggestedName
              : suggestion.suggestedShoppingName,
    excludedIds: [],
});

/** Labels for the reason pills. Short: they sit in a 20px pill. */
export const REASON_LABELS: Record<TidyReason, string> = {
    duplicate: "Duplicate",
    "word-order": "Word order",
    "kitchen-prep": "Kitchen step",
    "extra-detail": "Extra detail",
    casing: "Capitals",
    "ai-duplicate": "Same product",
    "ai-style": "Style",
    "ai-shopping-name": "Shopping form",
};

export type TidyFixResult = { ok: true; fix: ApplyTidyFixRequest } | { ok: false; error: string };

/**
 * Turns a suggestion and the user's edits into the request that applies it, or explains why it
 * can't be applied as edited. The survivor of a merge is the member whose name the user kept
 * (so its location and history win), else the most used.
 */
export function buildTidyFix(suggestion: TidySuggestion, draft: TidyDraft): TidyFixResult {
    const name = draft.name.trim().replace(/\s+/g, " ");

    switch (suggestion.type) {
        case "merge": {
            const included = suggestion.items.filter(
                (item) => !draft.excludedIds.includes(item.id)
            );
            if (included.length < 2)
                return { ok: false, error: "Keep at least two items to merge." };
            if (!name) return { ok: false, error: "Name required." };
            if (name.length > MAX_NAME_LENGTH) return { ok: false, error: "Name too long." };
            const survivor =
                included.find((item) => normalizeItemName(item.name) === normalizeItemName(name)) ??
                included[0];
            return {
                ok: true,
                fix: {
                    kind: "mergeItems",
                    storeId: suggestion.storeId,
                    itemIds: included.map((item) => item.id),
                    intoItemId: survivor.id,
                    canonicalName: name,
                },
            };
        }

        case "rename": {
            if (!name) return { ok: false, error: "Name required." };
            if (name.length > MAX_NAME_LENGTH) return { ok: false, error: "Name too long." };
            if (name === suggestion.item.name) return { ok: false, error: "No change." };
            return {
                ok: true,
                fix: {
                    kind: "renameItem",
                    storeId: suggestion.storeId,
                    itemId: suggestion.item.id,
                    name,
                },
            };
        }

        case "shoppingName": {
            if (name.length > 255) return { ok: false, error: "Name too long." };
            const current = suggestion.currentShoppingName ?? suggestion.ingredientName;
            if (name && normalizeItemName(name) === normalizeItemName(current)) {
                return { ok: false, error: "No change." };
            }
            return {
                ok: true,
                fix: {
                    kind: "setShoppingName",
                    householdId: suggestion.householdId,
                    recipeId: suggestion.recipeId,
                    ingredientId: suggestion.ingredientId,
                    // Blank means "shop under the cooking name".
                    shoppingName: name || null,
                },
            };
        }
    }
}

/** Item ids a suggestion is about: once any of them is merged or renamed, it may be stale. */
export const suggestionItemIds = (suggestion: TidySuggestion): string[] =>
    suggestion.type === "merge"
        ? suggestion.items.map((item) => item.id)
        : suggestion.type === "rename"
          ? [suggestion.item.id, ...(suggestion.mergesInto ? [suggestion.mergesInto.id] : [])]
          : [];

/**
 * The rule report and the last AI scan as one list. For a recipe line the AI has judged, its
 * verdict replaces the rules' suggestion, including when that verdict was "leave it alone".
 */
export function combineSuggestions(
    report: Pick<TidyReport, "suggestions" | "dismissedKeys">,
    scan: Pick<TidyAiScanState, "suggestions" | "reviewedIngredientIds"> | null
): TidySuggestion[] {
    if (!scan) return report.suggestions;
    const reviewed = new Set(scan.reviewedIngredientIds);
    const rules = report.suggestions.filter(
        (s) => s.type !== "shoppingName" || !reviewed.has(s.ingredientId)
    );
    const taken = new Set([...report.dismissedKeys, ...rules.map((s) => s.key)]);
    return [...rules, ...scan.suggestions.filter((s) => !taken.has(s.key))];
}
