import { describe, expect, it } from "vitest";
import {
    buildItemVocabulary,
    buildTidySuggestions,
    tidyKeys,
    type TidyInput,
    type TidyInputItem,
} from "./tidySuggestions";

let seq = 0;
const item = (
    name: string,
    usageCount = 0,
    createdAt = "2026-01-01T00:00:00.000Z"
): TidyInputItem => ({
    id: `item-${++seq}`,
    name,
    usageCount,
    createdAt,
});

const input = (overrides: Partial<TidyInput>): TidyInput => ({
    stores: [],
    recipes: [],
    dismissedKeys: new Set(),
    ...overrides,
});

describe("buildTidySuggestions — store items", () => {
    it("merges a plural cluster into the most-used name", () => {
        const lemon = item("Lemon", 26);
        const lemons = item("Lemons", 1);
        const [suggestion] = buildTidySuggestions(
            input({ stores: [{ id: "s1", items: [lemons, lemon] }] })
        );

        expect(suggestion).toMatchObject({
            type: "merge",
            canonicalName: "Lemon",
            reasons: ["duplicate"],
            items: [{ id: lemon.id }, { id: lemons.id }],
        });
    });

    it("applies the style fix to a merge survivor's name", () => {
        const inverted = item("Thyme, fresh", 6);
        const natural = item("Fresh thyme", 5);
        const [suggestion] = buildTidySuggestions(
            input({ stores: [{ id: "s1", items: [inverted, natural] }] })
        );
        expect(suggestion).toMatchObject({ type: "merge", canonicalName: "Fresh thyme" });
    });

    it("does not raise a separate rename for an item a merge already covers", () => {
        const suggestions = buildTidySuggestions(
            input({ stores: [{ id: "s1", items: [item("Thyme, fresh"), item("Fresh thyme")] }] })
        );
        expect(suggestions.map((s) => s.type)).toEqual(["merge"]);
    });

    it("flags a rename that lands on another item's name", () => {
        const chopped = item("Chopped green pepper");
        const green = item("Green pepper", 9);
        const suggestions = buildTidySuggestions(
            input({ stores: [{ id: "s1", items: [chopped, green] }] })
        );
        expect(suggestions).toEqual([
            expect.objectContaining({
                type: "rename",
                item: expect.objectContaining({ id: chopped.id }),
                suggestedName: "Green pepper",
                mergesInto: expect.objectContaining({ id: green.id }),
            }),
        ]);
    });

    it("keeps stores apart", () => {
        const suggestions = buildTidySuggestions(
            input({
                stores: [
                    { id: "s1", items: [item("Lemon")] },
                    { id: "s2", items: [item("Lemons")] },
                ],
            })
        );
        expect(suggestions).toEqual([]);
    });

    it("drops dismissed suggestions", () => {
        const a = item("Lemon");
        const b = item("Lemons");
        const suggestions = buildTidySuggestions(
            input({
                stores: [{ id: "s1", items: [a, b] }],
                dismissedKeys: new Set([tidyKeys.merge("s1", [b.id, a.id])]),
            })
        );
        expect(suggestions).toEqual([]);
    });
});

describe("buildTidySuggestions — recipe shopping names", () => {
    const recipe = (ingredients: TidyInput["recipes"][number]["ingredients"]) => ({
        householdId: "h1",
        recipeId: "r1",
        recipeName: "Soup",
        ingredients,
    });

    it("sets a shopping name without touching the cooking name", () => {
        const [suggestion] = buildTidySuggestions(
            input({
                recipes: [
                    recipe([
                        {
                            id: "i1",
                            name: "Small onion, finely minced",
                            shoppingName: null,
                            excluded: false,
                        },
                    ]),
                ],
            })
        );
        expect(suggestion).toMatchObject({
            type: "shoppingName",
            ingredientName: "Small onion, finely minced",
            suggestedShoppingName: "Onion",
        });
    });

    it("prefers the spelling the stores already use", () => {
        const [suggestion] = buildTidySuggestions(
            input({
                stores: [{ id: "s1", items: [item("Lemon", 26)] }],
                recipes: [
                    recipe([
                        {
                            id: "i1",
                            name: "Juice of 2 lemons",
                            shoppingName: null,
                            excluded: false,
                        },
                    ]),
                ],
            })
        );
        expect(suggestion).toMatchObject({ suggestedShoppingName: "Lemon" });
    });

    it("skips a line the resolver already lands on an existing item", () => {
        const suggestions = buildTidySuggestions(
            input({
                stores: [{ id: "s1", items: [item("White onion", 3)] }],
                recipes: [
                    recipe([
                        { id: "i1", name: "Onion, white", shoppingName: null, excluded: false },
                    ]),
                ],
            })
        );
        expect(suggestions).toEqual([]);
    });

    it("skips excluded ingredients and ones that already shop fine", () => {
        const suggestions = buildTidySuggestions(
            input({
                recipes: [
                    recipe([
                        { id: "i1", name: "Chopped walnuts", shoppingName: null, excluded: true },
                        { id: "i2", name: "Fresh basil", shoppingName: null, excluded: false },
                        { id: "i3", name: "Diced carrot", shoppingName: "Carrot", excluded: false },
                    ]),
                ],
            })
        );
        expect(suggestions).toEqual([]);
    });
});

describe("buildItemVocabulary", () => {
    it("keeps one name per match key, the most used, ordered by total usage", () => {
        expect(
            buildItemVocabulary([
                { id: "s1", items: [item("Lemons", 1), item("Milk", 10)] },
                { id: "s2", items: [item("Lemon", 26)] },
            ])
        ).toEqual(["Lemon", "Milk"]);
    });
});
