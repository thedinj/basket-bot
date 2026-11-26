import { beforeEach, describe, expect, it } from "vitest";
import { seedItem, seedStore, seedUser } from "../../../test/support/fixtures";
import { resetDb } from "../../../test/support/resetDb";
import { db } from "../db/db";
import * as itemRepo from "./itemRepo";
import * as storeItemAliasRepo from "./storeItemAliasRepo";

/**
 * `getOrCreateStoreItemByName` is the front door every free-text entry path goes through, so
 * its resolution order is the contract that stops duplicates: exact name, then a remembered
 * (merged-away) name, then the loose match key, and only then a new, house-styled row.
 */

let userId: string;
let storeId: string;

beforeEach(() => {
    resetDb();
    userId = seedUser();
    storeId = seedStore({ ownerId: userId });
});

const getOrCreate = (name: string, store = storeId) =>
    itemRepo.getOrCreateStoreItemByName({ storeId: store, name, createdById: userId });

const itemCount = () =>
    (
        db.prepare(`SELECT COUNT(*) AS n FROM StoreItem WHERE storeId = ?`).get(storeId) as {
            n: number;
        }
    ).n;

describe("getOrCreateStoreItemByName resolution", () => {
    it("finds an existing item across plural and word-order differences", () => {
        const lemon = seedItem({ storeId, name: "Lemon", ownerId: userId });
        const thyme = seedItem({ storeId, name: "Fresh thyme", ownerId: userId });

        expect(getOrCreate("Lemons").id).toBe(lemon);
        expect(getOrCreate("Thyme, fresh").id).toBe(thyme);
        expect(itemCount()).toBe(2);
    });

    it("prefers the exact name when a store deliberately keeps both forms", () => {
        seedItem({ storeId, name: "Apple", usageCount: 50, ownerId: userId });
        const apples = seedItem({ storeId, name: "Apples", usageCount: 1, ownerId: userId });

        expect(getOrCreate("apples").id).toBe(apples);
    });

    it("picks the most-used item when an unreviewed duplicate shares the key", () => {
        seedItem({ storeId, name: "Onions", usageCount: 4, ownerId: userId });
        const onion = seedItem({ storeId, name: "Onion", usageCount: 9, ownerId: userId });

        expect(getOrCreate("ONIONS ").id).not.toBe(onion); // exact match on "onions" wins
        expect(getOrCreate("onion").id).toBe(onion);
    });

    it("follows a remembered name to the item it was merged into", () => {
        const whipping = seedItem({ storeId, name: "Heavy whipping cream", ownerId: userId });
        const heavy = seedItem({ storeId, name: "Heavy cream", ownerId: userId });

        itemRepo.mergeItemInto(heavy, whipping);

        expect(getOrCreate("Heavy cream").id).toBe(whipping);
        expect(itemCount()).toBe(1);
    });

    it("bumps usage on the item it resolves to", () => {
        const lemon = seedItem({ storeId, name: "Lemon", usageCount: 3, ownerId: userId });
        expect(getOrCreate("Lemons")).toMatchObject({ id: lemon, usageCount: 4 });
    });

    it("saves a genuinely new name in house style", () => {
        expect(getOrCreate("paper towels").name).toBe("Paper towels");
        expect(getOrCreate("MAPLE SYRUP").name).toBe("Maple syrup");
        expect(getOrCreate("Better Than Bouillon").name).toBe("Better Than Bouillon");
    });

    it("never resolves across stores", () => {
        const other = seedStore({ ownerId: userId });
        seedItem({ storeId: other, name: "Lemon", ownerId: userId });

        expect(getOrCreate("Lemons").storeId).toBe(storeId);
    });
});

describe("aliases", () => {
    it("carries a loser's remembered names over to the survivor on a second merge", () => {
        const a = seedItem({ storeId, name: "Heavy cream", ownerId: userId });
        const b = seedItem({ storeId, name: "Whipping cream", ownerId: userId });
        const c = seedItem({ storeId, name: "Heavy whipping cream", ownerId: userId });

        itemRepo.mergeItemInto(a, b);
        itemRepo.mergeItemInto(b, c);

        expect(getOrCreate("Heavy cream").id).toBe(c);
        expect(getOrCreate("Whipping cream").id).toBe(c);
    });

    it("gives way to an item created under that name explicitly", () => {
        const whipping = seedItem({ storeId, name: "Heavy whipping cream", ownerId: userId });
        const heavy = seedItem({ storeId, name: "Heavy cream", ownerId: userId });
        itemRepo.mergeItemInto(heavy, whipping);

        const created = itemRepo.createItem({
            storeId,
            name: "Heavy cream",
            aisleId: null,
            sectionId: null,
            createdById: userId,
        });

        expect(getOrCreate("Heavy cream").id).toBe(created.id);
        expect(storeItemAliasRepo.findAliasedItemId(storeId, "heavy cream")).toBeNull();
    });

    it("are removed with their item", () => {
        const whipping = seedItem({ storeId, name: "Heavy whipping cream", ownerId: userId });
        const heavy = seedItem({ storeId, name: "Heavy cream", ownerId: userId });
        itemRepo.mergeItemInto(heavy, whipping);

        itemRepo.deleteItem(whipping);

        expect(storeItemAliasRepo.getAliasesByStores([storeId])).toEqual([]);
    });
});
