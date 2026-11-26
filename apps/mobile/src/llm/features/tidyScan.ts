/**
 * The on-demand AI half of Diagnostics. The free rule engine runs server-side on every report;
 * this runs only when the user taps "Scan with AI".
 *
 * Diagnostics is rare, so the scan trades calls for accuracy: every call asks one narrow
 * question about a small input, on the `smart` tier. Four phases, in order:
 *
 *  1. Duplicates — propose. Per aisle/section, one call per *neighbourhood*: the few items that
 *     share a content word ("cream": Heavy cream, Heavy whipping cream, Sour cream). Small,
 *     related inputs are what the model judges well; a whole section is what it guesses at.
 *  2. Duplicates — verify. Every proposed cluster goes to a fresh call that sees only those
 *     names and may confirm, trim or reject it. Merging is the one outcome that loses data, so
 *     nothing reaches the screen on a single opinion.
 *  3. Style: names with a capital after the first word (rules leave Title Case alone because it
 *     is usually a brand), in small batches.
 *  4. Recipe shopping names, one recipe per call. Lines that already land on an existing item
 *     are settled locally and never sent; each remaining line carries its own short list of
 *     existing items that might be the same product, and the reply must say which choice it
 *     made ("keep" / "known" / "clean"), so a "known" pick can be checked against that list.
 *
 * Every reply is mapped back onto real rows and anything invented is dropped.
 */

import {
    itemMatchKey,
    MAX_NAME_LENGTH,
    normalizeItemName,
    suggestItemName,
    tidyKeys,
    type TidyItemRef,
    type TidyMergeSuggestion,
    type TidyReport,
    type TidyScanInput,
    type TidySuggestion,
} from "@basket-bot/core";
import { z } from "zod";
import type { LLMConfig } from "../config/llmConfig";
import { runLLM } from "../shared/runLLM";
import { contentTokens, duplicateClusterSchema, SUGGEST_MERGE_CONFIDENCE } from "./itemDedupe";
import {
    TIDY_DUPLICATE_SCAN_PROMPT,
    TIDY_DUPLICATE_VERIFY_PROMPT,
    TIDY_SHOPPING_NAME_PROMPT,
    TIDY_STYLE_PROMPT,
} from "./tidyScanPrompts";

export const tidyDuplicateScanResultSchema = z.object({
    clusters: z.array(duplicateClusterSchema),
});

export const tidyDuplicateVerifyResultSchema = z.object({
    sameProduct: z.array(z.string()),
    canonicalName: z.string(),
    confidence: z.number(),
    reasoning: z.string(),
});

export const tidyStyleResultSchema = z.object({
    renames: z.array(
        z.object({
            name: z.string(),
            suggestedName: z.string(),
            reasoning: z.string(),
        })
    ),
});

export const tidyShoppingNameResultSchema = z.object({
    lines: z.array(
        z.object({
            id: z.string(),
            choice: z.enum(["keep", "known", "clean"]),
            shoppingName: z.string(),
            reasoning: z.string(),
        })
    ),
});

/** Items per duplicate call: few enough to compare every pair. */
export const NEIGHBOURHOOD_LIMIT = 12;
const STYLE_BATCH_SIZE = 20;
/** Existing items offered per recipe line. */
export const KNOWN_ITEMS_PER_LINE = 6;
/** A merge needs the verifier this sure, not just the proposer. */
export const VERIFIED_MERGE_CONFIDENCE = 0.8;
const CONCURRENCY = 4;
const TIER = "smart" as const;

export type TidyScanPhase = "duplicates" | "verify" | "style" | "shopping";

export const TIDY_SCAN_PHASES: readonly TidyScanPhase[] = [
    "duplicates",
    "verify",
    "style",
    "shopping",
];

export type TidyScanProgress = {
    phase: TidyScanPhase;
    done: number;
    total: number;
};

type ScanItem = TidyItemRef & { storeId: string };
type RecipeInput = TidyScanInput["recipes"][number];
type IngredientInput = RecipeInput["ingredients"][number];
type Job<T> = () => Promise<T>;

const toRef = ({ id, name, usageCount }: TidyItemRef): TidyItemRef => ({ id, name, usageCount });

const chunk = <T>(values: T[], size: number): T[][] => {
    const chunks: T[][] = [];
    for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
    return chunks;
};

/** Items in a group that share at least one content word with another item there. */
export function plausibleDuplicates<T extends { name: string }>(items: T[]): T[] {
    const tokenCounts = new Map<string, number>();
    const tokensByItem = items.map((item) => contentTokens(item.name));
    for (const tokens of tokensByItem) {
        for (const token of tokens) tokenCounts.set(token, (tokenCounts.get(token) ?? 0) + 1);
    }
    return items.filter((_, index) =>
        [...tokensByItem[index]].some((token) => (tokenCounts.get(token) ?? 0) > 1)
    );
}

