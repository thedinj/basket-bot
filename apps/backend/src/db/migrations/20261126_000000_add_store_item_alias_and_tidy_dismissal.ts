import type { Database } from "better-sqlite3";

/**
 * Migration: StoreItemAlias + TidyDismissal
 *
 * StoreItemAlias remembers the names an item used to go by. Merging "Heavy cream" into "Heavy
 * whipping cream" records `heavy cream` → the survivor, so the next recipe or bulk import that
 * says "Heavy cream" lands on the existing item instead of recreating the one just merged away.
 * `getOrCreateStoreItemByName` consults it after the exact `nameNorm` and before the loose
 * match key. One alias per (store, name): a later merge re-points it.
 *
 * TidyDismissal records Diagnostics suggestions a user said no to, by suggestion key, so they
 * stay gone. Per user, because a dismissal is a judgement, not a data change.
 *
 * Guarded so it's safe to re-run against a database built from the current init.ts.
 */
const tableExists = (db: Database, name: string): boolean =>
    db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !==
    undefined;

export function up(db: Database): void {
    if (!tableExists(db, "StoreItemAlias")) {
        db.exec(`
            CREATE TABLE "StoreItemAlias" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "storeId" TEXT NOT NULL,
                "storeItemId" TEXT NOT NULL,
                "nameNorm" TEXT NOT NULL CHECK(length("nameNorm") >= 1 AND length("nameNorm") <= 100),
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY ("storeId") REFERENCES "Store" ("id") ON DELETE CASCADE,
                FOREIGN KEY ("storeItemId") REFERENCES "StoreItem" ("id") ON DELETE CASCADE,
                UNIQUE ("storeId", "nameNorm")
            );

            CREATE INDEX IF NOT EXISTS "StoreItemAlias_storeItemId_idx"
                ON "StoreItemAlias"("storeItemId");
        `);
    }

    if (!tableExists(db, "TidyDismissal")) {
        db.exec(`
            CREATE TABLE "TidyDismissal" (
                "id" TEXT NOT NULL PRIMARY KEY,
                "userId" TEXT NOT NULL,
                "suggestionKey" TEXT NOT NULL CHECK(length("suggestionKey") >= 1 AND length("suggestionKey") <= 300),
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE,
                UNIQUE ("userId", "suggestionKey")
            );
        `);
    }
}

export function down(db: Database): void {
    db.exec(`
        DROP TABLE IF EXISTS "TidyDismissal";
        DROP INDEX IF EXISTS "StoreItemAlias_storeItemId_idx";
        DROP TABLE IF EXISTS "StoreItemAlias";
    `);
}
