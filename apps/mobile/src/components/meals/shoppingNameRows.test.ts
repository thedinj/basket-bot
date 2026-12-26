import { describe, expect, it } from "vitest";
import {
    applyRowShoppingNames,
    rowsToCheck,
    shoppingNameCheckKey,
    type ShoppingNameRow,
} from "./shoppingNameRows";

const row = (rowKey: string, name: string, extra: Partial<ShoppingNameRow> = {}) => ({
    rowKey,
    name,
    shoppingName: "",
    excluded: false,
    shopExpanded: false,
    ...extra,
});

describe("rowsToCheck", () => {
    const originals = [
        row("a", "Diced carrot", { id: "1" }),
        row("b", "Onion", { id: "2" }),
        row("c", "Chopped dill", { id: "3", excluded: true }),
    ];
    const keys = (rows: ShoppingNameRow[], checked = new Set<string>()) =>
        rowsToCheck(rows, originals, checked).map((r) => r.rowKey);

    it("leaves untouched lines alone, however they are worded", () => {
        expect(keys(originals)).toEqual([]);
    });

    it("checks new lines, reworded lines, and lines switched back on", () => {
        const [a, b, c] = originals;
        expect(
            keys([a, { ...b, name: "Small onion" }, { ...c, excluded: false }, row("d", "Milk")])
        ).toEqual(["b", "c", "d"]);
    });

    it("skips blank and excluded lines", () => {
        expect(keys([row("d", " "), row("e", "Salt", { excluded: true })])).toEqual([]);
    });

    it("asks once per wording, so an undone proposal stays undone", () => {
        const typed = row("d", "Small onion");
        expect(keys([typed], new Set([shoppingNameCheckKey(typed)]))).toEqual([]);
    });
});

describe("applyRowShoppingNames", () => {
    const fix = (ingredientId: string, shoppingName: string) => ({
        ingredientId,
        shoppingName,
        reasoning: "",
    });

    it("fills in and reveals the shopping name, leaving the cooking name", () => {
        const [a, b] = applyRowShoppingNames(
            [row("a", "Small onion"), row("b", "Milk")],
            [fix("a", "Onion")]
        );
        expect(a).toMatchObject({ name: "Small onion", shoppingName: "Onion", shopExpanded: true });
        expect(b.shopExpanded).toBe(false);
    });

    it("clears a bad override when the cooking name was right", () => {
        const [a] = applyRowShoppingNames(
            [row("a", "Ground beef", { shoppingName: "Beef" })],
            [fix("a", "Ground beef")]
        );
        expect(a.shoppingName).toBe("");
    });
});
