/**
 * Deciding what a recipe line should be called on the shopping list.
 *
 * One implementation, three callers: the Diagnostics scan (every recipe, on demand), recipe
 * import, and the recipe editor on save. The last two keep new recipes clean so that the first
 * is a one-time cleanup rather than a chore.
 *
 * Most lines cost nothing: one that already lands on an existing item, cleanly spelled, is
 * settled locally. The rest go out one recipe per call, each with its own short list of existing
 * items that might be the same product, and the reply must say which choice it made ("keep" /
 * "known" / "clean"), so a "known" pick can be checked against that list.
 */

import { itemMatchKey, normalizeItemName, suggestItemName } from "@basket-bot/core";
import { z } from "zod";
import { contentTokens } from "./itemDedupe";
import { SHOPPING_NAME_PROMPT } from "./shoppingNamesPrompt";

export const shoppingNameResultSchema = z.object({
    lines: z.array(
        z.object({
            id: z.string(),
            choice: z.enum(["keep", "known", "clean"]),
            shoppingName: z.string(),
            reasoning: z.string(),
        })
    ),
});

/** Existing items offered per recipe line. */
export const KNOWN_ITEMS_PER_LINE = 10;
/**
 * How much a word found only in the cooking name counts. Low, because most are kitchen steps:
 * at full weight the "finely" in "Small jalapeño, finely diced" outranks "Jalapeño pepper".
 */
const COOKING_WORD_WEIGHT = 0.25;
const MAX_SHOPPING_NAME_LENGTH = 255;

export type ShoppingNameInput = {
    id: string;
    /** The cooking wording. */
    name: string;
    /** The "Shop as" override, when there is one. */
    shoppingName: string | null;
};

export type ShoppingLine = {
    ingredient: ShoppingNameInput;
    knownItems: string[];
};

export type ShoppingNameFix = {
    ingredientId: string;
    /** Equal to the cooking name when the fix is to drop a bad override. */
    shoppingName: string;
    reasoning: string;
};

export type ShoppingNameReview = {
    fixes: ShoppingNameFix[];
    /** Lines that got a usable answer, "keep" included. */
    reviewedIds: string[];
};

/** Runs one LLM call; injected so callers own the tier, config and error handling. */
export type AskShoppingNames = (
    prompt: string,
    payload: unknown
) => Promise<z.infer<typeof shoppingNameResultSchema>>;

/** What the line puts on the list today. */
export const currentShoppingForm = (ingredient: ShoppingNameInput): string =>
    ingredient.shoppingName ?? ingredient.name;

/**
 * Words to match candidates on: accents dropped ("Jalapeño" = "Jalapeno"), plus each adjacent
 * pair joined, so "bread crumbs" meets "breadcrumbs".
 */
const matchTokens = (name: string): Set<string> => {
    const words = [...contentTokens(name.normalize("NFD").replace(/\p{M}/gu, ""))];
    return new Set([...words, ...words.slice(1).map((word, i) => words[i] + word)]);
};

export type ItemMatcher = {
    /** The existing spelling of the item this name lands on, if there is one. */
    spellingOf: (name: string) => string | undefined;
    /**
     * Existing items that might be the same product as `form`, likeliest first. `cookingName`
     * widens the net for an override that lost a word ("Beef" for "Minced beef").
     */
    candidatesFor: (form: string, cookingName?: string, limit?: number) => string[];
};

/**
 * Candidates are ranked by how *distinctive* the shared words are, not how many there are:
 * "Ground turmeric" should be offered "Turmeric" ahead of "Ground beef", however often beef is
 * bought. Ties go to the name with less left over, then to the more used (vocabulary order).
 */
export function createItemMatcher(vocabulary: readonly string[]): ItemMatcher {
    const spellings = new Map<string, string>();
    const frequency = new Map<string, number>();
    const entries = vocabulary.map((name, order) => {
        const key = itemMatchKey(name);
        if (!spellings.has(key)) spellings.set(key, name);
        const tokens = matchTokens(name);
        for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1);
        return { name, order, tokens };
    });
    const weigh = (tokens: Iterable<string>): number =>
        [...tokens].reduce(
            (sum, token) => sum + Math.log(1 + vocabulary.length / (frequency.get(token) ?? 1)),
            0
        );

    return {
        spellingOf: (name) => spellings.get(itemMatchKey(name)),
        candidatesFor: (form, cookingName = "", limit = KNOWN_ITEMS_PER_LINE) => {
            const formTokens = matchTokens(form);
            const cookingTokens = matchTokens(cookingName);
            return entries
                .map(({ name, order, tokens }) => {
                    const inForm = weigh([...tokens].filter((token) => formTokens.has(token)));
                    const inCooking = weigh(
                        [...tokens].filter(
                            (token) => !formTokens.has(token) && cookingTokens.has(token)
                        )
                    );
                    return {
                        name,
                        order,
                        shared: inForm + inCooking * COOKING_WORD_WEIGHT,
                        extra: weigh(tokens) - inForm - inCooking,
                    };
                })
                .filter((entry) => entry.shared > 0)
                .sort((a, b) => b.shared - a.shared || a.extra - b.extra || a.order - b.order)
                .slice(0, limit)
                .map((entry) => entry.name);
        },
    };
}

