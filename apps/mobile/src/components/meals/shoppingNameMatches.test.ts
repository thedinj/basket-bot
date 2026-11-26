import { describe, expect, it } from "vitest";
import { rankShoppingNameMatches } from "./shoppingNameMatches";

const vocabulary = ["Lemon", "Onion", "Yellow onion", "Red onion", "Heavy whipping cream", "Milk"];

describe("rankShoppingNameMatches", () => {
    it("finds the existing item behind a recipe line's wording, most specific first", () => {
        expect(rankShoppingNameMatches("Finely chopped yellow onion", vocabulary, [])).toEqual([
            "Yellow onion",
            "Onion",
        ]);
    });

    it("puts the same item first, across plurals", () => {
        expect(rankShoppingNameMatches("Lemons", vocabulary, [])[0]).toBe("Lemon");
    });

    it("matches what is being typed", () => {
        expect(rankShoppingNameMatches("heavy", vocabulary, [])).toEqual(["Heavy whipping cream"]);
    });

    it("does not offer what is already in the field", () => {
        expect(rankShoppingNameMatches("Onion", vocabulary, ["Onion"])).not.toContain("Onion");
    });

    it("does not offer the cooking name itself", () => {
        expect(rankShoppingNameMatches("Milk", vocabulary, ["", "Milk"])).toEqual([]);
    });

    it("offers nothing for an empty query", () => {
        expect(rankShoppingNameMatches("  ", vocabulary, [])).toEqual([]);
    });
});