/**
 * The small, related groups a duplicate call should look at: for each content word, the items
 * in this aisle/section that contain it. A word shared by too many items ("cheese" across a
 * dairy case) is split into alphabetical chunks; a group wholly contained in another is dropped,
 * since that call already covers it.
 */
export function duplicateNeighbourhoods<T extends TidyItemRef>(
    items: T[],
    limit = NEIGHBOURHOOD_LIMIT
): { sharedWord: string; items: T[] }[] {
    const byToken = new Map<string, T[]>();
    for (const item of items) {
        for (const token of contentTokens(item.name)) {
            byToken.set(token, [...(byToken.get(token) ?? []), item]);
        }
    }

    const groups: { sharedWord: string; items: T[] }[] = [];
    for (const [sharedWord, members] of byToken) {
        if (members.length < 2) continue;
        const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
        for (const part of chunk(sorted, limit)) {
            if (part.length >= 2) groups.push({ sharedWord, items: part });
        }
    }

    const idSets = groups.map((group) => new Set(group.items.map((item) => item.id)));
    const isSubsetOf = (a: Set<string>, b: Set<string>) =>
        a.size <= b.size && [...a].every((id) => b.has(id));
    return groups.filter(
        (_, i) =>
            !idSets.some(
                (other, j) =>
                    j !== i &&
                    isSubsetOf(idSets[i], other) &&
                    // Of two identical groups keep the first.
                    (idSets[i].size < other.size || j < i)
            )
    );
}

/** Names rules leave alone that could still be a style problem: a capital after word one. */
export const isStyleCandidate = (name: string): boolean =>
    name
        .trim()
        .split(/\s+/)
        .slice(1)
        .some((word) => /^\p{Lu}/u.test(word));

/** Maps model clusters back onto real items; drops anything invented or already obvious. */
export function resolveDuplicateClusters(
    result: z.infer<typeof tidyDuplicateScanResultSchema>,
    storeId: string,
    items: TidyItemRef[]
): TidyMergeSuggestion[] {
    const byName = new Map(items.map((item) => [normalizeItemName(item.name), item]));
    const suggestions: TidyMergeSuggestion[] = [];
    const claimed = new Set<string>();

    for (const cluster of result.clusters) {
        if (cluster.confidence < SUGGEST_MERGE_CONFIDENCE) continue;
        const members = [cluster.canonicalName, ...cluster.duplicateNames]
            .map((name) => byName.get(normalizeItemName(name)))
            .filter((item): item is TidyItemRef => item !== undefined && !claimed.has(item.id));
        const unique = [...new Map(members.map((item) => [item.id, item])).values()];
        if (unique.length < 2) continue;
        // Same match key throughout means the rule engine already raised it.
        if (new Set(unique.map((item) => itemMatchKey(item.name))).size === 1) continue;

        unique.forEach((item) => claimed.add(item.id));
        suggestions.push(
            buildMerge(storeId, unique, cluster.canonicalName, cluster.reasoning, byName)
        );
    }

    return suggestions;
}

function buildMerge(
    storeId: string,
    members: TidyItemRef[],
    canonicalName: string,
    reasoning: string,
    byName: Map<string, TidyItemRef>
): TidyMergeSuggestion {
    const ordered = [...members].sort((a, b) => b.usageCount - a.usageCount);
    const survivorName = byName.get(normalizeItemName(canonicalName))?.name ?? ordered[0].name;
    return {
        type: "merge",
        key: tidyKeys.merge(
            storeId,
            ordered.map((item) => item.id)
        ),
        source: "ai",
        reasons: ["ai-duplicate"],
        reasoning,
        storeId,
        items: ordered.map(toRef),
        // The model picks among real names; the rules still tidy the one it picked
        // ("Chopped fresh dill" → "Fresh dill").
        canonicalName: suggestItemName(survivorName)?.name ?? survivorName,
    };
}

/**
 * Applies the second opinion to a proposed merge: only the names the verifier kept, only when
 * at least two remain, only when it is sure. Returns null to drop the proposal.
 */
