import { describe, expect, it, vi } from "vitest";
import {
    checkShoppingNames,
    createItemMatcher,
    resolveShoppingNames,
    shoppingLinesToAsk,
} from "./shoppingNames";

const line = (id: string, name: string, shoppingName: string | null = null) => ({
    id,
    name,
    shoppingName,
});
const answer = (id: string, choice: "keep" | "known" | "clean", shoppingName = "") => ({
    id,
    choice,
    shoppingName,
    reasoning: "",
});

const vocabulary = [
    "Lemon",
    "Onion",
    "Yellow onion",
    "Heavy whipping cream",
    "Butter",
    "Ground beef",
    "Ground pork",
    "Long grain rice",
    "Panko breadcrumbs",
    "Jalapeño pepper",
    "Turmeric",
];
const matcher = createItemMatcher(vocabulary);

describe("candidatesFor", () => {
    it("offers only items sharing a word, closest first", () => {
        expect(matcher.candidatesFor("Finely chopped yellow onion")).toEqual([
            "Yellow onion",
            "Onion",
        ]);
    });

    it("ranks a distinctive word above a common one", () => {
        expect(matcher.candidatesFor("Ground turmeric")[0]).toBe("Turmeric");
    });

    it("sees through split words and accents", () => {
        expect(matcher.candidatesFor("Fine dry bread crumbs")).toEqual(["Panko breadcrumbs"]);
        expect(matcher.candidatesFor("Jalapeno")).toEqual(["Jalapeño pepper"]);
    });
});

describe("candidatesFor with a cooking name", () => {
    it("does not let kitchen steps outrank the product", () => {
        const items = createItemMatcher(["Finely shredded chicken", "Milk", "Jalapeño pepper"]);
        expect(items.candidatesFor("Jalapeño", "Small jalapeño, finely diced")[0]).toBe(
            "Jalapeño pepper"
        );
    });
});

describe("shoppingLinesToAsk", () => {
    const asked = (...ingredients: ReturnType<typeof line>[]) =>
        shoppingLinesToAsk(ingredients, matcher).map((l) => l.ingredient.id);

    it("never asks about a line that lands cleanly on an existing item", () => {
        expect(asked(line("a", "Butter"), line("b", "Lemons"), line("c", "butter"))).toEqual([]);
    });

    it("asks when it lands on an item but is badly spelled", () => {
        expect(asked(line("a", "Rice, long grain"))).toEqual(["a"]);
    });

    it("looks for candidates in the cooking name too when an override lost the word", () => {
        const [asking] = shoppingLinesToAsk([line("a", "Minced ground beef", "Mince")], matcher);
        expect(asking.knownItems[0]).toBe("Ground beef");
    });
});

describe("resolveShoppingNames", () => {
    const resolve = (
        ingredients: ReturnType<typeof line>[],
        lines: ReturnType<typeof answer>[],
        using = matcher
    ) => resolveShoppingNames({ lines }, shoppingLinesToAsk(ingredients, using), using);

    it("accepts a known pick only from that line's own list", () => {
        const review = resolve(
            [line("a", "Juice of 2 lemons"), line("b", "Finely chopped yellow onion")],
            [answer("a", "known", "Lemon"), answer("b", "known", "Heavy whipping cream")]
        );
        expect(review.fixes).toEqual([expect.objectContaining({ shoppingName: "Lemon" })]);
        // The wandering answer is not a verdict, so the rules' suggestion still stands.
        expect(review.reviewedIds).toEqual(["a"]);
    });

    it("snaps a cleaned name to an existing spelling", () => {
        const { fixes } = resolve(
            [line("a", "Finely chopped yellow onion")],
            [answer("a", "clean", "Yellow onions")]
        );
        expect(fixes).toEqual([expect.objectContaining({ shoppingName: "Yellow onion" })]);
    });

    it("respells a line that already matches but reads badly", () => {
        const { fixes } = resolve(
            [line("a", "Rice, long grain")],
            [answer("a", "known", "Long grain rice")]
        );
        expect(fixes).toEqual([expect.objectContaining({ shoppingName: "Long grain rice" })]);
    });

    it("drops a plural-only change and counts a keep as reviewed", () => {
        const review = resolve(
            [line("a", "Egg"), line("b", "Salmon")],
            [answer("a", "clean", "Eggs"), answer("b", "keep")],
            createItemMatcher([])
        );
        expect(review).toEqual({ fixes: [], reviewedIds: ["a", "b"] });
    });
});

describe("checkShoppingNames", () => {
    it("makes no call when every line is settled", async () => {
        const ask = vi.fn();
        const fixes = await checkShoppingNames({
            recipeName: "Toast",
            ingredients: [line("a", "Butter")],
            vocabulary,
            ask,
        });
        expect(fixes).toEqual([]);
        expect(ask).not.toHaveBeenCalled();
    });

    it("sends the cooking wording only where an override hides it", async () => {
        const ask = vi.fn().mockResolvedValue({ lines: [answer("a", "known", "Ground beef")] });
        const fixes = await checkShoppingNames({
            recipeName: "Chili",
            ingredients: [line("a", "Minced beef", "Beef"), line("b", "Small onion")],
            vocabulary,
            ask,
        });
        const [, payload] = ask.mock.calls[0];
        expect(payload.lines[0]).toMatchObject({ text: "Beef", recipeText: "Minced beef" });
        expect(payload.lines[1]).not.toHaveProperty("recipeText");
        expect(fixes).toEqual([expect.objectContaining({ shoppingName: "Ground beef" })]);
    });
});
