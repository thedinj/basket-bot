import type { TidyMergeSuggestion, TidyReport, TidyScanInput } from "@basket-bot/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const runLLM = vi.hoisted(() => vi.fn());
vi.mock("../shared/runLLM", () => ({ runLLM }));

import type { LLMConfig } from "../config/llmConfig";
import {
    applyVerification,
    duplicateNeighbourhoods,
    isStyleCandidate,
    knownItemsForLine,
    plausibleDuplicates,
    resolveDuplicateClusters,
    resolveOverlaps,
    resolveShoppingNames,
    resolveStyleRenames,
    runTidyScan,
    shoppingLinesToAsk,
    type TidyScanProgress,
} from "./tidyScan";
import {
    TIDY_DUPLICATE_SCAN_PROMPT,
    TIDY_DUPLICATE_VERIFY_PROMPT,
    TIDY_SHOPPING_NAME_PROMPT,
    TIDY_STYLE_PROMPT,
} from "./tidyScanPrompts";

const ref = (id: string, name: string, usageCount = 0) => ({ id, name, usageCount });

describe("plausibleDuplicates", () => {
    it("keeps only items sharing a content word with a neighbour", () => {
        const items = [ref("a", "Heavy cream"), ref("b", "Heavy whipping cream"), ref("c", "Milk")];
        expect(plausibleDuplicates(items).map((i) => i.id)).toEqual(["a", "b"]);
    });
});

describe("isStyleCandidate", () => {
    it("flags a capital after the first word only", () => {
        expect(isStyleCandidate("Penne Pasta")).toBe(true);
        expect(isStyleCandidate("Penne pasta")).toBe(false);
        expect(isStyleCandidate("Milk")).toBe(false);
    });
});

describe("duplicateNeighbourhoods", () => {
    it("asks about each shared word separately, not the whole section", () => {
        const groups = duplicateNeighbourhoods([
            ref("a", "Heavy cream"),
            ref("b", "Heavy whipping cream"),
            ref("c", "Sour cream"),
            ref("d", "Cream cheese"),
            ref("e", "Cottage cheese"),
        ]);
        expect(groups.map((g) => [g.sharedWord, g.items.map((i) => i.id).join("")])).toEqual([
            ["cream", "dabc"],
            ["cheese", "ed"],
        ]);
    });

    it("drops a group another one already covers", () => {
        expect(
            duplicateNeighbourhoods([ref("a", "Heavy cream"), ref("b", "Heavy whipping cream")])
        ).toHaveLength(1);
    });

    it("splits a word shared too widely into small chunks", () => {
        const items = Array.from({ length: 30 }, (_, i) => ref(`i${i}`, `Cheese ${i}`));
        const groups = duplicateNeighbourhoods(items, 12);
        expect(groups.every((g) => g.items.length <= 12)).toBe(true);
        expect(new Set(groups.flatMap((g) => g.items.map((i) => i.id))).size).toBe(30);
    });
});

describe("resolveDuplicateClusters", () => {
    const items = [
        ref("a", "Heavy whipping cream", 11),
        ref("b", "Heavy cream", 6),
        ref("c", "Half and half", 2),
    ];
    const cluster = (canonicalName: string, duplicateNames: string[], confidence = 0.9) => ({
        canonicalName,
        duplicateNames,
        confidence,
        reasoning: "",
    });

    it("maps a cluster onto real items, most used first", () => {
        const [suggestion] = resolveDuplicateClusters(
            { clusters: [cluster("Heavy whipping cream", ["Heavy cream"])] },
            "s1",
            items
        );
        expect(suggestion).toMatchObject({
            type: "merge",
            source: "ai",
            canonicalName: "Heavy whipping cream",
            items: [{ id: "a" }, { id: "b" }],
        });
    });

    it("tidies the survivor name the model picked", () => {
        const [suggestion] = resolveDuplicateClusters(
            { clusters: [cluster("Chopped fresh dill", ["Dill weed"])] },
            "s1",
            [ref("a", "Chopped fresh dill", 2), ref("b", "Dill weed", 1)]
        );
        expect(suggestion).toMatchObject({ canonicalName: "Fresh dill" });
    });

    it("drops invented names, low confidence, and clusters rules already raise", () => {
        expect(
            resolveDuplicateClusters(
                {
                    clusters: [
                        cluster("Cream", ["Heavy cream"]),
                        cluster("Heavy cream", ["Half and half"], 0.4),
                    ],
                },
                "s1",
                items
            )
        ).toEqual([]);
        expect(
            resolveDuplicateClusters({ clusters: [cluster("Lemon", ["Lemons"], 0.99)] }, "s1", [
                ref("x", "Lemon"),
                ref("y", "Lemons"),
            ])
        ).toEqual([]);
    });
});

