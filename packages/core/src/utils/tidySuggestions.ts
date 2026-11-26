import type {
    TidyItemRef,
    TidyMergeSuggestion,
    TidyRenameSuggestion,
    TidyShoppingNameSuggestion,
    TidySuggestion,
} from "../schemas/tidy.js";
import { itemMatchKey, suggestItemName } from "./itemNames.js";
import { normalizeItemName } from "./normalizeName.js";

/**
 * Dismissal keys. Built from what the suggestion *proposes*, not just what it is about, so
 * dismissing "Thyme, fresh → Fresh thyme" does not also silence a different later proposal for
 * the same item. Shared by rule and AI suggestions.
 */
export const tidyKeys = {
    merge: (storeId: string, itemIds: readonly string[]): string =>
        `merge:${storeId}:${[...itemIds].sort().join(",")}`,
    rename: (itemId: string, suggestedName: string): string =>
        `rename:${itemId}:${normalizeItemName(suggestedName)}`,
    shoppingName: (ingredientId: string, suggestedName: string): string =>
        `shop:${ingredientId}:${normalizeItemName(suggestedName)}`,
};

export interface TidyInputItem extends TidyItemRef {
    createdAt: string;
}

export interface TidyInput {
    stores: { id: string; items: TidyInputItem[] }[];
    recipes: {
        householdId: string;
        recipeId: string;
        recipeName: string;
        ingredients: {
            id: string;
            name: string;
            shoppingName: string | null;
            excluded: boolean;
        }[];
    }[];
    dismissedKeys: ReadonlySet<string>;
}

const toRef = ({ id, name, usageCount }: TidyItemRef): TidyItemRef => ({ id, name, usageCount });

/** Most-used first; ties go to the older row, which is the one people have been using. */
const bySurvivorPreference = (a: TidyInputItem, b: TidyInputItem): number =>
    b.usageCount - a.usageCount || a.createdAt.localeCompare(b.createdAt);

/**
 * Item names across stores, one per match key, most-used first. The shopping-name rules map
 * onto these so a recipe's "Lemons" becomes the household's existing "Lemon".
 */
export function buildItemVocabulary(stores: TidyInput["stores"]): string[] {
    const best = new Map<string, { name: string; topUsage: number; usage: number }>();
    for (const store of stores) {
        for (const item of store.items) {
            // The conforming spelling, so a vocabulary match never hands a recipe a store's
            // legacy "Artichoke hearts, canned". Keyed on that spelling too: a fix can change
            // the key ("Onions (sweet)" → "Onions"), and the entry must be findable by its name.
            const name = suggestItemName(item.name)?.name ?? item.name;
            const key = itemMatchKey(name);
            if (!key) continue;
            const current = best.get(key);
            const isTop = !current || item.usageCount > current.topUsage;
            best.set(key, {
                name: isTop ? name : current.name,
                topUsage: isTop ? item.usageCount : current.topUsage,
                usage: (current?.usage ?? 0) + item.usageCount,
            });
        }
    }
    return [...best.values()].sort((a, b) => b.usage - a.usage).map((entry) => entry.name);
}

/**
 * The free, deterministic half of Diagnostics.
 *
 * Per store: items sharing an `itemMatchKey` become one merge suggestion (the most-used name
 * survives, with any style fix applied); any other item whose name breaks the conventions gets
 * a rename, flagged when the fix lands on another item's name. Per recipe: an ingredient whose
 * shopping form would carry kitchen wording onto the list gets a shopping name, preferring the
 * spelling the household's stores already use.
 */
export function buildTidySuggestions(input: TidyInput): TidySuggestion[] {
    const suggestions: TidySuggestion[] = [];
    const keep = (suggestion: TidySuggestion) => {
        if (!input.dismissedKeys.has(suggestion.key)) suggestions.push(suggestion);
    };

    for (const store of input.stores) {
        const groups = new Map<string, TidyInputItem[]>();
        for (const item of store.items) {
            const key = itemMatchKey(item.name);
            if (!key) continue;
            groups.set(key, [...(groups.get(key) ?? []), item]);
        }

        for (const group of groups.values()) {
            if (group.length < 2) continue;
            const items = [...group].sort(bySurvivorPreference);
            const survivorFix = suggestItemName(items[0].name);
            const merge: TidyMergeSuggestion = {
                type: "merge",
                key: tidyKeys.merge(
                    store.id,
                    items.map((item) => item.id)
                ),
                source: "rules",
                reasons: ["duplicate", ...(survivorFix?.reasons ?? [])],
                reasoning: null,
                storeId: store.id,
                items: items.map(toRef),
                canonicalName: survivorFix?.name ?? items[0].name,
            };
            keep(merge);
        }

        for (const item of store.items) {
            const key = itemMatchKey(item.name);
            if ((groups.get(key)?.length ?? 0) > 1) continue; // The merge covers it.

            const fix = suggestItemName(item.name);
            if (!fix) continue;

            const target = groups
                .get(itemMatchKey(fix.name))
                ?.find((other) => other.id !== item.id);
            const rename: TidyRenameSuggestion = {
                type: "rename",
                key: tidyKeys.rename(item.id, fix.name),
                source: "rules",
                reasons: fix.reasons,
                reasoning: null,
                storeId: store.id,
                item: toRef(item),
                suggestedName: target ? target.name : fix.name,
                mergesInto: target ? toRef(target) : null,
            };
            keep(rename);
        }
    }

    const vocabulary = new Map<string, string>();
    for (const name of buildItemVocabulary(input.stores)) {
        vocabulary.set(itemMatchKey(name), name);
    }

    for (const recipe of input.recipes) {
        for (const ingredient of recipe.ingredients) {
            if (ingredient.excluded) continue;
            const shoppingForm = ingredient.shoppingName ?? ingredient.name;
            const fix = suggestItemName(shoppingForm, { context: "recipe" });
            if (!fix) continue;

            // Already lands on an existing item: the resolver matches plural and word order at
            // dispatch, so renaming the line would change nothing on the list.
            if (vocabulary.has(itemMatchKey(shoppingForm))) continue;

            const suggested = vocabulary.get(itemMatchKey(fix.name)) ?? fix.name;
            // A case-only difference can't be stored as an override (the repo clears a shopping
            // name equal to the cooking name), and one equal to the current form is no change.
            if (normalizeItemName(suggested) === normalizeItemName(shoppingForm)) continue;
            if (normalizeItemName(suggested) === normalizeItemName(ingredient.name)) continue;

            const shopping: TidyShoppingNameSuggestion = {
                type: "shoppingName",
                key: tidyKeys.shoppingName(ingredient.id, suggested),
                source: "rules",
                reasons: fix.reasons,
                reasoning: null,
                householdId: recipe.householdId,
                recipeId: recipe.recipeId,
                recipeName: recipe.recipeName,
                ingredientId: ingredient.id,
                ingredientName: ingredient.name,
                currentShoppingName: ingredient.shoppingName,
                suggestedShoppingName: suggested,
            };
            keep(shopping);
        }
    }

    return suggestions;
}
