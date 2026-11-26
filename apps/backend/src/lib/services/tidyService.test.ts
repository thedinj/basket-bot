import { AuthorizationError, tidyKeys } from "@basket-bot/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
    seedHousehold,
    seedHouseholdMember,
    seedIngredient,
    seedItem,
    seedListItem,
    seedRecipe,
    seedStore,
    seedUser,
} from "../../../test/support/fixtures";
import { recordStoreEvents } from "../../../test/support/recordStoreEvents";
import { resetDb } from "../../../test/support/resetDb";
import { db } from "../db/db";
import * as itemRepo from "../repos/itemRepo";
import * as recipeIngredientRepo from "../repos/recipeIngredientRepo";
import * as tidyService from "./tidyService";

let userId: string;
let storeId: string;
let householdId: string;

beforeEach(() => {
    resetDb();
    userId = seedUser();
    storeId = seedStore({ ownerId: userId });
    householdId = seedHousehold({ ownerId: userId });
    seedHouseholdMember({ householdId, userId });
});

const itemNames = () =>
    db
        .prepare(`SELECT name FROM StoreItem WHERE storeId = ? ORDER BY name`)
        .pluck()
        .all(storeId) as string[];

describe("getReport", () => {
    it("reports duplicates, style fixes and recipe shopping names", () => {
        seedItem({ storeId, name: "Lemon", usageCount: 26, ownerId: userId });
        seedItem({ storeId, name: "Lemons", usageCount: 1, ownerId: userId });
        seedItem({ storeId, name: "Buttermilk, whole", ownerId: userId });
        const recipeId = seedRecipe({ householdId, ownerId: userId, name: "Soup" });
        seedIngredient({ recipeId, name: "Finely chopped onion", ownerId: userId });

        const report = tidyService.getReport(userId);

        expect(report.suggestions.map((s) => s.type).sort()).toEqual([
            "merge",
            "rename",
            "shoppingName",
        ]);
        expect(report.stores).toHaveLength(1);
    });

    it("leaves out dismissed suggestions and hands back the keys", () => {
        const a = seedItem({ storeId, name: "Lemon", ownerId: userId });
        const b = seedItem({ storeId, name: "Lemons", ownerId: userId });
        const key = tidyKeys.merge(storeId, [a, b]);

        tidyService.dismiss(userId, key);
        const report = tidyService.getReport(userId);

        expect(report.suggestions).toEqual([]);
        expect(report.dismissedKeys).toEqual([key]);

        expect(tidyService.restoreDismissed(userId)).toBe(1);
        expect(tidyService.getReport(userId).suggestions).toHaveLength(1);
    });

    it("does not show another user's stores", () => {
        const stranger = seedUser();
        seedItem({ storeId, name: "Lemon", ownerId: userId });
        seedItem({ storeId, name: "Lemons", ownerId: userId });

        expect(tidyService.getReport(stranger).suggestions).toEqual([]);
    });
});

describe("applyFix", () => {
    it("merges a whole cluster under the chosen name and remembers every old name", () => {
        const lemon = seedItem({ storeId, name: "Lemon", usageCount: 5, ownerId: userId });
        const lemons = seedItem({ storeId, name: "Lemons", ownerId: userId });
        const yellow = seedItem({ storeId, name: "Lemons, yellow", ownerId: userId });
        seedListItem({ storeId, storeItemId: lemons, ownerId: userId });
        const events = recordStoreEvents(storeId);

        tidyService.applyFix(
            {
                kind: "mergeItems",
                storeId,
                itemIds: [lemon, lemons, yellow],
                intoItemId: lemon,
                canonicalName: "Lemons",
            },
            userId
        );

        expect(itemNames()).toEqual(["Lemons"]);
        const survivor = itemRepo.getItemById(lemon)!;
        expect(survivor.usageCount).toBe(5);
        for (const name of ["Lemon", "Lemons, yellow"]) {
            expect(itemRepo.resolveStoreItemByName(storeId, name)?.id).toBe(lemon);
        }
        expect(events.events.length).toBeGreaterThan(0);
        expect(events.events.every((event) => !event.inTransaction)).toBe(true);
    });

    it("renames, remembering the old name", () => {
        const item = seedItem({ storeId, name: "Thyme, fresh", ownerId: userId });

        tidyService.applyFix(
            { kind: "renameItem", storeId, itemId: item, name: "Fresh thyme" },
            userId
        );

        expect(itemNames()).toEqual(["Fresh thyme"]);
        expect(tidyService.getReport(userId).aliases).toEqual([
            expect.objectContaining({ alias: "thyme, fresh", itemId: item }),
        ]);
    });

    it("merges when the rename lands on an existing item", () => {
        const chopped = seedItem({ storeId, name: "Chopped green pepper", ownerId: userId });
        const green = seedItem({ storeId, name: "Green pepper", ownerId: userId });

        tidyService.applyFix(
            { kind: "renameItem", storeId, itemId: chopped, name: "Green pepper" },
            userId
        );

        expect(itemNames()).toEqual(["Green pepper"]);
        expect(itemRepo.resolveStoreItemByName(storeId, "Chopped green pepper")?.id).toBe(green);
    });

    it("refuses a store the user cannot see", () => {
        const stranger = seedUser();
        const item = seedItem({ storeId, name: "Thyme, fresh", ownerId: userId });

        expect(() =>
            tidyService.applyFix({ kind: "renameItem", storeId, itemId: item, name: "X" }, stranger)
        ).toThrow(AuthorizationError);
    });

    it("sets only the shopping name, never the cooking name", () => {
        const recipeId = seedRecipe({ householdId, ownerId: userId });
        const ingredientId = seedIngredient({
            recipeId,
            name: "Small onion, finely minced",
            ownerId: userId,
        });

        tidyService.applyFix(
            { kind: "setShoppingName", householdId, recipeId, ingredientId, shoppingName: "Onion" },
            userId
        );

        expect(recipeIngredientRepo.getIngredientById(ingredientId)).toMatchObject({
            name: "Small onion, finely minced",
            shoppingName: "Onion",
        });
    });

    it("clears the shopping name when it equals the cooking name", () => {
        const recipeId = seedRecipe({ householdId, ownerId: userId });
        const ingredientId = seedIngredient({
            recipeId,
            name: "Onion",
            shoppingName: "Yellow onion",
            ownerId: userId,
        });

        tidyService.applyFix(
            { kind: "setShoppingName", householdId, recipeId, ingredientId, shoppingName: "onion" },
            userId
        );

        expect(recipeIngredientRepo.getIngredientById(ingredientId)?.shoppingName).toBeNull();
    });
});

describe("deleteAlias", () => {
    it("forgets a remembered name so it can become its own item again", () => {
        const whipping = seedItem({ storeId, name: "Heavy whipping cream", ownerId: userId });
        const heavy = seedItem({ storeId, name: "Heavy cream", ownerId: userId });
        itemRepo.mergeItemInto(heavy, whipping);
        const [alias] = tidyService.getReport(userId).aliases;

        tidyService.deleteAlias(alias.id, userId);

        expect(itemRepo.resolveStoreItemByName(storeId, "Heavy cream")).toBeUndefined();
    });
});
