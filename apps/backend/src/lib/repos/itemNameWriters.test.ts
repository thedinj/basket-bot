import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";

/**
 * Every path that turns free text into a store item must go through
 * `itemRepo.getOrCreateStoreItemByName`, which is where plural/word-order matching, remembered
 * (merged-away) names and house-style formatting live. A new writer that inserts directly
 * silently brings the duplicate problem back: "Lemons" next to "Lemon", "Heavy cream"
 * recreated right after it was merged away.
 *
 * This pins who may write store-item names:
 *  - `itemRepo.ts` — the front door itself (and `createItem`, which it calls).
 *  - `storeRepo.ts` — store templates and duplicating a store, which copy names that already
 *    exist rather than taking new text.
 *  - `storeEntityService.createItem` — the explicit "create exactly this" path from the
 *    store-items editor, which is deliberately exact.
 *
 * If you are adding a writer, route it through `getOrCreateStoreItemByName` instead. If it
 * genuinely must insert directly, add it here with the reason.
 */

const SRC = path.resolve(__dirname, "../..");

const sourceFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === "migrations" ? [] : sourceFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join("/");

const filesMatching = (pattern: RegExp): string[] =>
    sourceFiles(SRC)
        .filter((file) => pattern.test(fs.readFileSync(file, "latin1")))
        .map(relative)
        .sort();

describe("store item name writers", () => {
    it("only the known files insert or rename StoreItem rows directly", () => {
        expect(filesMatching(/INSERT INTO "?StoreItem"?\s*\(/)).toEqual([
            "lib/repos/itemRepo.ts",
            "lib/repos/storeRepo.ts",
        ]);
        expect(filesMatching(/UPDATE "?StoreItem"?\s+SET[^`]*\bname\s*=/)).toEqual([
            "lib/repos/itemRepo.ts",
        ]);
    });

    it("only the explicit-create service calls itemRepo.createItem", () => {
        expect(filesMatching(/itemRepo\.createItem\(/)).toEqual([
            "lib/services/storeEntityService.ts",
        ]);
    });
});
