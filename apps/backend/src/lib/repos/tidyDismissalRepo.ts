import { db } from "../db/db";

/** Diagnostics suggestions a user dismissed, by `tidyKeys` key. Per user. */

export function getDismissedKeys(userId: string): string[] {
    return db
        .prepare(`SELECT suggestionKey FROM TidyDismissal WHERE userId = ? ORDER BY createdAt`)
        .pluck()
        .all(userId) as string[];
}

export function dismiss(userId: string, suggestionKey: string): void {
    db.prepare(
        `INSERT INTO TidyDismissal (id, userId, suggestionKey, createdAt)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (userId, suggestionKey) DO NOTHING`
    ).run(crypto.randomUUID(), userId, suggestionKey, new Date().toISOString());
}

/** Bring every dismissed suggestion back. Returns how many were restored. */
export function clearDismissals(userId: string): number {
    return db.prepare(`DELETE FROM TidyDismissal WHERE userId = ?`).run(userId).changes;
}