const proposal = (items: ReturnType<typeof ref>[]): TidyMergeSuggestion => ({
    type: "merge",
    key: `merge:s1:${items.map((i) => i.id).join(",")}`,
    source: "ai",
    reasons: ["ai-duplicate"],
    reasoning: "",
    storeId: "s1",
    items,
    canonicalName: items[0].name,
});

describe("applyVerification", () => {
    const cream = [
        ref("a", "Heavy whipping cream", 11),
        ref("b", "Heavy cream", 6),
        ref("c", "Sour cream", 2),
    ];

    it("keeps only what the second opinion confirms", () => {
        expect(
            applyVerification(proposal(cream), {
                sameProduct: ["Heavy cream", "Heavy whipping cream"],
                canonicalName: "Heavy whipping cream",
                confidence: 0.9,
                reasoning: "interchangeable",
            })
        ).toMatchObject({
            items: [{ id: "a" }, { id: "b" }],
            canonicalName: "Heavy whipping cream",
        });
    });

    it("rejects an unsure or one-item verdict", () => {
        const base = { canonicalName: "Heavy cream", reasoning: "" };
        expect(
            applyVerification(proposal(cream), {
                ...base,
                sameProduct: ["Heavy cream", "Heavy whipping cream"],
                confidence: 0.6,
            })
        ).toBeNull();
        expect(
            applyVerification(proposal(cream), {
                ...base,
                sameProduct: ["Heavy cream"],
                confidence: 0.95,
            })
        ).toBeNull();
    });
});

describe("resolveOverlaps", () => {
    it("keeps the larger cluster when two share an item", () => {
        const big = proposal([ref("a", "A"), ref("b", "B"), ref("c", "C")]);
        const small = proposal([ref("a", "A"), ref("d", "D")]);
        expect(resolveOverlaps([small, big])).toEqual([big]);
    });
});

describe("resolveStyleRenames", () => {
    const input: TidyScanInput = {
        stores: [
            { id: "s1", name: "Store", items: [{ ...ref("a", "Penne Pasta"), locationId: null }] },
        ],
        recipes: [],
    };
    const items = [{ ...ref("a", "Penne Pasta"), storeId: "s1" }];

    it("accepts a capitalization fix", () => {
        const [suggestion] = resolveStyleRenames(
            {
                renames: [
                    { name: "Penne Pasta", suggestedName: "Penne pasta", reasoning: "generic" },
                ],
            },
            input,
            items
        );
        expect(suggestion).toMatchObject({ type: "rename", suggestedName: "Penne pasta" });
    });

    it("refuses a rewrite that changes what the item is", () => {
        expect(
            resolveStyleRenames(
                { renames: [{ name: "Penne Pasta", suggestedName: "Rigatoni", reasoning: "" }] },
                input,
                items
            )
        ).toEqual([]);
    });
});

describe("shopping lines", () => {
    const vocabulary = ["Lemon", "Onion", "Yellow onion", "Heavy whipping cream", "Butter"];
    const recipe = {
        householdId: "h1",
        recipeId: "r1",
        recipeName: "Lemon bars",
        ingredients: [
            { id: "i1", name: "Juice of 2 lemons", shoppingName: null },
            { id: "i2", name: "Butter", shoppingName: null },
            { id: "i3", name: "Finely chopped yellow onion", shoppingName: null },
            { id: "i4", name: "Egg", shoppingName: null },
        ],
    };

    it("offers each line only the existing items it shares a word with", () => {
        expect(knownItemsForLine("Finely chopped yellow onion", vocabulary)).toEqual([
            "Yellow onion",
            "Onion",
        ]);
    });

    it("never sends a line that already lands on an existing item", () => {
        const lines = shoppingLinesToAsk(recipe, vocabulary, new Set(["i4"]));
        expect(lines.map((line) => line.ingredient.id)).toEqual(["i1", "i3"]);
    });

    it("accepts a known pick only from that line's own list", () => {
        const lines = shoppingLinesToAsk(recipe, vocabulary, new Set());
        const suggestions = resolveShoppingNames(
            {
                lines: [
                    { id: "i1", choice: "known", shoppingName: "Lemon", reasoning: "buy lemons" },
                    {
                        id: "i3",
                        choice: "known",
                        shoppingName: "Heavy whipping cream",
                        reasoning: "",
                    },
                    { id: "i4", choice: "keep", shoppingName: "", reasoning: "" },
                ],
            },
            recipe,
            lines,
            vocabulary
        );
        expect(suggestions).toEqual([
            expect.objectContaining({ ingredientId: "i1", suggestedShoppingName: "Lemon" }),
        ]);
    });

    it("takes a cleaned name, snapped to an existing spelling", () => {
        const lines = shoppingLinesToAsk(recipe, vocabulary, new Set());
        const suggestions = resolveShoppingNames(
            {
                lines: [
                    { id: "i3", choice: "clean", shoppingName: "Yellow onions", reasoning: "" },
                ],
            },
            recipe,
            lines,
            vocabulary
        );
        expect(suggestions).toEqual([
            expect.objectContaining({ ingredientId: "i3", suggestedShoppingName: "Yellow onion" }),
        ]);
    });

    it("drops a plural-only change, which the resolver already handles", () => {
        const eggs = { ...recipe, ingredients: [{ id: "i5", name: "Egg", shoppingName: null }] };
        const lines = shoppingLinesToAsk(eggs, [], new Set());
        expect(
            resolveShoppingNames(
                { lines: [{ id: "i5", choice: "clean", shoppingName: "Eggs", reasoning: "" }] },
                eggs,
                lines,
                []
            )
        ).toEqual([]);
    });
});

