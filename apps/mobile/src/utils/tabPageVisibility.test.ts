import { describe, expect, it } from "vitest";
import { planTabPageFixes, type TabPageState } from "./tabPageVisibility";

const page = (href: string | null, flags: Partial<TabPageState> = {}): TabPageState => ({
    href,
    hidden: false,
    invisible: false,
    ...flags,
});
const hidden = { hidden: true };

describe("planTabPageFixes", () => {
    it("leaves a healthy outlet alone", () => {
        const pages = [page("/shoppinglist"), page("/recipes", hidden), page("/plans", hidden)];
        expect(planTabPageFixes(pages, "/shoppinglist")).toEqual([null, null, null]);
    });

    it("hides a leftover page covering the current one (the reported Recipes bug)", () => {
        const pages = [page("/shoppinglist"), page("/recipes"), page("/plans", hidden)];
        expect(planTabPageFixes(pages, "/shoppinglist")).toEqual([null, "hide", null]);
    });

    it("swaps pages when a reversed transition left the wrong one showing", () => {
        const pages = [page("/recipes"), page("/plans", hidden)];
        expect(planTabPageFixes(pages, "/plans")).toEqual(["hide", "show"]);
    });

    it("reveals a current page stuck invisible", () => {
        expect(planTabPageFixes([page("/plans", { invisible: true })], "/plans")).toEqual(["show"]);
    });

    it("never blanks the outlet when the current page isn't mounted", () => {
        expect(planTabPageFixes([page("/recipes"), page(null)], "/plans")).toEqual([null, null]);
    });
});
