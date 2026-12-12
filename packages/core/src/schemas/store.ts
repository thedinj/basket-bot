import { z } from "zod";
import {
    MAX_NAME_LENGTH,
    MAX_NOTES_LENGTH,
    MAX_SETTING_KEY_LENGTH,
    MAX_SETTING_VALUE_LENGTH,
    MAX_UNIT_ABBREVIATION_LENGTH,
    MAX_UNIT_CATEGORY_LENGTH,
    MAX_UNIT_NAME_LENGTH,
} from "../constants/index.js";
import { isSingleEmoji, MAX_EMOJI_LENGTH } from "../utils/emoji.js";
import { auditFields, maxLengthString, minMaxLengthString } from "./zodHelpers.js";

// ========== Shared Fields ==========
// Audit fields used across multiple schemas
// ========== AppSetting ==========
export const appSettingSchema = z.object({
    key: maxLengthString(MAX_SETTING_KEY_LENGTH, "Setting key"),
    value: maxLengthString(MAX_SETTING_VALUE_LENGTH, "Setting value"),
    updatedAt: z.string().datetime(),
});

export type AppSetting = z.infer<typeof appSettingSchema>;

// ========== QuantityUnit ==========
export const quantityUnitSchema = z.object({
    id: z.string(),
    name: maxLengthString(MAX_UNIT_NAME_LENGTH, "Unit name"),
    abbreviation: maxLengthString(MAX_UNIT_ABBREVIATION_LENGTH, "Unit abbreviation"),
    sortOrder: z.number().int(),
    category: maxLengthString(MAX_UNIT_CATEGORY_LENGTH, "Unit category"),
});

export type QuantityUnit = z.infer<typeof quantityUnitSchema>;

// ========== Store ==========
export const storeSchema = z.object({
    id: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    householdId: z.string().uuid().nullable(),
    isHidden: z.boolean(),
    // Per-user tab order; null/undefined = unordered. Only populated on the store list
    // (GET /api/stores), which joins the requesting user's UserStoreOrder rows.
    sortOrder: z.number().int().nullable().optional(),
    ...auditFields,
});

export type Store = z.infer<typeof storeSchema>;

export const reorderStoresRequestSchema = z.object({
    updates: z.array(
        z.object({
            storeId: z.string().uuid(),
            sortOrder: z.number().int().min(0),
        })
    ),
});

export type ReorderStoresRequest = z.infer<typeof reorderStoresRequestSchema>;

/**
 * One selectable starting layout, as advertised by `GET /api/stores/templates`.
 *
 * The catalog itself lives server-side (`apps/backend/src/lib/data/storeTemplates.ts`) so a
 * new template ships without a client release — only this response shape is shared, and
 * `templateId` below is deliberately a plain string rather than an enum of known ids.
 */
export const storeTemplateSummarySchema = z.object({
    id: z.string(),
    label: z.string(),
    description: z.string(),
    aisleCount: z.number().int(),
    sectionCount: z.number().int(),
});

export type StoreTemplateSummary = z.infer<typeof storeTemplateSummarySchema>;

export const storeTemplatesResponseSchema = z.object({
    templates: z.array(storeTemplateSummarySchema),
});

export type StoreTemplatesResponse = z.infer<typeof storeTemplatesResponseSchema>;

export const createStoreRequestSchema = z.object({
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    // Optional starting layout. Omitted (older clients, replayed offline mutations) means an
    // empty store — the behavior before templates existed. Validated against the server
    // registry, not here.
    templateId: z.string().optional(),
});

export type CreateStoreRequest = z.infer<typeof createStoreRequestSchema>;

export const updateStoreRequestSchema = z.object({
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
});

export type UpdateStoreRequest = z.infer<typeof updateStoreRequestSchema>;

export const duplicateStoreRequestSchema = z.object({
    newStoreName: minMaxLengthString(1, MAX_NAME_LENGTH, "Store name"),
    includeItems: z.boolean().optional().default(false),
});

export type DuplicateStoreRequest = z.infer<typeof duplicateStoreRequestSchema>;

export const duplicateStoreResponseSchema = z.object({
    store: storeSchema,
});

export type DuplicateStoreResponse = z.infer<typeof duplicateStoreResponseSchema>;