describe("runTidyScan", () => {
    const config = {} as LLMConfig;
    const report: TidyReport = { stores: [], suggestions: [], aliases: [], dismissedKeys: [] };
    const input: TidyScanInput = {
        stores: [
            {
                id: "s1",
                name: "Store",
                items: [
                    { ...ref("a", "Heavy whipping cream", 11), locationId: "dairy" },
                    { ...ref("b", "Heavy cream", 6), locationId: "dairy" },
                    { ...ref("c", "Penne Pasta", 1), locationId: "pasta" },
                ],
            },
        ],
        recipes: [
            {
                householdId: "h1",
                recipeId: "r1",
                recipeName: "Soup",
                ingredients: [{ id: "i1", name: "Finely chopped onion", shoppingName: null }],
            },
        ],
    };

    beforeEach(() => {
        runLLM.mockReset();
    });

    /** A fake model that answers each prompt sensibly, with the verifier's verdict supplied. */
    const answerWith = (verdict: object) =>
        runLLM.mockImplementation(async ({ prompt }: { prompt: string }) => {
            switch (prompt) {
                case TIDY_DUPLICATE_SCAN_PROMPT:
                    return {
                        data: {
                            clusters: [
                                {
                                    canonicalName: "Heavy whipping cream",
                                    duplicateNames: ["Heavy cream"],
                                    confidence: 0.9,
                                    reasoning: "same",
                                },
                            ],
                        },
                    };
                case TIDY_DUPLICATE_VERIFY_PROMPT:
                    return { data: verdict };
                case TIDY_STYLE_PROMPT:
                    return {
                        data: {
                            renames: [
                                {
                                    name: "Penne Pasta",
                                    suggestedName: "Penne pasta",
                                    reasoning: "",
                                },
                            ],
                        },
                    };
                case TIDY_SHOPPING_NAME_PROMPT:
                    return {
                        data: {
                            lines: [
                                { id: "i1", choice: "clean", shoppingName: "Onion", reasoning: "" },
                            ],
                        },
                    };
                default:
                    throw new Error("unexpected prompt");
            }
        });

    const confirmed = {
        sameProduct: ["Heavy cream", "Heavy whipping cream"],
        canonicalName: "Heavy whipping cream",
        confidence: 0.92,
        reasoning: "interchangeable",
    };

    it("runs the four phases in order, each call on the smart tier", async () => {
        answerWith(confirmed);
        const phases: string[] = [];
        const result = await runTidyScan({
            input,
            vocabulary: [],
            report,
            config,
            apiKey: null,
            onProgress: (p: TidyScanProgress) => {
                if (phases.at(-1) !== p.phase) phases.push(p.phase);
            },
        });

        expect(phases).toEqual(["duplicates", "verify", "style", "shopping"]);
        expect(result.suggestions.map((s) => s.type).sort()).toEqual([
            "merge",
            "rename",
            "shoppingName",
        ]);
        expect(runLLM.mock.calls.every(([options]) => options.tier === "smart")).toBe(true);
        expect(result).toMatchObject({ calls: 4, failures: 0, stopped: false });
    });

    it("drops a merge the verifier rejects", async () => {
        answerWith({ sameProduct: [], canonicalName: "", confidence: 0.9, reasoning: "different" });
        const result = await runTidyScan({
            input,
            vocabulary: [],
            report,
            config,
            apiKey: null,
            onProgress: () => {},
        });
        expect(result.suggestions.some((s) => s.type === "merge")).toBe(false);
    });

    it("stops starting calls once asked, keeping what finished", async () => {
        answerWith(confirmed);
        let stop = false;
        const result = await runTidyScan({
            input,
            vocabulary: [],
            report,
            config,
            apiKey: null,
            onProgress: (p) => {
                if (p.phase === "duplicates" && p.done === 1) stop = true;
            },
            shouldStop: () => stop,
        });
        expect(result).toMatchObject({ calls: 1, stopped: true, suggestions: [] });
    });
});
