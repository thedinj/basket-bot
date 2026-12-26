import type {
    ApplyTidyFixRequest,
    ItemVocabulary,
    Store,
    TidyInput,
    TidyReport,
    TidyScanInput,
} from "@basket-bot/core";
import {
    AuthorizationError,
    buildItemVocabulary,
    buildTidySuggestions,
    NotFoundError,
    ValidationError,
} from "@basket-bot/core";
import * as householdRepo from "../repos/householdRepo";
import * as itemRepo from "../repos/itemRepo";
import * as recipeIngredientRepo from "../repos/recipeIngredientRepo";
import * as recipeRepo from "../repos/recipeRepo";
import * as storeItemAliasRepo from "../repos/storeItemAliasRepo";
import * as storeRepo from "../repos/storeRepo";
import * as tidyDismissalRepo from "../repos/tidyDismissalRepo";
import { normalizeItemName } from "../utils/stringUtils";
import * as recipeService from "./recipeService";
import * as storeEntityService from "./storeEntityService";

/**
 * Diagnostics ("Tidy Up" in code): name review across everything the user can see.
 *
 * The rule engine itself lives in `@basket-bot/core` (`buildTidySuggestions`) so it is pure and
 * testable; this service only gathers rows, applies dismissals, and executes accepted fixes
 * through the ordinary services, so access checks and live-sync events are the same as any
 * other edit.
 */

/**
 * A runaway guard, not a page size: a name past it is invisible to every client-side match, so
 * its product gets a near-duplicate. Production had 631 names in Dec 2026, when this was 400.
 */
const VOCABULARY_LIMIT = 5000;

function gatherStores(userId: string): { stores: Store[]; input: TidyInput["stores"] } {
    const stores = storeRepo.getStoresByUser(userId);
    return {
        stores,
        input: stores.map((store) => ({
            id: store.id,
            items: itemRepo.getItemsByStore(store.id).map((item) => ({
                id: item.id,
                name: item.name,
                usageCount: item.usageCount,
                createdAt: item.createdAt,
            })),
        })),
    };
}

function gatherRecipes(userId: string): TidyInput["recipes"] {
    return householdRepo.getUserHouseholds(userId).flatMap((household) =>
        recipeRepo
            .getRecipesWithDetailsByHousehold(household.id)
            .filter((recipe) => !recipe.isHidden)
            .map((recipe) => ({
                householdId: household.id,
                recipeId: recipe.id,
                recipeName: recipe.name,
                ingredients: recipe.ingredients.map((ingredient) => ({
                    id: ingredient.id,
                    name: ingredient.name,
                    shoppingName: ingredient.shoppingName,
                    excluded: ingredient.excluded,
                })),
            }))
    );
}

export function getReport(userId: string): TidyReport {
    const { stores, input } = gatherStores(userId);
    const dismissedKeys = tidyDismissalRepo.getDismissedKeys(userId);

    return {
        stores: stores.map(({ id, name }) => ({ id, name })),
        suggestions: buildTidySuggestions({
            stores: input,
            recipes: gatherRecipes(userId),
            dismissedKeys: new Set(dismissedKeys),
        }),
        aliases: storeItemAliasRepo.getAliasesByStores(stores.map((store) => store.id)),
        dismissedKeys,
    };
}

export function getScanInput(userId: string): TidyScanInput {
    const stores = storeRepo.getStoresByUser(userId);
    return {
        stores: stores.map((store) => ({
            id: store.id,
            name: store.name,
            items: itemRepo.getItemsByStore(store.id).map((item) => ({
                id: item.id,
                name: item.name,
                usageCount: item.usageCount,
                locationId: item.sectionId ?? item.aisleId,
            })),
        })),
        recipes: gatherRecipes(userId).map((recipe) => ({
            ...recipe,
            ingredients: recipe.ingredients
                .filter((ingredient) => !ingredient.excluded)
                .map(({ id, name, shoppingName }) => ({ id, name, shoppingName })),
        })),
    };
}