export const updateStoreHouseholdRequestSchema = z.object({
    householdId: z.string().uuid().nullable(),
});

export type UpdateStoreHouseholdRequest = z.infer<typeof updateStoreHouseholdRequestSchema>;

export const updateStoreVisibilityRequestSchema = z.object({
    isHidden: z.boolean(),
});

export type UpdateStoreVisibilityRequest = z.infer<typeof updateStoreVisibilityRequestSchema>;

// ========== StoreAisle / StoreSection reordering ==========
const reorderItemsSchema = z.object({
    updates: z.array(
        z.object({
            id: z.string().uuid(),
            sortOrder: z.number().int().min(0),
        })
    ),
});

// ========== StoreAisle ==========

/**
 * An aisle's plate emoji (🥬 for Produce): exactly one emoji. Null means none, in which case the
 * plate shows the aisle number (or nothing).
 */
export const aisleEmojiSchema = z
    .string()
    .trim()
    .max(MAX_EMOJI_LENGTH)
    .refine(isSingleEmoji, { message: "Must be a single emoji" });

export const storeAisleSchema = z.object({
    id: z.string().uuid(),
    storeId: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    nameNorm: z.string().min(1).max(MAX_NAME_LENGTH),
    emoji: z.string().max(MAX_EMOJI_LENGTH).nullable(),
    sortOrder: z.number().int().min(0),
    ...auditFields,
});

export type StoreAisle = z.infer<typeof storeAisleSchema>;

export const createStoreAisleRequestSchema = z.object({
    storeId: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    emoji: aisleEmojiSchema.nullable().optional(),
});

export type CreateStoreAisleRequest = z.infer<typeof createStoreAisleRequestSchema>;

/** `emoji` omitted leaves it unchanged; null clears it. */
export const updateStoreAisleRequestSchema = z.object({
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    emoji: aisleEmojiSchema.nullable().optional(),
});

export type UpdateStoreAisleRequest = z.infer<typeof updateStoreAisleRequestSchema>;

export const updateStoreAisleSortOrderRequestSchema = z.object({
    sortOrder: z.number().int().min(0),
});

export type UpdateStoreAisleSortOrderRequest = z.infer<
    typeof updateStoreAisleSortOrderRequestSchema
>;

export const reorderStoreAislesRequestSchema = reorderItemsSchema;
export type ReorderStoreAislesRequest = z.infer<typeof reorderStoreAislesRequestSchema>;

// ========== StoreSection ==========
export const storeSectionSchema = z.object({
    id: z.string().uuid(),
    storeId: z.string().uuid(),
    aisleId: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    nameNorm: z.string().min(1).max(MAX_NAME_LENGTH),
    sortOrder: z.number().int().min(0),
    ...auditFields,
});

export type StoreSection = z.infer<typeof storeSectionSchema>;

export const createStoreSectionRequestSchema = z.object({
    storeId: z.string().uuid(),
    aisleId: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
});

export type CreateStoreSectionRequest = z.infer<typeof createStoreSectionRequestSchema>;

export const updateStoreSectionRequestSchema = z.object({
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name").optional(),
    aisleId: z.string().uuid().optional(),
});

export type UpdateStoreSectionRequest = z.infer<typeof updateStoreSectionRequestSchema>;

export const updateStoreSectionLocationRequestSchema = z.object({
    aisleId: z.string().uuid(),
    sortOrder: z.number().int().min(0),
});

export type UpdateStoreSectionLocationRequest = z.infer<
    typeof updateStoreSectionLocationRequestSchema
>;

export const reorderStoreSectionsRequestSchema = reorderItemsSchema;
export type ReorderStoreSectionsRequest = z.infer<typeof reorderStoreSectionsRequestSchema>;

// ========== StoreItem ==========
export const storeItemSchema = z.object({
    id: z.string().uuid(),
    storeId: z.string().uuid(),
    name: minMaxLengthString(1, MAX_NAME_LENGTH, "Name"),
    nameNorm: z.string().min(1).max(MAX_NAME_LENGTH),
    aisleId: z.string().uuid().nullable(),
    sectionId: z.string().uuid().nullable(),
    usageCount: z.number().int().min(0),
    lastUsedAt: z.string().datetime().nullable(),
    isHidden: z.boolean(),
    isFavorite: z.boolean(),
    ...auditFields,
});

