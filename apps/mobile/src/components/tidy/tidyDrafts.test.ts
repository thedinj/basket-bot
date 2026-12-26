import type { TidySuggestion } from "@basket-bot/core";
import { describe, expect, it } from "vitest";
import { buildTidyFix, combineSuggestions, initialDraft, suggestionItemIds } from "./tidyDrafts";

const merge: TidySuggestion = {
    type: "merge",
    key: "merge:s1:a,b,c",
    source: "rules",
    reasons: ["duplicate"],
    reasoning: null,
    storeId: "s1",
    items: [
        { id: "a", name: "Lemon", usageCount: 26 },
        { id: "b", name: "Lemons", usageCount: 1 },
        { id: "c", name: "Lemon, yellow", usageCount: 0 },
    ],
    canonicalName: "Lemon",
};

const rename: TidySuggestion = {
    type: "rename",
    key: "rename:x:fresh thyme",
    source: "rules",
    reasons: ["word-order"],
    reasoning: null,
    storeId: "s1",
    item: { id: "x", name: "Thyme, fresh", usageCount: 3 },
    suggestedName: "Fresh thyme",
    mergesInto: null,
};

const shopping: TidySuggestion = {
    type: "shoppingName",
    key: "shop:i1:onion",
    source: "rules",
    reasons: ["kitchen-prep"],
    reasoning: null,
    householdId: "h1",
    recipeId: "r1",
    recipeName: "Soup",
    ingredientId: "i1",
    ingredientName: "Small onion, finely minced",
    currentShoppingName: null,
    suggestedShoppingName: "Onion",
};

describe("buildTidyFix", () => {
    it("accepts a suggestion as proposed", () => {
        expect(buildTidyFix(merge, initialDraft(merge))).toEqual({
            ok: true,
            fix: {
                kind: "mergeItems",
                storeId: "s1",
                itemIds: ["a", "b", "c"],
                intoItemId: "a",
                canonicalName: "Lemon",
            },
        });
    });

    it("keeps the member whose name the user chose, so its location survives", () => {
        const result = buildTidyFix(merge, { name: "lemons", excludedIds: [] });
        expect(result).toMatchObject({
            ok: true,
            fix: { intoItemId: "b", canonicalName: "lemons" },
        });
    });

    it("leaves out unticked members, but needs two", () => {
        expect(buildTidyFix(merge, { name: "Lemon", excludedIds: ["c"] })).toMatchObject({
            ok: true,
            fix: { itemIds: ["a", "b"] },
        });
        expect(buildTidyFix(merge, { name: "Lemon", excludedIds: ["b", "c"] })).toMatchObject({
            ok: false,
        });
    });

    it("applies the user's own wording instead of the suggestion", () => {
        expect(buildTidyFix(rename, { name: "  Thyme  (fresh) ", excludedIds: [] })).toMatchObject({
            ok: true,
            fix: { kind: "renameItem", name: "Thyme (fresh)" },
        });
        expect(buildTidyFix(rename, { name: "Thyme, fresh", excludedIds: [] })).toMatchObject({
            ok: false,
        });
    });

    it("sets only a shopping name, and a blank one clears the override", () => {
        expect(buildTidyFix(shopping, initialDraft(shopping))).toMatchObject({
            ok: true,
            fix: { kind: "setShoppingName", ingredientId: "i1", shoppingName: "Onion" },
        });
        expect(
            buildTidyFix(
                { ...shopping, currentShoppingName: "Large onion" },
                { name: "", excludedIds: [] }
            )
        ).toMatchObject({ ok: true, fix: { shoppingName: null } });
    });
});

describe("suggestionItemIds", () => {
    it("names every item a suggestion touches", () => {
        expect(suggestionItemIds(merge)).toEqual(["a", "b", "c"]);
        expect(suggestionItemIds(shopping)).toEqual([]);
    });
});

describe("combineSuggestions", () => {
    const aiShopping: TidySuggestion = {
        ...shopping,
        key: "shop:i1:yellow onion",
        source: "ai",
        suggestedShoppingName: "Yellow onion",
    };
    const report = { suggestions: [rename, shopping], dismissedKeys: [] };

    it("is just the rules before a scan", () => {
        expect(combineSuggestions(report, null)).toEqual([rename, shopping]);
    });

    it("replaces the rules' guess with the AI's for a line it judged", () => {
        expect(
            combineSuggestions(report, { suggestions: [aiShopping], reviewedIngredientIds: ["i1"] })
        ).toEqual([rename, aiShopping]);
    });

    it("drops the rules' guess when the AI said to leave the line alone", () => {
        expect(
            combineSuggestions(report, { suggestions: [], reviewedIngredientIds: ["i1"] })
        ).toEqual([rename]);
    });

    it("keeps dismissed AI suggestions away", () => {
        expect(
            combineSuggestions(
                { ...report, dismissedKeys: [aiShopping.key] },
                { suggestions: [aiShopping], reviewedIngredientIds: ["i1"] }
            )
        ).toEqual([rename]);
    });
});
