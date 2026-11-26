import { z } from "zod";
import { MAX_NAME_LENGTH } from "../constants/index.js";
import { minMaxLengthString } from "./zodHelpers.js";

/**
 * Diagnostics ("Tidy Up" in code): reviewable fixes for store-item names and recipe shopping
 * names. Suggestions come from two sources: the free rule engine in `utils/itemNames.ts`,
 * computed server-side on every report, and an on-demand AI scan run on the client. Both use the
 * same shapes and the same `key` scheme, so a dismissal silences a suggestion whichever source
 * raises it again.
 */

export const MAX_TIDY_KEY_LENGTH = 300;

export const tidyReasonSchema = z.enum([
    /** Same item under different wording (plural, word order, punctuation). */
    "duplicate",
    "word-order",
    "kitchen-prep",
    "extra-detail",
    "casing",
    /** AI judged two differently-worded names to be one product. */
    "ai-duplicate",
    /** AI judged the name to break the naming conventions (e.g. generic Title Case). */
    "ai-style",
    /** AI picked the shopping form of a recipe ingredient. */
    "ai-shopping-name",
]);

export type TidyReason = z.infer<typeof tidyReasonSchema>;

export const tidySourceSchema = z.enum(["rules", "ai"]);
export type TidySource = z.infer<typeof tidySourceSchema>;

export const tidyItemRefSchema = z.object({
    id: z.string().min(1),
    name: z.string(),
    usageCount: z.number().int().min(0),
});

export type TidyItemRef = z.infer<typeof tidyItemRefSchema>;

const suggestionBase = {
    key: z.string().min(1).max(MAX_TIDY_KEY_LENGTH),
    source: tidySourceSchema,
    reasons: z.array(tidyReasonSchema),
    /** A model's one-line explanation; null for rule suggestions. */
    reasoning: z.string().nullable(),
};

/** Several items in one store are the same thing: fold them into one. */
export const tidyMergeSuggestionSchema = z.object({
    type: z.literal("merge"),
    ...suggestionBase,
    storeId: z.string().min(1),
    /** Most-used first; the first is the default survivor. */
    items: z.array(tidyItemRefSchema).min(2),
    canonicalName: z.string().min(1),
});

/** One item's name breaks the conventions. */
export const tidyRenameSuggestionSchema = z.object({
    type: z.literal("rename"),
    ...suggestionBase,
    storeId: z.string().min(1),
    item: tidyItemRefSchema,
    suggestedName: z.string().min(1),
    /** Set when the fixed name is another item's name: accepting merges the two. */
    mergesInto: tidyItemRefSchema.nullable(),
});

/**
 * A recipe ingredient's cooking wording would land on the list as-is ("Small onion, finely
 * minced"). The fix sets only its shopping name; the cooking name is never touched.
 */
export const tidyShoppingNameSuggestionSchema = z.object({
    type: z.literal("shoppingName"),
    ...suggestionBase,
    householdId: z.string().min(1),
    recipeId: z.string().min(1),
    recipeName: z.string(),
    ingredientId: z.string().min(1),
    ingredientName: z.string(),
    currentShoppingName: z.string().nullable(),
    suggestedShoppingName: z.string().min(1),
});

export const tidySuggestionSchema = z.discriminatedUnion("type", [
    tidyMergeSuggestionSchema,
    tidyRenameSuggestionSchema,
    tidyShoppingNameSuggestionSchema,
]);

export type TidyMergeSuggestion = z.infer<typeof tidyMergeSuggestionSchema>;
export type TidyRenameSuggestion = z.infer<typeof tidyRenameSuggestionSchema>;
export type TidyShoppingNameSuggestion = z.infer<typeof tidyShoppingNameSuggestionSchema>;
export type TidySuggestion = z.infer<typeof tidySuggestionSchema>;

/**
 * A remembered name: typing (or a recipe sending) `alias` in this store resolves to the item.
 * Recorded whenever items are merged, and when Diagnostics renames one.
 */
export const tidyAliasSchema = z.object({
    id: z.string().min(1),
    storeId: z.string().min(1),
    alias: z.string(),
    itemId: z.string().min(1),
    itemName: z.string(),
});

export type TidyAlias = z.infer<typeof tidyAliasSchema>;

export const tidyStoreRefSchema = z.object({
    id: z.string().min(1),
    name: z.string(),
});

export const tidyReportSchema = z.object({
    stores: z.array(tidyStoreRefSchema),
    /** Rule suggestions, already filtered against the user's dismissals. */
    suggestions: z.array(tidySuggestionSchema),
    aliases: z.array(tidyAliasSchema),
    /** For filtering client-side AI results the same way. */
    dismissedKeys: z.array(z.string()),
});

export type TidyReport = z.infer<typeof tidyReportSchema>;

/** Everything the client-side AI scan needs, in one request. */
export const tidyScanInputSchema = z.object({
    stores: z.array(
        tidyStoreRefSchema.extend({
            items: z.array(
                tidyItemRefSchema.extend({
                    /** Section id, else aisle id, else null: the dedupe blocking key. */
                    locationId: z.string().nullable(),
                })
            ),
        })
    ),
    recipes: z.array(
        z.object({
            householdId: z.string().min(1),
            recipeId: z.string().min(1),
            recipeName: z.string(),
            ingredients: z.array(
                z.object({
                    id: z.string().min(1),
                    name: z.string(),
                    shoppingName: z.string().nullable(),
                })
            ),
        })
    ),
});

export type TidyScanInput = z.infer<typeof tidyScanInputSchema>;

/** Item names across every store the user can see, most-used first, one per match key. */
export const itemVocabularySchema = z.object({
    names: z.array(z.string()),
});

export type ItemVocabulary = z.infer<typeof itemVocabularySchema>;

const nameField = minMaxLengthString(1, MAX_NAME_LENGTH, "Name");

export const applyTidyFixRequestSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("mergeItems"),
        storeId: z.string().min(1),
        /** Every item to fold together; `intoItemId` must be one of them. */
        itemIds: z.array(z.string().min(1)).min(2),
        intoItemId: z.string().min(1),
        canonicalName: nameField,
    }),
    z.object({
        kind: z.literal("renameItem"),
        storeId: z.string().min(1),
        itemId: z.string().min(1),
        name: nameField,
    }),
    z.object({
        kind: z.literal("setShoppingName"),
        householdId: z.string().min(1),
        recipeId: z.string().min(1),
        ingredientId: z.string().min(1),
        /** Null clears the override, so the cooking name is used for shopping. */
        shoppingName: z.string().trim().max(255).nullable(),
    }),
]);

export type ApplyTidyFixRequest = z.infer<typeof applyTidyFixRequestSchema>;

export const dismissTidySuggestionRequestSchema = z.object({
    key: z.string().min(1).max(MAX_TIDY_KEY_LENGTH),
});

export type DismissTidySuggestionRequest = z.infer<typeof dismissTidySuggestionRequestSchema>;
