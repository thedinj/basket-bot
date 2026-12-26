import type { ShoppingListItemWithDetails } from "@basket-bot/core";
import { describe, expect, it } from "vitest";
import { FLYING_PIECES, launchPoint, SETTLED_PIECES, throwKeyframes } from "./confetti";
import {
    computeTripFacts,
    didUserFinishTrip,
    formatReceipt,
    GENERAL_LINES,
    isTripComplete,
    notableLines,
    pickLine,
    type TripFacts,
} from "./tripRules";
import { markCelebrated, recallTrip } from "./tripMemory";

const ME = "me";
const THEM = "them";

const item = (id: string, overrides: Partial<ShoppingListItemWithDetails> = {}) =>
    ({
        id,
        isChecked: true,
        checkedAt: null,
        checkedBy: null,
        ...overrides,
    }) as ShoppingListItemWithDetails;

const facts = (overrides: Partial<TripFacts> = {}): TripFacts => ({
    itemCount: 12,
    minutes: 26,
    snoozedCount: 0,
    finishedAt: new Date(2026, 2, 15, 14, 0),
    isShared: false,
    ...overrides,
});

describe("didUserFinishTrip", () => {
    const before = [item("a"), item("b", { isChecked: false })];

    it("is true for our own check, before and after the server stamps it", () => {
        expect(didUserFinishTrip(before, [item("a"), item("b")], ME)).toBe(true);
        expect(didUserFinishTrip(before, [item("a"), item("b", { checkedBy: ME })], ME)).toBe(true);
    });

    it("is false when somebody else checked the last item", () => {
        expect(didUserFinishTrip(before, [item("a"), item("b", { checkedBy: THEM })], ME)).toBe(
            false
        );
    });

    it("is false when the last unchecked item was removed, snoozed or hidden", () => {
        expect(didUserFinishTrip(before, [item("a")], ME)).toBe(false);
    });

    it("is false for a list that was already complete, still isn't, or is empty", () => {
        expect(didUserFinishTrip([item("a")], [item("a")], ME)).toBe(false);
        expect(didUserFinishTrip(before, before, ME)).toBe(false);
        expect(didUserFinishTrip(before, [], ME)).toBe(false);
        expect(isTripComplete([])).toBe(false);
    });
});

describe("computeTripFacts", () => {
    const at = (time: string) => ({ checkedAt: `2026-03-15T${time}:00.000Z` });

    it("measures from the first check to the last", () => {
        const result = computeTripFacts([item("a", at("10:26")), item("b", at("10:00"))], 3, ME);
        expect(result).toMatchObject({ itemCount: 2, minutes: 26, snoozedCount: 3 });
    });

    it("omits a span that can't be one trip", () => {
        const minutes = (a: string, b: string) =>
            computeTripFacts([item("a", at(a)), item("b", at(b))], 0, ME).minutes;
        expect(minutes("08:00", "18:00")).toBeNull();
        expect(minutes("08:00", "08:00")).toBeNull();
        expect(computeTripFacts([item("a")], 0, ME)).toMatchObject({
            minutes: null,
            finishedAt: null,
        });
    });

    it("is shared only when somebody else checked something", () => {
        const shared = (checkedBy: string | null) =>
            computeTripFacts([item("a", { checkedBy })], 0, ME).isShared;
        expect(shared(THEM)).toBe(true);
        expect(shared(ME)).toBe(false);
        expect(shared(null)).toBe(false);
    });
});

describe("formatReceipt", () => {
    it("leaves out what is unknown or zero", () => {
        expect(formatReceipt(facts({ snoozedCount: 3 }))).toBe("12 items · 26 min · 3 snoozed");
        expect(formatReceipt(facts({ itemCount: 1, minutes: null }))).toBe("1 item");
    });
});

describe("the robot's line", () => {
    it("has nothing to add about an ordinary trip, snoozed leftovers included", () => {
        expect(notableLines(facts({ snoozedCount: 9 }))).toEqual([]);
    });

    it.each([
        [{ itemCount: 1 }, "One item. A saga for the ages."],
        [{ itemCount: 34 }, "34 items. The cart has filed a complaint."],
        [{ minutes: 9 }, "Nine minutes. Statistically adequate."],
        [{ minutes: 1 }, "One minute. Statistically adequate."],
        [{ minutes: 72 }, "72 minutes. I aged. I do not age."],
        [
            { finishedAt: new Date(2026, 2, 15, 23, 10) },
            "Groceries at 23:10. I will not be asking questions.",
        ],
        [
            { finishedAt: new Date(2026, 2, 15, 6, 40) },
            "Groceries at 06:40. One of us did not need to be awake.",
        ],
        [{ isShared: true }, "A joint operation. Credit will be distributed unevenly."],
    ])("notices %o", (overrides, line) => {
        expect(notableLines(facts(overrides))).toContain(line);
    });

    it("uses a notable line only some of the time", () => {
        const huge = facts({ itemCount: 34 });
        expect(notableLines(huge)).toContain(pickLine(huge, null, () => 0));
        expect(GENERAL_LINES).toContain(pickLine(huge, null, () => 0.9));
    });

    it("never repeats the previous line", () => {
        for (const last of GENERAL_LINES) {
            for (const roll of [0, 0.5, 0.999]) {
                const line = pickLine(facts(), last, () => roll);
                expect(line).toBeTruthy();
                expect(line).not.toBe(last);
            }
        }
    });
});

describe("recallTrip", () => {
    it("keeps the line and the celebration until an item joins the list", () => {
        const first = recallTrip("store", ["a", "b"], facts());
        markCelebrated("store");
        expect(recallTrip("store", ["a", "b"], facts())).toBe(first);
        expect(recallTrip("store", ["a"], facts()).celebrated).toBe(true);
        expect(recallTrip("store", ["a", "b", "c"], facts()).celebrated).toBe(false);
    });
});

describe("confetti", () => {
    it("launches every piece from outside the viewport", () => {
        for (const width of [320, 390, 1024]) {
            for (let i = 0; i < Math.max(SETTLED_PIECES.length, FLYING_PIECES.length); i++) {
                const { x } = launchPoint(i, width, 150);
                expect(x < -12 || x > width).toBe(true);
            }
        }
    });

    it("lands a piece exactly where its own style puts it", () => {
        const frames = throwKeyframes({
            index: 3,
            start: { x: -200, y: 90 },
            peakY: -40,
            end: { x: 0, y: 0 },
            turn: 12,
            fades: false,
        });
        expect(frames[frames.length - 1].transform).toMatch(
            /^translate\(-?0px, 0px\) rotate\(12deg\) scaleY\(1\)$/
        );
    });
});