export function applyVerification(
    proposal: TidyMergeSuggestion,
    verdict: z.infer<typeof tidyDuplicateVerifyResultSchema>
): TidyMergeSuggestion | null {
    if (verdict.confidence < VERIFIED_MERGE_CONFIDENCE) return null;
    const byName = new Map(proposal.items.map((item) => [normalizeItemName(item.name), item]));
    const kept = [
        ...new Map(
            verdict.sameProduct
                .map((name) => byName.get(normalizeItemName(name)))
                .filter((item): item is TidyItemRef => item !== undefined)
                .map((item) => [item.id, item])
        ).values(),
    ];
    if (kept.length < 2) return null;
    if (new Set(kept.map((item) => itemMatchKey(item.name))).size === 1) return null;
    return buildMerge(proposal.storeId, kept, verdict.canonicalName, verdict.reasoning, byName);
}

/**
 * Overlapping proposals (an item seen through two shared words) are resolved after verification:
 * the larger confirmed cluster wins, and anything sharing an item with it is dropped.
 */
export function resolveOverlaps(merges: TidyMergeSuggestion[]): TidyMergeSuggestion[] {
    const claimed = new Set<string>();
    const unique = new Map(merges.map((merge) => [merge.key, merge]));
    return [...unique.values()]
        .sort((a, b) => b.items.length - a.items.length)
        .filter((merge) => {
            if (merge.items.some((item) => claimed.has(item.id))) return false;
            merge.items.forEach((item) => claimed.add(item.id));
            return true;
        });
}

/**
 * A style fix may only change capitalization and word order — the match key must survive —
 * and must name an item that exists. Anything else is the model rewriting the product.
 */
export function resolveStyleRenames(
    result: z.infer<typeof tidyStyleResultSchema>,
    input: TidyScanInput,
    items: ScanItem[]
): TidySuggestion[] {
    const suggestions: TidySuggestion[] = [];
    for (const rename of result.renames) {
        const suggestedName = rename.suggestedName.trim();
        if (!suggestedName || suggestedName === rename.name.trim()) continue;
        if (suggestedName.length > MAX_NAME_LENGTH) continue;
        if (itemMatchKey(suggestedName) !== itemMatchKey(rename.name)) continue;

        for (const item of items.filter((candidate) => candidate.name === rename.name)) {
            const store = input.stores.find((candidate) => candidate.id === item.storeId);
            const target = store?.items.find(
                (other) =>
                    other.id !== item.id &&
                    normalizeItemName(other.name) === normalizeItemName(suggestedName)
            );
            suggestions.push({
                type: "rename",
                key: tidyKeys.rename(item.id, suggestedName),
                source: "ai",
                reasons: ["ai-style"],
                reasoning: rename.reasoning,
                storeId: item.storeId,
                item: toRef(item),
                suggestedName: target?.name ?? suggestedName,
                mergesInto: target ? toRef(target) : null,
            });
        }
    }
    return suggestions;
}

/**
 * Existing items that might be the same product as a recipe line: those sharing a content word
 * with it, most words in common first, then most used. A short list per line keeps the model
 * choosing among real candidates instead of scanning hundreds of names.
 */
export function knownItemsForLine(
    text: string,
    vocabulary: readonly string[],
    limit = KNOWN_ITEMS_PER_LINE
): string[] {
    const tokens = contentTokens(text);
    if (tokens.size === 0) return [];
    return vocabulary
        .map((name, order) => ({
            name,
            order,
            shared: [...contentTokens(name)].filter((token) => tokens.has(token)).length,
        }))
        .filter((entry) => entry.shared > 0)
        .sort((a, b) => b.shared - a.shared || a.order - b.order)
        .slice(0, limit)
        .map((entry) => entry.name);
}

export type ShoppingLine = {
    ingredient: IngredientInput;
    knownItems: string[];
};

/**
 * The lines of a recipe worth asking about. A line whose shopping form already resolves to an
 * existing item (same match key) is settled — the resolver will land it there — and costs no call.
 */
export function shoppingLinesToAsk(
    recipe: RecipeInput,
    vocabulary: readonly string[],
    skipIngredientIds: ReadonlySet<string>
): ShoppingLine[] {
    const knownKeys = new Set(vocabulary.map(itemMatchKey));
    return recipe.ingredients
        .filter((ingredient) => !skipIngredientIds.has(ingredient.id))
        .filter(
            (ingredient) => !knownKeys.has(itemMatchKey(ingredient.shoppingName ?? ingredient.name))
        )
        .map((ingredient) => ({
            ingredient,
            knownItems: knownItemsForLine(ingredient.shoppingName ?? ingredient.name, vocabulary),
        }));
}

/**
 * Checks each line's answer against what it was offered: "keep" is no change, "known" must be
 * one of that line's own known items, "clean" is taken (snapped to an existing spelling if it
 * happens to match one) unless it changes nothing the resolver wouldn't already do.
 */
