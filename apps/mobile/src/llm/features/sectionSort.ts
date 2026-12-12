/**
 * "Sort into sections": files the items of one aisle into that aisle's existing sections.
 *
 * The shopper owns the section list; the model only chooses among it. Items are sent in small
 * numbered batches and answered by number, never by echoed name, so a reworded name can't
 * misfile anything. Every unclear answer lands in Unsorted rather than in a guessed section.
 */

import { z } from "zod";

export const sectionSortResultSchema = z.object({
    placements: z.array(
        z.object({
            i: z.number().int(),
            section: z.string().nullable(),
        })
    ),
});

export type SectionSortResult = z.infer<typeof sectionSortResultSchema>;

/** Items per model call: small enough to stay accurate, large enough that Produce is ~5 calls. */
export const SECTION_SORT_BATCH_SIZE = 20;

/** Already-filed items shown per section, so the model follows the shopper's own pattern. */
export const SECTION_SORT_EXAMPLES_PER_SECTION = 3;

export type SortSection = { id: string; name: string };
export type SortItem = { id: string; name: string; sectionId: string | null };

export type SectionSortProposal = {
    itemId: string;
    name: string;
    /** Where the item is now (null = the aisle, no section). */
    fromSectionId: string | null;
    /** Where the model would put it (null = Unsorted). */
    toSectionId: string | null;
};

export type SectionSortOutcome = {
    proposals: SectionSortProposal[];
    /** Items whose batch failed; they are reported as Unsorted / unchanged. */
    failedItemCount: number;
};

export type SectionSortInput = {
    aisleName: string;
    sections: readonly SortSection[];
    /** Every item in the aisle, sectioned or not. */
    items: readonly SortItem[];
    /** Also re-evaluate items that already have a section (only moves are proposed for them). */
    includeSectioned: boolean;
};

export type SectionSortProgress = { done: number; total: number };

const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** The items the model is asked about: sectionless ones, plus sectioned ones when asked. */
export const itemsToSort = (
    items: readonly SortItem[],
    sections: readonly SortSection[],
    includeSectioned: boolean
): SortItem[] => {
    const sectionIds = new Set(sections.map((s) => s.id));
    return items
        .filter(
            (item) =>
                !item.sectionId ||
                // A section id that isn't one of this aisle's is treated as no section at all.
                !sectionIds.has(item.sectionId) ||
                includeSectioned
        )
        .sort(byName);
};

/**
 * Up to N already-filed names per section. Left out when re-evaluating sectioned items: those
 * are the very placements under review, so they would only teach the model to keep them.
 */
export const sectionExamples = (
    items: readonly SortItem[],
    sections: readonly SortSection[],
    includeSectioned: boolean
): Map<string, string[]> => {
    const examples = new Map<string, string[]>(sections.map((s) => [s.id, []]));
    if (includeSectioned) return examples;
    for (const item of [...items].sort(byName)) {
        const list = item.sectionId ? examples.get(item.sectionId) : undefined;
        if (list && list.length < SECTION_SORT_EXAMPLES_PER_SECTION) list.push(item.name);
    }
    return examples;
};

export const buildSectionSortUserText = (
    aisleName: string,
    sections: readonly SortSection[],
    examples: Map<string, string[]>,
    batch: readonly SortItem[]
): string =>
    JSON.stringify({
        aisle: aisleName,
        sections: sections.map((s) => {
            const names = examples.get(s.id) ?? [];
            return names.length > 0 ? { name: s.name, examples: names } : { name: s.name };
        }),
        items: batch.map((item, i) => ({ i, name: item.name })),
    });

const sectionKey = (name: string) => name.trim().toLowerCase();

/**
 * Maps one batch's answer back to section ids, by index. An index that is out of range or
 * answered twice is ignored (the item stays Unsorted); a section name that isn't one of the
 * aisle's — misspelled or invented — is Unsorted too.
 */
export const matchSectionSort = (
    result: SectionSortResult,
    batch: readonly SortItem[],
    sections: readonly SortSection[]
): Map<string, string | null> => {
    const sectionByName = new Map(sections.map((s) => [sectionKey(s.name), s.id]));
    const seen = new Set<number>();
    const duplicated = new Set<number>();
    for (const entry of result.placements) {
        if (seen.has(entry.i)) duplicated.add(entry.i);
        seen.add(entry.i);
    }

    const placed = new Map<string, string | null>();
    for (const entry of result.placements) {
        const item = batch[entry.i];
        if (!item || duplicated.has(entry.i)) continue;
        placed.set(
            item.id,
            entry.section ? (sectionByName.get(sectionKey(entry.section)) ?? null) : null
        );
    }
    return placed;
};

/**
 * Proposes a section for the aisle's items. `runModel` is the LLM call (injected, so this stays
 * testable); it is never called when the aisle has no sections or nothing to sort.
 *
 * A sectionless item is always proposed (to Unsorted if nothing fits, so the review can still
 * assign it by hand). A sectioned item is proposed only when the model would move it to a
 * *different* section: "no fit" never strips a section the shopper chose.
 *
 * A failed batch doesn't discard the others: its items are counted in `failedItemCount` and
 * treated as unanswered. Only when every batch fails is the first error rethrown.
 */
export const sortIntoSections = async (
    input: SectionSortInput,
    runModel: (userText: string, progress: SectionSortProgress) => Promise<SectionSortResult>
): Promise<SectionSortOutcome> => {
    const { aisleName, sections, items, includeSectioned } = input;
    if (sections.length === 0) return { proposals: [], failedItemCount: 0 };
    const candidates = itemsToSort(items, sections, includeSectioned);
    if (candidates.length === 0) return { proposals: [], failedItemCount: 0 };

    const examples = sectionExamples(items, sections, includeSectioned);
    const sectionIds = new Set(sections.map((s) => s.id));
    const answers = new Map<string, string | null>();
    let failedItemCount = 0;
    let firstError: unknown = null;

    for (let start = 0; start < candidates.length; start += SECTION_SORT_BATCH_SIZE) {
        const batch = candidates.slice(start, start + SECTION_SORT_BATCH_SIZE);
        try {
            const result = await runModel(
                buildSectionSortUserText(aisleName, sections, examples, batch),
                { done: start, total: candidates.length }
            );
            for (const [id, sectionId] of matchSectionSort(result, batch, sections)) {
                answers.set(id, sectionId);
            }
        } catch (error) {
            failedItemCount += batch.length;
            firstError ??= error;
        }
    }

    if (failedItemCount === candidates.length) throw firstError;

    const proposals = candidates.flatMap((item): SectionSortProposal[] => {
        const from = item.sectionId && sectionIds.has(item.sectionId) ? item.sectionId : null;
        const to = answers.get(item.id) ?? null;
        if (from && (to === null || to === from)) return [];
        return [{ itemId: item.id, name: item.name, fromSectionId: from, toSectionId: to }];
    });
    return { proposals, failedItemCount };
};