/** Whether the rules would change more than capitals, which matching ignores anyway. */
const isMisspelled = (form: string): boolean => {
    const fix = suggestItemName(form, { context: "recipe" });
    return fix !== null && normalizeItemName(fix.name) !== normalizeItemName(form);
};

/**
 * The lines worth asking about. Landing on an existing item settles a line only if it is also
 * well spelled: that item may exist in one store, and "Rice, long grain" would be created as
 * written in the next.
 */
export function shoppingLinesToAsk(
    ingredients: readonly ShoppingNameInput[],
    matcher: ItemMatcher
): ShoppingLine[] {
    return ingredients
        .filter((ingredient) => {
            const form = currentShoppingForm(ingredient);
            return matcher.spellingOf(form) === undefined || isMisspelled(form);
        })
        .map((ingredient) => ({
            ingredient,
            knownItems: matcher.candidatesFor(currentShoppingForm(ingredient), ingredient.name),
        }));
}

/**
 * Checks each line's answer against what it was offered: "keep" is no change, "known" must be
 * one of that line's own known items, "clean" is taken (snapped to an existing spelling if it
 * happens to match one) unless it changes nothing the resolver wouldn't already do.
 */
export function resolveShoppingNames(
    result: z.infer<typeof shoppingNameResultSchema>,
    lines: readonly ShoppingLine[],
    matcher: ItemMatcher
): ShoppingNameReview {
    const byId = new Map(lines.map((line) => [line.ingredient.id, line]));
    const fixes: ShoppingNameFix[] = [];
    const reviewedIds: string[] = [];

    for (const entry of result.lines) {
        const line = byId.get(entry.id);
        if (!line) continue;
        byId.delete(entry.id); // One answer per line; a repeat is ignored.

        if (entry.choice === "keep") {
            reviewedIds.push(entry.id);
            continue;
        }
        const proposed = entry.shoppingName.trim();
        if (!proposed || proposed.length > MAX_SHOPPING_NAME_LENGTH) continue;

        let suggested: string;
        if (entry.choice === "known") {
            const offered = line.knownItems.find(
                (name) => normalizeItemName(name) === normalizeItemName(proposed)
            );
            if (!offered) continue; // Not from this line's list: the model wandered.
            suggested = offered;
        } else {
            suggested = matcher.spellingOf(proposed) ?? proposed;
        }
        reviewedIds.push(entry.id);

        const form = currentShoppingForm(line.ingredient);
        if (normalizeItemName(suggested) === normalizeItemName(form)) continue;
        // "Egg" → "Eggs" changes nothing: the resolver lands both on the same item.
        if (itemMatchKey(suggested) === itemMatchKey(form) && !isMisspelled(form)) continue;

        fixes.push({
            ingredientId: entry.id,
            shoppingName: suggested,
            reasoning: entry.reasoning,
        });
    }
    return { fixes, reviewedIds };
}

/** Asks about one recipe's unsettled lines. */
export async function askShoppingNames(
    recipeName: string,
    lines: readonly ShoppingLine[],
    matcher: ItemMatcher,
    ask: AskShoppingNames
): Promise<ShoppingNameReview> {
    const result = await ask(SHOPPING_NAME_PROMPT, {
        recipeName,
        lines: lines.map(({ ingredient, knownItems }) => ({
            id: ingredient.id,
            text: currentShoppingForm(ingredient),
            ...(ingredient.shoppingName ? { recipeText: ingredient.name } : {}),
            knownItems,
        })),
    });
    return resolveShoppingNames(result, lines, matcher);
}

/** The whole check for one recipe. Makes no call when every line is already settled. */
export async function checkShoppingNames(params: {
    recipeName: string;
    ingredients: readonly ShoppingNameInput[];
    vocabulary: readonly string[];
    ask: AskShoppingNames;
}): Promise<ShoppingNameFix[]> {
    const matcher = createItemMatcher(params.vocabulary);
    const lines = shoppingLinesToAsk(params.ingredients, matcher);
    if (lines.length === 0) return [];
    return (await askShoppingNames(params.recipeName, lines, matcher, params.ask)).fixes;
}