/** The names a recipe's shopping form should land on: what the user's stores already call things. */
export function getVocabulary(userId: string): ItemVocabulary {
    return {
        names: buildItemVocabulary(gatherStores(userId).input).slice(0, VOCABULARY_LIMIT),
    };
}

/**
 * Renames through `updateItem` (which merges on collision), then remembers the old name so the
 * next recipe or import that says it resolves to the renamed item. Ordinary editor renames do
 * not record aliases — someone repurposing an item ("Apples" → "Pears") should not have "Apples"
 * quietly resolve to pears; a Diagnostics rename is by definition a correction of the same thing.
 */
function renameAndRemember(storeId: string, itemId: string, name: string, userId: string): void {
    const item = itemRepo.getItemById(itemId);
    if (!item || item.storeId !== storeId) {
        throw new NotFoundError("Item not found");
    }
    if (item.name === name) return;

    const survivor = storeEntityService.updateItem({
        id: item.id,
        storeId,
        name,
        aisleId: item.aisleId,
        sectionId: item.sectionId,
        userId,
    });
    if (survivor && survivor.nameNorm !== item.nameNorm) {
        storeItemAliasRepo.recordAlias(storeId, item.nameNorm, survivor.id);
    }
}

export function applyFix(request: ApplyTidyFixRequest, userId: string): void {
    switch (request.kind) {
        case "mergeItems": {
            if (!request.itemIds.includes(request.intoItemId)) {
                throw new ValidationError("The surviving item must be one of the merged items");
            }
            if (!storeRepo.userHasAccessToStore(userId, request.storeId)) {
                throw new AuthorizationError("Access denied");
            }
            // Not one transaction: each merge is atomic on its own (`mergeItemInto`), and the
            // services publish live-sync events, which must fire after a commit, not inside an
            // open transaction. A failure part-way leaves fewer duplicates, never a broken row.
            for (const loserId of new Set(request.itemIds)) {
                if (loserId === request.intoItemId) continue;
                storeEntityService.mergeItems({
                    loserId,
                    intoItemId: request.intoItemId,
                    storeId: request.storeId,
                    userId,
                });
            }
            renameAndRemember(request.storeId, request.intoItemId, request.canonicalName, userId);
            return;
        }

        case "renameItem": {
            if (!storeRepo.userHasAccessToStore(userId, request.storeId)) {
                throw new AuthorizationError("Access denied");
            }
            renameAndRemember(request.storeId, request.itemId, request.name, userId);
            return;
        }

        case "setShoppingName": {
            const ingredient = recipeIngredientRepo.getIngredientById(request.ingredientId);
            if (!ingredient || ingredient.recipeId !== request.recipeId) {
                throw new NotFoundError("Ingredient not found");
            }
            const shoppingName = request.shoppingName?.trim() || null;
            // Equal to the cooking name means "no override"; the repo clears it the same way.
            const cleared =
                shoppingName !== null &&
                normalizeItemName(shoppingName) === normalizeItemName(ingredient.name);
            recipeService.updateIngredient(
                request.householdId,
                request.recipeId,
                request.ingredientId,
                { shoppingName: cleared ? null : shoppingName },
                userId
            );
            return;
        }
    }
}

export function dismiss(userId: string, key: string): void {
    tidyDismissalRepo.dismiss(userId, key);
}

export function restoreDismissed(userId: string): number {
    return tidyDismissalRepo.clearDismissals(userId);
}

/** Forget a remembered name, so typing it again creates (or finds) an item of its own. */
export function deleteAlias(aliasId: string, userId: string): void {
    const alias = storeItemAliasRepo.getAliasById(aliasId);
    if (!alias) {
        throw new NotFoundError("Remembered name not found");
    }
    if (!storeRepo.userHasAccessToStore(userId, alias.storeId)) {
        throw new AuthorizationError("Access denied");
    }
    storeItemAliasRepo.deleteAlias(aliasId);
}
