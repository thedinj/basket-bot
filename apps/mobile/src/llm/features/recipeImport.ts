/**
 * Recipe import types and schema for LLM-based recipe extraction
 */

import { normalizeItemName } from "@basket-bot/core";
import { z } from "zod";
import type { ShoppingNameFix, ShoppingNameInput } from "./shoppingNames";

export const parsedRecipeIngredientSchema = z.object({
    name: z.string().min(1),
    /** Present when the shopping-list form of the ingredient differs from the recipe's. */
    shoppingName: z.string().nullable().optional(),
    qty: z.number().nullable(),
    shoppingQty: z.number().nullable().optional(),
    unit: z.string().nullable(),
    shoppingUnit: z.string().nullable().optional(),
    /**
     * True when this ingredient shouldn't get its own shopping-list entry — either it's a
     * pantry staple, or its purchase is already covered by another ingredient in the same
     * recipe (see `applyShoppingMap`). Pre-unchecked in the import preview either way.
     */
    excluded: z.boolean().optional(),
});

export const parsedRecipeSchema = z.object({
    name: z.string().min(1),
    source: z.string().nullable().optional(),
    description: z.string().nullable(),
    steps: z.string().nullable(),
    cookingTimeMinutes: z.number().nullable(),
    ingredients: z.array(parsedRecipeIngredientSchema),
});

export const recipeImportResponseSchema = z.object({
    recipe: parsedRecipeSchema,
});

export type ParsedRecipeIngredient = z.infer<typeof parsedRecipeIngredientSchema>;
export type ParsedRecipe = z.infer<typeof parsedRecipeSchema>;
export type RecipeImportResponse = z.infer<typeof recipeImportResponseSchema>;

/**
 * How an extracted ingredient will read on the shopping list, or null when that is no
 * different from the recipe line. Quantity and unit are replaced as a pair ("0.25 cup lemon
 * juice" shops as "1 Lemon", not "1 cup Lemon"), and a shopping unit without a quantity is
 * ignored, because saving the import drops it.
 */
export const importedShoppingForm = (
    ing: ParsedRecipeIngredient
): { name: string; qty: number | null; unit: string | null } | null => {
    const hasAmountOverride = !!ing.shoppingQty;
    if (!ing.shoppingName && !hasAmountOverride) return null;
    return {
        name: ing.shoppingName || ing.name,
        qty: hasAmountOverride ? (ing.shoppingQty ?? null) : ing.qty,
        unit: hasAmountOverride ? (ing.shoppingUnit ?? null) : ing.unit,
    };
};

/**
 * Pass 2 (shopping conversion) response shape: given the ingredient list extracted by
 * pass 1, decide the buy-form fields for each one. Indexed rather than name-matched so
 * the merge is unambiguous even if two ingredients share a name.
 */
export const shoppingMapEntrySchema = z.object({
    index: z.number().int().min(0),
    shoppingName: z.string().nullable().optional(),
    shoppingQty: z.number().nullable().optional(),
    shoppingUnit: z.string().nullable().optional(),
    excluded: z.boolean().optional(),
});

export const shoppingMapResponseSchema = z.object({
    ingredients: z.array(shoppingMapEntrySchema),
});

export type ShoppingMapEntry = z.infer<typeof shoppingMapEntrySchema>;
export type ShoppingMapResponse = z.infer<typeof shoppingMapResponseSchema>;

/**
 * Merges pass 2's shopping-form decisions back onto pass 1's extracted recipe. Falls back
 * to matching by array position if an entry's index is missing or out of range, since a
 * dropped/misnumbered entry shouldn't lose the ingredient's shopping-form data entirely.
 */
export function applyShoppingMap(recipe: ParsedRecipe, map: ShoppingMapResponse): ParsedRecipe {
    const byIndex = new Map<number, ShoppingMapEntry>();
    map.ingredients.forEach((entry, position) => {
        const key =
            Number.isInteger(entry.index) &&
            entry.index >= 0 &&
            entry.index < recipe.ingredients.length
                ? entry.index
                : position;
        byIndex.set(key, entry);
    });

    return {
        ...recipe,
        ingredients: recipe.ingredients.map((ingredient, index) => {
            const entry = byIndex.get(index);
            if (!entry) return ingredient;
            return {
                ...ingredient,
                shoppingName: entry.shoppingName ?? undefined,
                shoppingQty: entry.shoppingQty ?? undefined,
                shoppingUnit: entry.shoppingUnit ?? undefined,
                excluded: entry.excluded ?? false,
            };
        }),
    };
}

/** The imported lines that will be bought, for the shopping name check. Ids are positions. */
export const importedShoppingInputs = (recipe: ParsedRecipe): ShoppingNameInput[] =>
    recipe.ingredients.flatMap((ingredient, index) =>
        ingredient.excluded
            ? []
            : [
                  {
                      id: String(index),
                      name: ingredient.name,
                      shoppingName: ingredient.shoppingName || null,
                  },
              ]
    );

/** Applies the shopping name check's fixes to the lines `importedShoppingInputs` described. */
export function applyShoppingNameFixes(
    recipe: ParsedRecipe,
    fixes: readonly ShoppingNameFix[]
): ParsedRecipe {
    const byId = new Map(fixes.map((fix) => [fix.ingredientId, fix.shoppingName]));
    return {
        ...recipe,
        ingredients: recipe.ingredients.map((ingredient, index) => {
            const shoppingName = byId.get(String(index));
            if (shoppingName === undefined) return ingredient;
            const isSame = normalizeItemName(shoppingName) === normalizeItemName(ingredient.name);
            return { ...ingredient, shoppingName: isSame ? undefined : shoppingName };
        }),
    };
}