export type StoreItem = z.infer<typeof storeItemSchema>;
export const storeItemWithDetailsSchema = storeItemSchema.extend({
    sectionName: z.string().max(MAX_NAME_LENGTH).nullable(),
    sectionSortOrder: z.number().int().nullable(),
    aisleName: z.string().max(MAX_NAME_LENGTH).nullable(),
    aisleEmoji: z.string().max(MAX_EMOJI_LENGTH).nullable(),
    aisleSortOrder: z.number().int().nullable(),
    createdByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    updatedByName: z.string().max(MAX_NAME_LENGTH).nullable(),
});

export type StoreItemWithDetails = z.infer<typeof storeItemWithDetailsSchema>;

/**
 * One item's new place within an aisle: a section of that aisle, or `null` for the aisle itself
 * with no section. Used by "Sort into sections", which only ever re-files items inside one aisle.
 */
export const itemPlacementSchema = z.object({
    itemId: z.string().uuid(),
    sectionId: z.string().uuid().nullable(),
});

export type ItemPlacement = z.infer<typeof itemPlacementSchema>;

export const placeItemsInAisleRequestSchema = z.object({
    placements: z.array(itemPlacementSchema).min(1, "Nothing to place").max(2000),
});

export type PlaceItemsInAisleRequest = z.infer<typeof placeItemsInAisleRequestSchema>;

export const searchStoreItemsRequestSchema = z.object({
    storeId: z.string().uuid(),
    searchTerm: minMaxLengthString(1, MAX_NAME_LENGTH, "Search term"),
    limit: z.number().int().min(1).max(100).optional().default(10),
});

export type SearchStoreItemsRequest = z.infer<typeof searchStoreItemsRequestSchema>;

// ========== ShoppingListItem ==========
// Shopping list item is a superset of store item with additional shopping-specific fields

// Shopping context fields that extend the base catalog item
const shoppingContextFields = {
    storeItemId: z.string().uuid().nullable(),
    qty: z.number().nullable(),
    unitId: z.string().nullable(),
    notes: z
        .string()
        .max(MAX_NOTES_LENGTH, { message: `Notes must be ${MAX_NOTES_LENGTH} characters or less` })
        .nullable(),
    isChecked: z.boolean(),
    checkedAt: z.string().datetime().nullable(),
    checkedBy: z.string().uuid().nullable(),
    checkedUpdatedAt: z.string().datetime().nullable(),
    isSample: z.boolean().nullable(),
    isUnsure: z.boolean().nullable(),
    isIdea: z.boolean(),
    isPrivate: z.boolean().nullable(),
    snoozedUntil: z.string().datetime().nullable(),
};

export const shoppingListItemSchema = z.object({
    id: z.string().uuid(),
    storeId: z.string().uuid(),
    ...shoppingContextFields,
    ...auditFields,
});

export type ShoppingListItem = z.infer<typeof shoppingListItemSchema>;

// Shopping list item with details (includes store item and location details)
export const shoppingListItemWithDetailsSchema = shoppingListItemSchema.extend({
    itemName: z.string().max(MAX_NAME_LENGTH).nullable(),
    unitAbbreviation: z.string().max(MAX_UNIT_ABBREVIATION_LENGTH).nullable(),
    sectionId: z.string().uuid().nullable(),
    aisleId: z.string().uuid().nullable(),
    sectionName: z.string().max(MAX_NAME_LENGTH).nullable(),
    sectionSortOrder: z.number().int().nullable(),
    aisleName: z.string().max(MAX_NAME_LENGTH).nullable(),
    aisleEmoji: z.string().max(MAX_EMOJI_LENGTH).nullable(),
    aisleSortOrder: z.number().int().nullable(),
    checkedByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    isFavorite: z.boolean().nullable(),
    createdByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    updatedByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    storeItemCreatedByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    storeItemUpdatedByName: z.string().max(MAX_NAME_LENGTH).nullable(),
    storeItemCreatedAt: z.string().datetime().nullable(),
    storeItemUpdatedAt: z.string().datetime().nullable(),
});

