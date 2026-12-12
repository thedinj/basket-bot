import type {
    AppSetting,
    CheckConflictResult,
    DeleteOrphanStoreItemsResponse,
    ItemPlacement,
    QuantityUnit,
    ShoppingListItem,
    ShoppingListItemInput,
    ShoppingListItemWithDetails,
    Store,
    StoreAisle,
    StoreItem,
    StoreItemWithDetails,
    StoreSection,
    StoreTemplateSummary,
} from "@basket-bot/core";

// Re-export types for convenience
export type { ShoppingListItem, StoreAisle, StoreItem, StoreItemWithDetails, StoreSection };

/**
 * Core database operations for lifecycle management
 */
export interface CoreDatabase {
    /**
     * Initialize the database connection and schema
     */
    initialize(): Promise<void>;

    /**
     * Close the database connection
     */
    close(): Promise<void>;
}

/**
 * Picks specified keys from T and makes them all optional
 */
export type PartialPick<T, K extends keyof T> = Partial<Pick<T, K>>;

/**
 * Entity-specific database operations
 */
export interface EntityDatabase {
    // ========== Store Operations ==========
    /**
     * Insert a new store, optionally seeded from a server-defined starting layout.
     * Omitting `templateId` creates an empty store.
     */
    insertStore(name: string, templateId?: string): Promise<Store>;

    /**
     * The starting layouts offered when creating a store. Server-owned catalog — the client
     * never hardcodes template ids.
     */
    loadStoreTemplates(): Promise<StoreTemplateSummary[]>;

    /**
     * Load all non-deleted stores
     */
    loadAllStores(): Promise<Store[]>;

    /**
     * Get a single store by ID
     */
    getStoreById(id: string): Promise<Store | null>;

    /**
     * Update a store's name
     */
    updateStore(id: string, name: string): Promise<Store>;

    /**
     * Soft delete a store
     */
    deleteStore(id: string): Promise<void>;

    /**
     * Duplicate a store with its layout (aisles/sections) and optionally items
     */
    duplicateStore(params: {
        sourceStoreId: string;
        newStoreName: string;
        includeItems: boolean;
    }): Promise<Store>;

    /**
     * Set the requesting user's custom order for store tabs
     */
    reorderStores(updates: Array<{ storeId: string; sortOrder: number }>): Promise<void>;

    // ========== App Settings Operations ==========
    /**
     * Get an app setting by key
     */
    getAppSetting(key: string): Promise<AppSetting | null>;

    /**
     * Set an app setting
     */
    setAppSetting(key: string, value: string): Promise<void>;

    // ========== Quantity Unit Operations ==========
    /**
     * Load all quantity units for dropdown display
     */
    loadAllQuantityUnits(): Promise<QuantityUnit[]>;

    // ========== StoreAisle Operations ==========
    /**
     * Insert a new aisle
     */
    insertAisle(storeId: string, name: string, emoji?: string | null): Promise<StoreAisle>;

    /**
     * Get all non-deleted aisles for a store (ordered by sortOrder)
     */
    getAislesByStore(storeId: string): Promise<StoreAisle[]>;

    /**
     * Update an aisle's name, and its plate emoji when `emoji` is given (null clears it;
     * omitted leaves it unchanged)
     */
    updateAisle(
        storeId: string,
        id: string,
        name: string,
        emoji?: string | null
    ): Promise<StoreAisle>;

    /**
     * Update an aisle's sort order only
     */
    updateAisleSortOrder(storeId: string, id: string, sortOrder: number): Promise<StoreAisle>;

    /**
     * Soft delete an aisle
     */
    deleteAisle(storeId: string, id: string): Promise<void>;

    /**
     * Update sort order for multiple aisles
     */
    reorderAisles(
        storeId: string,
        updates: Array<{ id: string; sortOrder: number }>
    ): Promise<void>;

    // ========== StoreSection Operations ==========
    /**
     * Insert a new section
     */
    insertSection(storeId: string, name: string, aisleId: string): Promise<StoreSection>;

    /**
     * Get all non-deleted sections for a store (ordered by sortOrder)
     */
    getSectionsByStore(storeId: string): Promise<StoreSection[]>;

    /**
     * Get a single section by ID
     */
    getSectionById(id: string): Promise<StoreSection | null>;

    /**
     * Update a section's name and/or aisle assignment
     */
    updateSection(
        storeId: string,
        id: string,
        name: string,
        aisleId: string
    ): Promise<StoreSection>;