export function resolveShoppingNames(
    result: z.infer<typeof tidyShoppingNameResultSchema>,
    recipe: RecipeInput,
    lines: ShoppingLine[],
    vocabulary: readonly string[]
): TidySuggestion[] {
    const byId = new Map(lines.map((line) => [line.ingredient.id, line]));
    const known = new Map(vocabulary.map((name) => [itemMatchKey(name), name]));
    const suggestions: TidySuggestion[] = [];

    for (const entry of result.lines) {
        const line = byId.get(entry.id);
        const proposed = entry.shoppingName.trim();
        if (!line || entry.choice === "keep" || !proposed || proposed.length > 255) continue;

        let suggested: string;
        if (entry.choice === "known") {
            const offered = line.knownItems.find(
                (name) => normalizeItemName(name) === normalizeItemName(proposed)
            );
            if (!offered) continue; // Not from this line's list: the model wandered.
            suggested = offered;
        } else {
            suggested = known.get(itemMatchKey(proposed)) ?? proposed;
        }

        const { ingredient } = line;
        const currentForm = ingredient.shoppingName ?? ingredient.name;
        if (normalizeItemName(suggested) === normalizeItemName(currentForm)) continue;
        // "Egg" → "Eggs" changes nothing: the resolver lands both on the same item.
        if (itemMatchKey(suggested) === itemMatchKey(currentForm)) continue;
        if (normalizeItemName(suggested) === normalizeItemName(ingredient.name)) continue;

        suggestions.push({
            type: "shoppingName",
            key: tidyKeys.shoppingName(ingredient.id, suggested),
            source: "ai",
            reasons: ["ai-shopping-name"],
            reasoning: entry.reasoning,
            householdId: recipe.householdId,
            recipeId: recipe.recipeId,
            recipeName: recipe.recipeName,
            ingredientId: ingredient.id,
            ingredientName: ingredient.name,
            currentShoppingName: ingredient.shoppingName,
            suggestedShoppingName: suggested,
        });
    }
    return suggestions;
}

const itemIdsOf = (suggestion: TidySuggestion): string[] =>
    suggestion.type === "merge"
        ? suggestion.items.map((item) => item.id)
        : suggestion.type === "rename"
          ? [suggestion.item.id]
          : [];

/**
 * Runs one phase's jobs a few at a time. A failed job is counted, not fatal. `shouldStop` is
 * checked before each job starts, so Stop finishes the calls in flight and keeps their results.
 */
