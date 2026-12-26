import { normalizeItemName } from "@basket-bot/core";
import type { ShoppingNameFix, ShoppingNameInput } from "../../llm/features/shoppingNames";

/** The parts of a recipe editor row that decide what it puts on the list. */
export interface ShoppingNameRow {
    rowKey: string;
    id?: string;
    name: string;
    shoppingName: string;
    excluded: boolean;
    shopExpanded: boolean;
}

/** How a row reads now, for remembering that it has been checked in this form. */
export const shoppingNameCheckKey = (row: ShoppingNameRow): string =>
    `${normalizeItemName(row.name)}|${normalizeItemName(row.shoppingName)}`;

/** Bought rows that are new, or whose wording changed since the recipe was loaded. */
export function rowsToCheck<T extends ShoppingNameRow>(
    rows: readonly T[],
    originals: readonly T[],
    checked: ReadonlySet<string>
): T[] {
    const originalById = new Map(originals.map((row) => [row.id, row]));
    return rows.filter((row) => {
        if (row.excluded || !row.name.trim() || checked.has(shoppingNameCheckKey(row))) {
            return false;
        }
        const original = row.id ? originalById.get(row.id) : undefined;
        return (
            !original ||
            // Switched from "skip" to "buy": its name was never going to the list before.
            original.excluded ||
            shoppingNameCheckKey(original) !== shoppingNameCheckKey(row)
        );
    });
}

export const toShoppingNameInput = (row: ShoppingNameRow): ShoppingNameInput => ({
    id: row.rowKey,
    name: row.name.trim(),
    shoppingName: row.shoppingName.trim() || null,
});

/** Fills in "Shop as" and opens it, so every change is visible before it is saved. */
export function applyRowShoppingNames<T extends ShoppingNameRow>(
    rows: readonly T[],
    fixes: readonly ShoppingNameFix[]
): T[] {
    const byId = new Map(fixes.map((fix) => [fix.ingredientId, fix.shoppingName]));
    return rows.map((row) => {
        const shoppingName = byId.get(row.rowKey);
        if (shoppingName === undefined) return row;
        const isSame = normalizeItemName(shoppingName) === normalizeItemName(row.name);
        return { ...row, shoppingName: isSame ? "" : shoppingName, shopExpanded: true };
    });
}
