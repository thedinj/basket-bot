import type { TidyAlias } from "@basket-bot/core";
import { db } from "../db/db";

/**
 * Remembered names: `nameNorm` in a store resolves to `storeItemId`. See the
 * `20261126_000000_add_store_item_alias_and_tidy_dismissal` migration for why these exist.
 *
 * An alias never shadows a real item: `getOrCreateStoreItemByName` tries the exact `nameNorm`
 * first, and any write that gives an item a name clears an alias of that name (`clearAlias`),
 * so an explicit "I want an item called Lemons" always wins over a remembered merge.
 */

export function findAliasedItemId(storeId: string, nameNorm: string): string | null {
    const row = db
        .prepare(
            `SELECT storeItemId AS itemId FROM StoreItemAlias WHERE storeId = ? AND nameNorm = ?`
        )
        .get(storeId, nameNorm) as Pick<TidyAlias, "itemId"> | undefined;
    return row?.itemId ?? null;
}

/** Point `nameNorm` at the item, replacing whatever it pointed at before. */
export function recordAlias(storeId: string, nameNorm: string, storeItemId: string): void {
    db.prepare(
        `INSERT INTO StoreItemAlias (id, storeId, storeItemId, nameNorm, createdAt)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (storeId, nameNorm) DO UPDATE SET storeItemId = excluded.storeItemId`
    ).run(crypto.randomUUID(), storeId, storeItemId, nameNorm, new Date().toISOString());
}

/** An item now carries this name itself, so the alias would only ever be shadowed. */
export function clearAlias(storeId: string, nameNorm: string): void {
    db.prepare(`DELETE FROM StoreItemAlias WHERE storeId = ? AND nameNorm = ?`).run(
        storeId,
        nameNorm
    );
}

/** Before an item is deleted by a merge: its remembered names follow it to the survivor. */
export function repointAliases(fromItemId: string, toItemId: string): void {
    db.prepare(`UPDATE StoreItemAlias SET storeItemId = ? WHERE storeItemId = ?`).run(
        toItemId,
        fromItemId
    );
}

export function getAliasesByStores(storeIds: readonly string[]): TidyAlias[] {
    if (storeIds.length === 0) return [];
    const placeholders = storeIds.map(() => "?").join(", ");
    return db
        .prepare(
            `SELECT a.id, a.storeId, a.nameNorm AS alias, a.storeItemId AS itemId, si.name AS itemName
             FROM StoreItemAlias a
             JOIN StoreItem si ON si.id = a.storeItemId
             WHERE a.storeId IN (${placeholders})
             ORDER BY si.nameNorm ASC, a.nameNorm ASC`
        )
        .all(...storeIds) as TidyAlias[];
}

export function getAliasById(id: string): Pick<TidyAlias, "id" | "storeId"> | null {
    const row = db.prepare(`SELECT id, storeId FROM StoreItemAlias WHERE id = ?`).get(id) as
        | Pick<TidyAlias, "id" | "storeId">
        | undefined;
    return row ?? null;
}

export function deleteAlias(id: string): boolean {
    return db.prepare(`DELETE FROM StoreItemAlias WHERE id = ?`).run(id).changes > 0;
}