async function runPhase<T>(
    phase: TidyScanPhase,
    jobs: Job<T>[],
    onProgress: (progress: TidyScanProgress) => void,
    shouldStop: () => boolean
): Promise<{ results: T[]; failures: number; ran: number }> {
    const results: T[] = [];
    let failures = 0;
    let done = 0;
    let next = 0;
    onProgress({ phase, done, total: jobs.length });

    const worker = async () => {
        while (next < jobs.length && !shouldStop()) {
            const job = jobs[next++];
            try {
                results.push(await job());
            } catch (error) {
                failures++;
                console.warn(`[tidyScan] a ${phase} call failed`, error);
            }
            onProgress({ phase, done: ++done, total: jobs.length });
        }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
    return { results, failures, ran: done };
}

export type TidyScanResult = {
    suggestions: TidySuggestion[];
    /** Calls that failed; their part of the scan is missing. */
    failures: number;
    calls: number;
    /** True when the user stopped the scan; the results cover what finished. */
    stopped: boolean;
};

export async function runTidyScan(params: {
    input: TidyScanInput;
    vocabulary: string[];
    /** The rule report, so the scan neither repeats a rule suggestion nor a dismissed one. */
    report: TidyReport;
    config: LLMConfig;
    apiKey: string | null;
    onProgress: (progress: TidyScanProgress) => void;
    shouldStop?: () => boolean;
}): Promise<TidyScanResult> {
    const { input, vocabulary, report, config, apiKey, onProgress } = params;
    const shouldStop = params.shouldStop ?? (() => false);
    const ask = <T>(schema: z.ZodType<T>, prompt: string, payload: unknown) =>
        runLLM({
            tier: TIER,
            schema,
            prompt,
            userText: JSON.stringify(payload),
            config,
            apiKey,
        }).then((response) => response.data);

    let failures = 0;
    let calls = 0;
    const tally = (phase: { failures: number; ran: number }) => {
        failures += phase.failures;
        calls += phase.ran;
    };

    // 1. Duplicates — propose, one neighbourhood per call.
    const proposeJobs: Job<TidyMergeSuggestion[]>[] = input.stores.flatMap((store) => {
        const byLocation = new Map<string, TidyItemRef[]>();
        for (const item of store.items) {
            const key = item.locationId ?? "unplaced";
            byLocation.set(key, [...(byLocation.get(key) ?? []), toRef(item)]);
        }
        return [...byLocation.values()].flatMap((group) =>
            duplicateNeighbourhoods(plausibleDuplicates(group)).map(
                (neighbourhood) => async () =>
                    resolveDuplicateClusters(
                        await ask(tidyDuplicateScanResultSchema, TIDY_DUPLICATE_SCAN_PROMPT, {
                            sharedWord: neighbourhood.sharedWord,
                            items: neighbourhood.items.map((item) => item.name),
                        }),
                        store.id,
                        neighbourhood.items
                    )
            )
        );
    });
    const proposed = await runPhase("duplicates", proposeJobs, onProgress, shouldStop);
    tally(proposed);
    const proposals = [...new Map(proposed.results.flat().map((m) => [m.key, m])).values()];

    // 2. Duplicates — verify each proposal on its own.
    const verifyJobs: Job<TidyMergeSuggestion | null>[] = shouldStop()
        ? []
        : proposals.map(
              (proposal) => async () =>
                  applyVerification(
                      proposal,
                      await ask(tidyDuplicateVerifyResultSchema, TIDY_DUPLICATE_VERIFY_PROMPT, {
                          names: proposal.items.map((item) => item.name),
                      })
                  )
          );
    const verified = await runPhase("verify", verifyJobs, onProgress, shouldStop);
    tally(verified);
    const merges = resolveOverlaps(
        verified.results.filter((merge): merge is TidyMergeSuggestion => merge !== null)
    );

    // 3. Style, in small batches.
    const scanItems: ScanItem[] = input.stores.flatMap((store) =>
        store.items.map((item) => ({ ...toRef(item), storeId: store.id }))
    );
    const styleNames = [...new Set(scanItems.map((item) => item.name).filter(isStyleCandidate))];
    const styleJobs: Job<TidySuggestion[]>[] = shouldStop()
        ? []
        : chunk(styleNames, STYLE_BATCH_SIZE).map(
              (batch) => async () =>
                  resolveStyleRenames(
                      await ask(tidyStyleResultSchema, TIDY_STYLE_PROMPT, { names: batch }),
                      input,
                      scanItems
                  )
          );
    const styled = await runPhase("style", styleJobs, onProgress, shouldStop);
    tally(styled);

    // 4. Recipe shopping names, one recipe per call, only the unsettled lines.
    const ruleIngredients = new Set(
        report.suggestions.flatMap((s) => (s.type === "shoppingName" ? [s.ingredientId] : []))
    );
    const shoppingJobs: Job<TidySuggestion[]>[] = shouldStop()
        ? []
        : input.recipes.flatMap((recipe) => {
              const lines = shoppingLinesToAsk(recipe, vocabulary, ruleIngredients);
              if (lines.length === 0) return [];
              return [
                  async () =>
                      resolveShoppingNames(
                          await ask(tidyShoppingNameResultSchema, TIDY_SHOPPING_NAME_PROMPT, {
                              recipeName: recipe.recipeName,
                              lines: lines.map(({ ingredient, knownItems }) => ({
                                  id: ingredient.id,
                                  text: ingredient.shoppingName ?? ingredient.name,
                                  knownItems,
                              })),
                          }),
                          recipe,
                          lines,
                          vocabulary
                      ),
              ];
          });
    const shopping = await runPhase("shopping", shoppingJobs, onProgress, shouldStop);
    tally(shopping);

    const suggestions = [...merges, ...styled.results.flat(), ...shopping.results.flat()];
    const skip = new Set([...report.dismissedKeys, ...report.suggestions.map((s) => s.key)]);
    // An AI fix touching an item a rule suggestion is already about would compete with it
    // (two cards merging "Carrots" different ways); the rule one goes first.
    // Likewise an AI style rename of an item an AI merge already names: the merge decides it.
    const ruleItemIds = new Set(report.suggestions.flatMap(itemIdsOf));
    const mergedItemIds = new Set(merges.flatMap(itemIdsOf));
    const unique = new Map<string, TidySuggestion>();
    for (const suggestion of suggestions) {
        if (skip.has(suggestion.key)) continue;
        if (itemIdsOf(suggestion).some((id) => ruleItemIds.has(id))) continue;
        if (suggestion.type === "rename" && mergedItemIds.has(suggestion.item.id)) continue;
        unique.set(suggestion.key, suggestion);
    }
    return { suggestions: [...unique.values()], failures, calls, stopped: shouldStop() };
}