export type ShoppingListItemWithDetails = z.infer<typeof shoppingListItemWithDetailsSchema>;

// ========== Client-Side Input Schemas ==========
// These schemas are used by the mobile app for local database operations
// Server-controlled fields (createdById, updatedById, createdAt, updatedAt) are excluded

type ServerControlledField = "createdById" | "updatedById" | "createdAt" | "updatedAt";

// ========== Store Item Input Schemas ==========

// Base schema (no transforms/refines) - used for API request schemas
const storeItemInputBaseSchema = z.object({
    id: z.string().uuid().optional(),
    storeId: z.string().uuid(),
    name: z
        .string()
        .max(MAX_NAME_LENGTH, { message: `Name must be ${MAX_NAME_LENGTH} characters or less` })
        .optional(),
    aisleId: z.string().uuid().nullable().optional(),
    sectionId: z.string().uuid().nullable().optional(),
});

// Form schema with validation and transforms
export const storeItemInputSchema = z
    .object({
        id: z.string().uuid().optional(),
        storeId: z.string().uuid(),
        name: z
            .string()
            .max(MAX_NAME_LENGTH, { message: `Name must be ${MAX_NAME_LENGTH} characters or less` })
            .transform((val) => val.trim())
            .optional(),
        aisleId: z.string().uuid().nullable().optional(),
        sectionId: z.string().uuid().nullable().optional(),
    })
    .refine((data) => !data.name || data.name.trim().length > 0, {
        message: "Name cannot be empty.",
        path: ["name"],
    });

export type StoreItemInput = z.infer<typeof storeItemInputSchema>;

// ========== Shopping List Item Input Schemas ==========

// Base schema (no transforms/refines) - used for API request schemas
const shoppingListItemInputBaseSchema = z.object({
    id: z.string().uuid().optional(),
    storeId: z.string().uuid(),
    name: z
        .string()
        .max(MAX_NAME_LENGTH, { message: `Name must be ${MAX_NAME_LENGTH} characters or less` })
        .optional(),
    aisleId: z.string().uuid().nullable().optional(),
    sectionId: z.string().uuid().nullable().optional(),
    storeItemId: z.string().uuid().nullable().optional(),
    qty: z.number().min(0.01).nullable().optional(),
    unitId: z.string().nullable().optional(),
    isChecked: z.boolean().optional(),
    isIdea: z.boolean().nullable().optional(),
    isSample: z.boolean().nullable().optional(),
    isUnsure: z.boolean().nullable().optional(),
    snoozedUntil: z.string().datetime().nullable().optional(),
});

// Form schema with validation and transforms
export const shoppingListItemInputSchema = z
    .object({
        id: z.string().uuid().optional(),
        storeId: z.string().uuid(),
        name: z
            .string()
            .max(MAX_NAME_LENGTH, { message: `Name must be ${MAX_NAME_LENGTH} characters or less` })
            .transform((val) => val.trim())
            .optional(),
        aisleId: z.string().uuid().nullable().optional(),
        sectionId: z.string().uuid().nullable().optional(),
        storeItemId: z.string().uuid().nullable().optional(),
        qty: z.number().min(0.01).nullable().optional(),
        unitId: z.string().nullable().optional(),
        notes: z
            .string()
            .max(MAX_NOTES_LENGTH, {
                message: `Notes must be ${MAX_NOTES_LENGTH} characters or less`,
            })
            .nullable()
            .optional(),
        isChecked: z.boolean().optional(),
        isIdea: z.boolean().nullable().optional(),
        isSample: z.boolean().nullable().optional(),
        isUnsure: z.boolean().nullable().optional(),
        isPrivate: z.boolean().nullable().optional(),
        snoozedUntil: z.string().datetime().nullable().optional(),
    })
    .superRefine((data, ctx) => {
        if (data.isIdea) {
            // Ideas require notes
            if (!data.notes || data.notes.trim().length === 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Note is required for an Idea.",
                    path: ["notes"],
                });
            }
        } else {
            // Regular items require either name OR storeItemId
            const hasName = data.name && data.name.trim().length > 0;
            const hasStoreItemId = data.storeItemId;

            if (!hasName && !hasStoreItemId) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Name is required.",
                    path: ["name"],
                });
            }
        }

        // Quantity validation
        if (data.qty !== null && data.qty !== undefined) {
            if (data.qty <= 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Quantity must be greater than 0.",
                    path: ["qty"],
                });
            }
        }
    });

