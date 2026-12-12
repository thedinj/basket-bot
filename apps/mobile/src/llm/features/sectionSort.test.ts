import { describe, expect, it, vi } from "vitest";
import {
    SECTION_SORT_BATCH_SIZE,
    SECTION_SORT_EXAMPLES_PER_SECTION,
    matchSectionSort,
    sectionSortResultSchema,
    sortIntoSections,
    type SectionSortResult,
    type SortItem,
    type SortSection,
} from "./sectionSort";

const FRUITS: SortSection = { id: "s-fruits", name: "Fruits" };
const VEG: SortSection = { id: "s-veg", name: "Vegetables" };
const HERBS: SortSection = { id: "s-herbs", name: "Fresh herbs" };
const SECTIONS = [FRUITS, VEG, HERBS];

const item = (name: string, sectionId: string | null = null): SortItem => ({
    id: `i-${name}`,
    name,
    sectionId,
});

/** A model that answers from a name → section-name table, by index, like a real one. */
const modelFrom =
    (table: Record<string, string | null>) =>
    async (userText: string): Promise<SectionSortResult> => {
        const { items } = JSON.parse(userText) as { items: { i: number; name: string }[] };
        return { placements: items.map(({ i, name }) => ({ i, section: table[name] ?? null })) };
    };

describe("sortIntoSections short-circuits", () => {
    it("makes no call when the aisle has no sections", async () => {
        const runModel = vi.fn();
        const outcome = await sortIntoSections(
            {
                aisleName: "Produce",
                sections: [],
                items: [item("Apples")],
                includeSectioned: false,
            },
            runModel
        );
        expect(outcome).toEqual({ proposals: [], failedItemCount: 0 });
        expect(runModel).not.toHaveBeenCalled();
    });

    it("makes no call when every item already has a section", async () => {
        const runModel = vi.fn();
        const outcome = await sortIntoSections(
            {
                aisleName: "Produce",
                sections: SECTIONS,
                items: [item("Apples", FRUITS.id)],
                includeSectioned: false,
            },
            runModel
        );
        expect(outcome.proposals).toEqual([]);
        expect(runModel).not.toHaveBeenCalled();
    });

    it("makes no call for an empty aisle, even when including sectioned items", async () => {
        const runModel = vi.fn();
        await sortIntoSections(
            { aisleName: "Produce", sections: SECTIONS, items: [], includeSectioned: true },
            runModel
        );
        expect(runModel).not.toHaveBeenCalled();
    });
});

