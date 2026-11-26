import { itemMatchKey, normalizeForSearch, normalizeItemName } from "@basket-bot/core";
import { contentTokens } from "../../llm/features/itemDedupe";

/**
 * Existing item names worth offering for a recipe line's "Shop as" field: what the household's
 * stores already call the thing, so picking one lands the ingredient on that item instead of
 * creating a near-duplicate.
 *
 * Ranked: same item (match key) → starts with what was typed → contains it → a name whose every
 * word appears in the recipe line ("Yellow onion" for "Finely chopped yellow onion"), more
 * specific first. Vocabulary order (most used first) breaks ties.
 */
export function rankShoppingNameMatches(
    query: string,
    vocabulary: readonly string[],
    /** Names not worth offering: what is already in the field, and the cooking name itself. */
    exclude: readonly string[],
    limit = 3
): string[] {
    const typed = normalizeForSearch(query);
    if (!typed) return [];
    const key = itemMatchKey(query);
    const queryTokens = contentTokens(query);
    const excluded = new Set(exclude.map(normalizeItemName));

    const scored: { name: string; score: number; specificity: number; order: number }[] = [];
    vocabulary.forEach((name, order) => {
        if (excluded.has(normalizeItemName(name))) return;
        const candidate = normalizeForSearch(name);
        const tokens = contentTokens(name);
        let score: number | null = null;
        if (itemMatchKey(name) === key) score = 0;
        else if (candidate.startsWith(typed)) score = 1;
        else if (candidate.includes(typed)) score = 2;
        else if (tokens.size > 0 && [...tokens].every((token) => queryTokens.has(token))) score = 3;
        if (score !== null) scored.push({ name, score, specificity: tokens.size, order });
    });

    return scored
        .sort((a, b) => a.score - b.score || b.specificity - a.specificity || a.order - b.order)
        .slice(0, limit)
        .map((entry) => entry.name);
}