export type ShoppingListItemInput = z.infer<typeof shoppingListItemInputSchema>;

// Form data type aliases (for UI components)
export type ItemFormData = ShoppingListItemInput;
export type StoreItemFormData = StoreItemInput;

// Legacy type exports (for backward compatibility)
export type StoreInput = Omit<Store, "id" | ServerControlledField> & {
    id?: string;
};

export type StoreAisleInput = Omit<StoreAisle, "id" | "nameNorm" | ServerControlledField> & {
    id?: string;
};

export type StoreSectionInput = Omit<StoreSection, "id" | "nameNorm" | ServerControlledField> & {
    id?: string;
};

// ========== Request Schemas (for API endpoints) ==========
// Request schemas use base schemas without refinements to allow omit/partial operations

// Store Item requests
export const createStoreItemRequestSchema = storeItemInputBaseSchema.omit({ id: true });

export type CreateStoreItemRequest = z.infer<typeof createStoreItemRequestSchema>;

export const updateStoreItemRequestSchema = storeItemInputBaseSchema
    .partial()
    .omit({ id: true, storeId: true });

export type UpdateStoreItemRequest = z.infer<typeof updateStoreItemRequestSchema>;

/**
 * Folds one store item into another: the item named in the URL is the loser and is deleted,
 * its shopping-list rows repointing onto `intoItemId`. `canonicalName` optionally renames the
 * survivor, so the better of the two names can win rather than whichever row happened to exist
 * first.
 */
export const mergeStoreItemsRequestSchema = z.object({
    intoItemId: z.string().uuid(),
    canonicalName: minMaxLengthString(1, MAX_NAME_LENGTH, "Name").optional(),
});

export type MergeStoreItemsRequest = z.infer<typeof mergeStoreItemsRequestSchema>;

/**
 * Ids the user confirmed for obliteration. The server re-checks every id against the orphan
 * predicate (uncategorized, unfavorited, unhidden, referenced by no shopping-list row) and
 * silently skips any that stopped qualifying between the preview and the confirmation, so a
 * stale list can never destroy an item somebody just added to their cart.
 */
export const deleteOrphanStoreItemsRequestSchema = z.object({
    itemIds: z.array(z.string().uuid()).min(1).max(5000),
});

export type DeleteOrphanStoreItemsRequest = z.infer<typeof deleteOrphanStoreItemsRequestSchema>;

export const deleteOrphanStoreItemsResponseSchema = z.object({
    success: z.boolean(),
    deletedCount: z.number().int().min(0),
    skippedCount: z.number().int().min(0),
});

export type DeleteOrphanStoreItemsResponse = z.infer<typeof deleteOrphanStoreItemsResponseSchema>;

// Shopping List Item requests
export const createShoppingListItemRequestSchema = shoppingListItemInputBaseSchema.omit({
    id: true,
});

export type CreateShoppingListItemRequest = z.infer<typeof createShoppingListItemRequestSchema>;

export const updateShoppingListItemRequestSchema = shoppingListItemInputBaseSchema
    .partial()
    .omit({ id: true, storeId: true });

export type UpdateShoppingListItemRequest = z.infer<typeof updateShoppingListItemRequestSchema>;

export const toggleShoppingListItemCheckedRequestSchema = z.object({
    isChecked: z.boolean(),
});

export type ToggleShoppingListItemCheckedRequest = z.infer<
    typeof toggleShoppingListItemCheckedRequestSchema
>;

export const checkConflictResultSchema = z.object({
    conflict: z.boolean(),
    itemId: z.string().optional(),
    itemName: z.string().optional(),
    conflictUser: z
        .object({
            id: z.string(),
            name: z.string(),
        })
        .optional(),
});

export type CheckConflictResult = z.infer<typeof checkConflictResultSchema>;

export const toggleShoppingListItemCheckedResponseSchema = checkConflictResultSchema.extend({
    success: z.boolean(),
});

export type ToggleShoppingListItemCheckedResponse = z.infer<
    typeof toggleShoppingListItemCheckedResponseSchema
>;