describe("sortIntoSections", () => {
    it("proposes a section for each sectionless item, Unsorted when nothing fits", async () => {
        const outcome = await sortIntoSections(
            {
                aisleName: "Produce",
                sections: SECTIONS,
                items: [item("Apples"), item("Basil"), item("Tofu")],
                includeSectioned: false,
            },
            modelFrom({ Apples: "Fruits", Basil: "fresh HERBS", Tofu: null })
        );
        expect(outcome.proposals).toEqual([
            { itemId: "i-Apples", name: "Apples", fromSectionId: null, toSectionId: FRUITS.id },
            { itemId: "i-Basil", name: "Basil", fromSectionId: null, toSectionId: HERBS.id },
            { itemId: "i-Tofu", name: "Tofu", fromSectionId: null, toSectionId: null },
        ]);
    });

    it("proposes only moves for sectioned items, and never strips a section", async () => {
        const outcome = await sortIntoSections(
            {
                aisleName: "Produce",
                sections: SECTIONS,
                items: [
                    item("Apples", FRUITS.id), // stays
                    item("Basil", FRUITS.id), // moves
                    item("Tofu", VEG.id), // model says no fit: kept
                ],
                includeSectioned: true,
            },
            modelFrom({ Apples: "Fruits", Basil: "Fresh herbs", Tofu: null })
        );
        expect(outcome.proposals).toEqual([
            { itemId: "i-Basil", name: "Basil", fromSectionId: FRUITS.id, toSectionId: HERBS.id },
        ]);
    });

    it("treats an item filed under another aisle's section as sectionless", async () => {
        const outcome = await sortIntoSections(
            {
                aisleName: "Produce",
                sections: SECTIONS,
                items: [item("Apples", "s-elsewhere")],
                includeSectioned: false,
            },
            modelFrom({ Apples: "Fruits" })
        );
        expect(outcome.proposals[0]).toMatchObject({ fromSectionId: null, toSectionId: FRUITS.id });
    });

    it("sends batches of the configured size with every section in each", async () => {
        const items = Array.from({ length: SECTION_SORT_BATCH_SIZE * 2 + 1 }, (_, n) =>
            item(`Item ${String(n).padStart(2, "0")}`)
        );
        const runModel = vi.fn(modelFrom({}));
        await sortIntoSections(
            { aisleName: "Produce", sections: SECTIONS, items, includeSectioned: false },
            runModel
        );

        expect(runModel).toHaveBeenCalledTimes(3);
        const sizes = runModel.mock.calls.map(
            ([text]) => (JSON.parse(text) as { items: unknown[] }).items.length
        );
        expect(sizes).toEqual([SECTION_SORT_BATCH_SIZE, SECTION_SORT_BATCH_SIZE, 1]);
        for (const [text] of runModel.mock.calls) {
            const { sections } = JSON.parse(text) as { sections: { name: string }[] };
            expect(sections.map((s) => s.name)).toEqual(["Fruits", "Vegetables", "Fresh herbs"]);
        }
    });

    it("shows a few filed items per section as examples, but not when re-evaluating them", async () => {
        const filed = ["Apples", "Bananas", "Cherries", "Dates"].map((n) => item(n, FRUITS.id));
        const runModel = vi.fn(modelFrom({}));
        const sectionsSent = async (includeSectioned: boolean) => {
            runModel.mockClear();
            await sortIntoSections(
                {
                    aisleName: "Produce",
                    sections: SECTIONS,
                    items: [...filed, item("Lemons")],
                    includeSectioned,
                },
                runModel
            );
            return (
                JSON.parse(runModel.mock.calls[0][0]) as {
                    sections: { name: string; examples?: string[] }[];
                }
            ).sections;
        };

        const withExamples = await sectionsSent(false);
        expect(withExamples[0].examples).toHaveLength(SECTION_SORT_EXAMPLES_PER_SECTION);
        expect(withExamples[1].examples).toBeUndefined();

        const reevaluating = await sectionsSent(true);
        expect(reevaluating.every((s) => s.examples === undefined)).toBe(true);
    });

    it("keeps the other batches when one fails, and counts the failed items", async () => {
        const items = Array.from({ length: SECTION_SORT_BATCH_SIZE + 2 }, (_, n) =>
            item(`Item ${String(n).padStart(2, "0")}`)
        );
        let call = 0;
        const outcome = await sortIntoSections(
            { aisleName: "Produce", sections: SECTIONS, items, includeSectioned: false },
            async (text) => {
                call++;
                if (call === 1) throw new Error("rate limited");
                return modelFrom({ "Item 20": "Fruits", "Item 21": "Fruits" })(text);
            }
        );
        expect(outcome.failedItemCount).toBe(SECTION_SORT_BATCH_SIZE);
        expect(outcome.proposals.filter((p) => p.toSectionId === FRUITS.id)).toHaveLength(2);
    });

    it("rethrows when every batch fails", async () => {
        await expect(
            sortIntoSections(
                {
                    aisleName: "Produce",
                    sections: SECTIONS,
                    items: [item("Apples")],
                    includeSectioned: false,
                },
                async () => {
                    throw new Error("no key");
                }
            )
        ).rejects.toThrow("no key");
    });
});

describe("matchSectionSort", () => {
    const batch = [item("Apples"), item("Basil")];

    it("ignores out-of-range and duplicated indexes, and invented sections", () => {
        const placed = matchSectionSort(
            {
                placements: [
                    { i: 0, section: "Fruits" },
                    { i: 0, section: "Vegetables" },
                    { i: 1, section: "Spices" },
                    { i: 7, section: "Fruits" },
                ],
            },
            batch,
            SECTIONS
        );
        expect(placed.has("i-Apples")).toBe(false);
        expect(placed.get("i-Basil")).toBeNull();
        expect(placed.size).toBe(1);
    });
});

describe("sectionSortResultSchema", () => {
    it("accepts null sections and rejects a string index", () => {
        expect(
            sectionSortResultSchema.safeParse({ placements: [{ i: 0, section: null }] }).success
        ).toBe(true);
        expect(
            sectionSortResultSchema.safeParse({ placements: [{ i: "0", section: "Fruits" }] })
                .success
        ).toBe(false);
    });
});
