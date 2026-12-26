/**
 * `applyShoppingMap` merges pass 2's (shopping-conversion) decisions back onto pass 1's
 * (extraction) recipe. Index-matching must be resilient to a missing/out-of-range index —
 * a dropped or misnumbered entry shouldn't cause the ingredient to lose its shopping-form
 * data entirely.
 */

import { describe, expect, it } from "vitest";
import {
    applyShoppingMap,
    applyShoppingNameFixes,
    importedShoppingInputs,
    importedShoppingForm,
    type ParsedRecipe,
    type ShoppingMapResponse,
} from "./recipeImport";

const ingredient = (name: string, qty: number | null, unit: string | null) => ({
    name,
    qty,
    unit,
    shoppingName: undefined,
    shoppingQty: undefined,
    shoppingUnit: undefined,
    excluded: undefined,
});

const baseRecipe = (): ParsedRecipe => ({
    name: "Lemon Bars",
    source: undefined,
    description: null,
    steps: null,
    cookingTimeMinutes: null,
    ingredients: [
        ingredient("Lemon zest", 1, "tbsp"),
        ingredient("Lemon juice", 2, "oz"),
        ingredient("Salt", null, null),
    ],
});

describe("applyShoppingMap", () => {
    it("maps entries onto ingredients by index", () => {
        const map: ShoppingMapResponse = {
            ingredients: [
                { index: 0, excluded: true },
                { index: 1, shoppingName: "Lemon", shoppingQty: 1, excluded: false },
                { index: 2, excluded: true },
            ],
        };

        const result = applyShoppingMap(baseRecipe(), map);

        expect(result.ingredients[0]).toMatchObject({ name: "Lemon zest", excluded: true });
        expect(result.ingredients[1]).toMatchObject({
            name: "Lemon juice",
            shoppingName: "Lemon",
            shoppingQty: 1,
            excluded: false,
        });
        expect(result.ingredients[2]).toMatchObject({ name: "Salt", excluded: true });
    });

    it("falls back to array position when an index is missing or out of range", () => {
        const map: ShoppingMapResponse = {
            ingredients: [
                { excluded: true } as ShoppingMapResponse["ingredients"][number],
                { index: 99, shoppingName: "Lemon", excluded: false },
                { index: 2, excluded: true },
            ],
        };

        const result = applyShoppingMap(baseRecipe(), map);

        expect(result.ingredients[0]).toMatchObject({ name: "Lemon zest", excluded: true });
        expect(result.ingredients[1]).toMatchObject({ name: "Lemon juice", shoppingName: "Lemon" });
        expect(result.ingredients[2]).toMatchObject({ name: "Salt", excluded: true });
    });

    it("leaves name/qty/unit untouched and represents a combined-purchase group correctly", () => {
        const map: ShoppingMapResponse = {
            ingredients: [
                { index: 0, excluded: true },
                { index: 1, shoppingName: "Lemon", shoppingQty: 1, excluded: false },
                { index: 2, excluded: true },
            ],
        };

        const result = applyShoppingMap(baseRecipe(), map);

        expect(result.ingredients[0]).toMatchObject({ qty: 1, unit: "tbsp" });
        expect(result.ingredients[1]).toMatchObject({ qty: 2, unit: "oz" });
        // Only one ingredient in the group carries a real purchase.
        const excludedCount = result.ingredients.filter((i) => i.excluded).length;
        expect(excludedCount).toBe(2);
    });
});

describe("importedShoppingForm", () => {
    const juice = ingredient("Lemon juice", 0.25, "cup");

    it("is null when the list will carry the recipe line as is", () => {
        expect(importedShoppingForm(juice)).toBeNull();
        // Saving drops a shopping unit that has no quantity, so the preview must not show it.
        expect(importedShoppingForm({ ...juice, shoppingUnit: "bag" })).toBeNull();
    });

    it("does not borrow the recipe's unit for a bare shopping count", () => {
        expect(importedShoppingForm({ ...juice, shoppingName: "Lemon", shoppingQty: 1 })).toEqual({
            name: "Lemon",
            qty: 1,
            unit: null,
        });
    });

    it("keeps the recipe amount when only the name changes", () => {
        expect(importedShoppingForm({ ...juice, shoppingName: "Lemon" })).toEqual({
            name: "Lemon",
            qty: 0.25,
            unit: "cup",
        });
    });
});

describe("shopping name check on import", () => {
    it("describes only the lines that will be bought, by position", () => {
        const recipe = baseRecipe();
        recipe.ingredients[0].excluded = true;
        recipe.ingredients[1].shoppingName = "Lemon";
        expect(importedShoppingInputs(recipe)).toEqual([
            { id: "1", name: "Lemon juice", shoppingName: "Lemon" },
            { id: "2", name: "Salt", shoppingName: null },
        ]);
    });

    it("applies fixes by position and drops one equal to the cooking name", () => {
        const recipe = baseRecipe();
        recipe.ingredients[1].shoppingName = "Juice";
        const fixed = applyShoppingNameFixes(recipe, [
            { ingredientId: "0", shoppingName: "Lemon", reasoning: "" },
            { ingredientId: "1", shoppingName: "Lemon juice", reasoning: "" },
        ]);
        expect(fixed.ingredients.map((i) => i.shoppingName)).toEqual([
            "Lemon",
            undefined,
            undefined,
        ]);
    });
});