    /**
     * Update a section's aisle and sort order (for store scan preservation)
     */
    updateSectionLocation(
        storeId: string,
        id: string,
        aisleId: string,
        sortOrder: number
    ): Promise<StoreSection>;

    /**
     * Soft delete a section
     */
    deleteSection(storeId: string, id: string): Promise<void>;

    /**
     * Update sort order for multiple sections
     */
    reorderSections(
        storeId: string,
        updates: Array<{ id: string; sortOrder: number }>
    ): Promise<void>;

    // ========== StoreItem Operations ==========
    /**
     * Insert a new item
     */
    insertItem(
        storeId: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem>;

    /**
     * Get all non-deleted, non-hidden items for a store
     */
    getItemsByStore(storeId: string): Promise<StoreItem[]>;

    /**
     * Get all non-deleted, non-hidden items for a store with location details
     */
    getItemsByStoreWithDetails(storeId: string): Promise<StoreItemWithDetails[]>;

    /**
     * Get a single item by ID
     */
    getItemById(id: string): Promise<StoreItem | null>;

    /**
     * Update an item
     */
    updateItem(
        storeId: string,
        id: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem>;

    /**
     * Re-file many items within one aisle at once: each to one of the aisle's sections, or to
     * the aisle with no section (`sectionId: null`). Items that have left the aisle are skipped.
     */
    placeItemsInAisle(
        storeId: string,
        aisleId: string,
        placements: ItemPlacement[]
    ): Promise<{ updated: number }>;

    /**
     * Fold one store item into another. `id` is deleted and its shopping-list rows repoint
     * onto `intoItemId`; `canonicalName` optionally renames the survivor. Returns the survivor.
     */
    mergeItems(
        storeId: string,
        id: string,
        intoItemId: string,
        canonicalName?: string
    ): Promise<StoreItem>;

    /**
     * Toggle the favorite status of an item
     */
    toggleItemFavorite(storeId: string, id: string): Promise<StoreItem>;

    /**
     * Soft delete an item
     */
    deleteItem(storeId: string, id: string): Promise<void>;

    /**
     * List the store's orphaned items: uncategorized, unfavorited, and referenced by no
     * shopping-list row belonging to anyone. Server-computed — the client cannot see other
     * members' private list rows, so it cannot derive this set itself.
     */
    getOrphanItems(storeId: string): Promise<StoreItem[]>;

    /**
     * Hard-delete the given items, skipping any that no longer qualify as orphans.
     */
    deleteOrphanItems(storeId: string, itemIds: string[]): Promise<DeleteOrphanStoreItemsResponse>;

    /**
     * Search for items by name prefix (for autocomplete)
     */
    searchStoreItems(storeId: string, searchTerm: string, limit?: number): Promise<StoreItem[]>;

    /**
     * Get or create a store item by name
     * Updates usage count and location if item exists
     * Creates new item if it doesn't exist
     */
    getOrCreateStoreItemByName(
        storeId: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem>;

    // ========== ShoppingList Operations ==========
    /**
     * Get all shopping list items for a store, joined with aisle/section info
     * Ordered by: isChecked, aisle sortOrder, section sortOrder, item name
     */
    getShoppingListItems(storeId: string): Promise<Array<ShoppingListItemWithDetails>>;

    /**
     * Insert or update a shopping list item
     * Auto-creates StoreItem if it doesn't exist (by nameNorm)
     * Updates StoreItem usage tracking
     */
    upsertShoppingListItem(params: ShoppingListItemInput): Promise<ShoppingListItem>;

    /**
     * Toggle the checked status of a shopping list item
     * Returns conflict info if item was already checked by another user
     */
    toggleShoppingListItemChecked(
        storeId: string,
        id: string,
        isChecked: boolean
    ): Promise<CheckConflictResult>;

    /**
     * Delete a shopping list item
     */
    deleteShoppingListItem(storeId: string, id: string): Promise<void>;

    /**
     * Remove a shopping list item without deleting the associated store item
     * Used when moving items between stores
     */
    removeShoppingListItem(storeId: string, id: string): Promise<void>;

    /**
     * Clear all checked items from a shopping list for a store
     */
    clearCheckedShoppingListItems(storeId: string): Promise<number>;
}

/**
 * Combined database interface with both core and entity operations.
 *
 * `RemoteDatabase` is the sole implementation and implements this directly. There used to be an
 * abstract `BaseDatabase` in between, from when an on-device SQLite implementation was also
 * planned; it restated every signature here a second time as `abstract`, so each new method had
 * to be declared twice.
 */
export interface Database extends CoreDatabase, EntityDatabase {}
