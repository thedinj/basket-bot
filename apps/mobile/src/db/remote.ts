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
import { apiClient, ApiError } from "../lib/api/client";
import { mutationQueue } from "../lib/mutationQueue";
import { Database } from "./types";

/**
 * Remote database implementation that connects to backend API.
 * Maps all Database interface methods to API calls.
 * Automatically queues failed mutations for retry on network errors.
 */
export class RemoteDatabase implements Database {
    /**
     * Helper to execute a mutation with automatic queueing on network failure
     */
    private async executeMutation<T>(
        operation: string,
        endpoint: string,
        method: string,
        apiCall: () => Promise<T>,
        data?: unknown
    ): Promise<T> {
        try {
            return await apiCall();
        } catch (error) {
            // Queue the mutation if it's a network error
            if (error instanceof ApiError && error.isNetworkError) {
                await mutationQueue.enqueue({
                    operation,
                    endpoint,
                    method,
                    data,
                });
                console.log(`[RemoteDatabase] Queued ${operation} for later retry`, {
                    endpoint,
                    method,
                    error: error.message,
                });
            } else {
                console.error(`[RemoteDatabase] ${operation} failed (not a network error):`, {
                    endpoint,
                    method,
                    error,
                });
            }
            // Re-throw the error so calling code can handle it
            throw error;
        }
    }
    async initialize(): Promise<void> {
        // Nothing to set up: the API is always ready, and there is no local store to open.
        // A brand-new user's starter store is seeded server-side during registration
        // (backend: lib/db/seedDefaults.ts), so the client never creates stores on launch —
        // deleting every store correctly leaves you with none.
    }

    async close(): Promise<void> {
        // Nothing to close for remote database
    }

    // ========== Store Operations ==========
    async insertStore(name: string, templateId?: string): Promise<Store> {
        return this.executeMutation(
            "insertStore",
            "/api/stores",
            "POST",
            async () => {
                const response = await apiClient.post<{ store: Store }>("/api/stores", {
                    name,
                    templateId,
                });
                return response.store;
            },
            { name, templateId }
        );
    }

    async loadStoreTemplates(): Promise<StoreTemplateSummary[]> {
        const response = await apiClient.get<{ templates: StoreTemplateSummary[] }>(
            "/api/stores/templates"
        );
        return response.templates;
    }

    async loadAllStores(): Promise<Store[]> {
        const response = await apiClient.get<{ stores: Store[] }>("/api/stores");
        return response.stores;
    }

    async getStoreById(id: string): Promise<Store | null> {
        try {
            const response = await apiClient.get<{ store: Store }>(`/api/stores/${id}`);
            return response.store;
        } catch (error: unknown) {
            // Only return null for 404 (resource doesn't exist)
            // Re-throw other errors (403, 500, network) so error boundaries can handle them
            if (error instanceof ApiError && error.status === 404) {
                return null;
            }
            throw error;
        }
    }

    async updateStore(id: string, name: string): Promise<Store> {
        return this.executeMutation(
            "updateStore",
            `/api/stores/${id}`,
            "PUT",
            async () => {
                const response = await apiClient.put<{ store: Store }>(`/api/stores/${id}`, {
                    name,
                });
                return response.store;
            },
            { name }
        );
    }

    async deleteStore(id: string): Promise<void> {
        return this.executeMutation("deleteStore", `/api/stores/${id}`, "DELETE", async () => {
            await apiClient.delete(`/api/stores/${id}`);
        });
    }

    async duplicateStore(params: {
        sourceStoreId: string;
        newStoreName: string;
        includeItems: boolean;
    }): Promise<Store> {
        return this.executeMutation(
            "duplicateStore",
            `/api/stores/${params.sourceStoreId}/duplicate`,
            "POST",
            async () => {
                const response = await apiClient.post<{ store: Store }>(
                    `/api/stores/${params.sourceStoreId}/duplicate`,
                    {
                        newStoreName: params.newStoreName,
                        includeItems: params.includeItems,
                    }
                );
                return response.store;
            },
            { newStoreName: params.newStoreName, includeItems: params.includeItems }
        );
    }

    async reorderStores(updates: Array<{ storeId: string; sortOrder: number }>): Promise<void> {
        return this.executeMutation(
            "reorderStores",
            "/api/stores/reorder",
            "POST",
            async () => {
                await apiClient.post("/api/stores/reorder", { updates });
            },
            { updates }
        );
    }

    // ========== App Settings Operations ==========
    async getAppSetting(_key: string): Promise<AppSetting | null> {
        // App settings are not yet implemented in backend API
        // Return null for now or implement if needed
        return null;
    }

    async setAppSetting(_key: string, _value: string): Promise<void> {
        // App settings are not yet implemented in backend API
        // No-op for now or implement if needed
    }

    // ========== Quantity Unit Operations ==========
    async loadAllQuantityUnits(): Promise<QuantityUnit[]> {
        const response = await apiClient.get<{ units: QuantityUnit[] }>("/api/quantity-units");
        return response.units;
    }

    // ========== StoreAisle Operations ==========
    async insertAisle(storeId: string, name: string, emoji?: string | null): Promise<StoreAisle> {
        return this.executeMutation(
            "insertAisle",
            `/api/stores/${storeId}/aisles`,
            "POST",
            async () => {
                const response = await apiClient.post<{ aisle: StoreAisle }>(
                    `/api/stores/${storeId}/aisles`,
                    { name, emoji }
                );
                return response.aisle;
            },
            { name, emoji }
        );
    }

    async getAislesByStore(storeId: string): Promise<StoreAisle[]> {
        const response = await apiClient.get<{ aisles: StoreAisle[] }>(
            `/api/stores/${storeId}/aisles`
        );
        return response.aisles;
    }

    async updateAisle(
        storeId: string,
        id: string,
        name: string,
        emoji?: string | null
    ): Promise<StoreAisle> {
        return this.executeMutation(
            "updateAisle",
            `/api/stores/${storeId}/aisles/${id}`,
            "PUT",
            async () => {
                const response = await apiClient.put<{ aisle: StoreAisle }>(
                    `/api/stores/${storeId}/aisles/${id}`,
                    { name, emoji }
                );
                return response.aisle;
            },
            { name, emoji }
        );
    }

    async updateAisleSortOrder(
        storeId: string,
        id: string,
        sortOrder: number
    ): Promise<StoreAisle> {
        return this.executeMutation(
            "updateAisleSortOrder",
            `/api/stores/${storeId}/aisles/${id}`,
            "PATCH",
            async () => {
                const response = await apiClient.patch<{ aisle: StoreAisle }>(
                    `/api/stores/${storeId}/aisles/${id}`,
                    { sortOrder }
                );
                return response.aisle;
            },
            { sortOrder }
        );
    }

    async deleteAisle(storeId: string, id: string): Promise<void> {
        return this.executeMutation(
            "deleteAisle",
            `/api/stores/${storeId}/aisles/${id}`,
            "DELETE",
            async () => {
                await apiClient.delete(`/api/stores/${storeId}/aisles/${id}`);
            }
        );
    }

    async reorderAisles(
        storeId: string,
        updates: Array<{ id: string; sortOrder: number }>
    ): Promise<void> {
        return this.executeMutation(
            "reorderAisles",
            `/api/stores/${storeId}/aisles/reorder`,
            "POST",
            async () => {
                await apiClient.post(`/api/stores/${storeId}/aisles/reorder`, { updates });
            },
            { updates }
        );
    }

    // ========== StoreSection Operations ==========
    async insertSection(storeId: string, name: string, aisleId: string): Promise<StoreSection> {
        return this.executeMutation(
            "insertSection",
            `/api/stores/${storeId}/sections`,
            "POST",
            async () => {
                const response = await apiClient.post<{ section: StoreSection }>(
                    `/api/stores/${storeId}/sections`,
                    { name, aisleId }
                );
                return response.section;
            },
            { name, aisleId }
        );
    }

    async getSectionsByStore(storeId: string): Promise<StoreSection[]> {
        const response = await apiClient.get<{ sections: StoreSection[] }>(
            `/api/stores/${storeId}/sections`
        );
        return response.sections;
    }

    async getSectionById(_id: string): Promise<StoreSection | null> {
        // Same issue as aisles - need storeId
        return null;
    }

    async updateSection(
        storeId: string,
        id: string,
        name: string,
        aisleId: string
    ): Promise<StoreSection> {
        return this.executeMutation(
            "updateSection",
            `/api/stores/${storeId}/sections/${id}`,
            "PUT",
            async () => {
                const response = await apiClient.put<{ section: StoreSection }>(
                    `/api/stores/${storeId}/sections/${id}`,
                    { name, aisleId }
                );
                return response.section;
            },
            { name, aisleId }
        );
    }

    async updateSectionLocation(
        storeId: string,
        id: string,
        aisleId: string,
        sortOrder: number
    ): Promise<StoreSection> {
        return this.executeMutation(
            "updateSectionLocation",
            `/api/stores/${storeId}/sections/${id}`,
            "PATCH",
            async () => {
                const response = await apiClient.patch<{ section: StoreSection }>(
                    `/api/stores/${storeId}/sections/${id}`,
                    { aisleId, sortOrder }
                );
                return response.section;
            },
            { aisleId, sortOrder }
        );
    }

    async deleteSection(storeId: string, id: string): Promise<void> {
        return this.executeMutation(
            "deleteSection",
            `/api/stores/${storeId}/sections/${id}`,
            "DELETE",
            async () => {
                await apiClient.delete(`/api/stores/${storeId}/sections/${id}`);
            }
        );
    }

    async reorderSections(
        storeId: string,
        updates: Array<{ id: string; sortOrder: number }>
    ): Promise<void> {
        return this.executeMutation(
            "reorderSections",
            `/api/stores/${storeId}/sections/reorder`,
            "POST",
            async () => {
                await apiClient.post(`/api/stores/${storeId}/sections/reorder`, { updates });
            },
            { updates }
        );
    }

    // ========== StoreItem Operations ==========
    async insertItem(
        storeId: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem> {
        return this.executeMutation(
            "insertItem",
            `/api/stores/${storeId}/items`,
            "POST",
            async () => {
                const response = await apiClient.post<{ item: StoreItem }>(
                    `/api/stores/${storeId}/items`,
                    { name, aisleId, sectionId }
                );
                return response.item;
            },
            { name, aisleId, sectionId }
        );
    }

    async getItemsByStore(storeId: string): Promise<StoreItem[]> {
        const response = await apiClient.get<{ items: StoreItem[] }>(
            `/api/stores/${storeId}/items`
        );
        return response.items;
    }

    async getItemsByStoreWithDetails(storeId: string): Promise<StoreItemWithDetails[]> {
        const response = await apiClient.get<{ items: StoreItemWithDetails[] }>(
            `/api/stores/${storeId}/items`
        );
        return response.items;
    }

    async getItemById(_id: string): Promise<StoreItem | null> {
        // Same storeId issue
        return null;
    }

    async updateItem(
        storeId: string,
        id: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem> {
        return this.executeMutation(
            "updateItem",
            `/api/stores/${storeId}/items/${id}`,
            "PUT",
            async () => {
                const response = await apiClient.put<{ item: StoreItem }>(
                    `/api/stores/${storeId}/items/${id}`,
                    { name, aisleId, sectionId }
                );
                return response.item;
            },
            { name, aisleId, sectionId }
        );
    }

    async placeItemsInAisle(
        storeId: string,
        aisleId: string,
        placements: ItemPlacement[]
    ): Promise<{ updated: number }> {
        const url = `/api/stores/${storeId}/aisles/${aisleId}/placements`;
        return this.executeMutation(
            "placeItemsInAisle",
            url,
            "PUT",
            () => apiClient.put<{ updated: number }>(url, { placements }),
            { placements }
        );
    }

    async mergeItems(
        storeId: string,
        id: string,
        intoItemId: string,
        canonicalName?: string
    ): Promise<StoreItem> {
        return this.executeMutation(
            "mergeItems",
            `/api/stores/${storeId}/items/${id}/merge`,
            "POST",
            async () => {
                const response = await apiClient.post<{ item: StoreItem }>(
                    `/api/stores/${storeId}/items/${id}/merge`,
                    { intoItemId, canonicalName }
                );
                return response.item;
            },
            { intoItemId, canonicalName }
        );
    }

    async toggleItemFavorite(storeId: string, id: string): Promise<StoreItem> {
        return this.executeMutation(
            "toggleItemFavoriteForStore",
            `/api/stores/${storeId}/items/${id}/favorite`,
            "POST",
            async () => {
                const response = await apiClient.post<{ item: StoreItem }>(
                    `/api/stores/${storeId}/items/${id}/favorite`,
                    {}
                );
                return response.item;
            },
            {}
        );
    }

    async deleteItem(storeId: string, id: string): Promise<void> {
        return this.executeMutation(
            "deleteItemForStore",
            `/api/stores/${storeId}/items/${id}`,
            "DELETE",
            async () => {
                await apiClient.delete(`/api/stores/${storeId}/items/${id}`);
            }
        );
    }

    async getOrphanItems(storeId: string): Promise<StoreItem[]> {
        const response = await apiClient.get<{ items: StoreItem[] }>(
            `/api/stores/${storeId}/items/orphans`
        );
        return response.items;
    }

    async deleteOrphanItems(
        storeId: string,
        itemIds: string[]
    ): Promise<DeleteOrphanStoreItemsResponse> {
        return this.executeMutation(
            "deleteOrphanItems",
            `/api/stores/${storeId}/items/orphans`,
            "POST",
            async () => {
                return apiClient.post<DeleteOrphanStoreItemsResponse>(
                    `/api/stores/${storeId}/items/orphans`,
                    { itemIds }
                );
            },
            { itemIds }
        );
    }

    async searchStoreItems(
        storeId: string,
        searchTerm: string,
        limit: number = 20
    ): Promise<StoreItem[]> {
        const response = await apiClient.get<{ items: StoreItem[] }>(
            `/api/stores/${storeId}/items/search?q=${encodeURIComponent(searchTerm)}&limit=${limit}`
        );
        return response.items;
    }

    /**
     * Resolve a store item by name, creating it only if the store hasn't got one.
     *
     * One server call on purpose. This used to search and then create when the search came back
     * without an exact match, which failed on items the user had just picked from their own
     * autocomplete: the search returns a ranked, truncated list (it asked for one row), skips
     * hidden items, and was compared by lowercased display name — while uniqueness is on
     * `nameNorm`. Every one of those misses ended in a create for a name that exists and an
     * `ITEM_NAME_CONFLICT` the user could do nothing about. The server does the lookup on the
     * column the constraint uses, in the same step as the insert.
     */
    async getOrCreateStoreItemByName(
        storeId: string,
        name: string,
        aisleId?: string | null,
        sectionId?: string | null
    ): Promise<StoreItem> {
        const response = await apiClient.post<{ item: StoreItem }>(
            `/api/stores/${storeId}/items/get-or-create`,
            {
                name,
                aisleId: aisleId ?? null,
                sectionId: sectionId ?? null,
            }
        );
        return response.item;
    }

    // ========== ShoppingList Operations ==========
    async getShoppingListItems(storeId: string): Promise<ShoppingListItemWithDetails[]> {
        try {
            const response = await apiClient.get<{ items: ShoppingListItemWithDetails[] }>(
                `/api/stores/${storeId}/shopping-list`
            );
            return response.items;
        } catch (error) {
            console.error("[RemoteDatabase] getShoppingListItems error:", error);
            throw error;
        }
    }

    async upsertShoppingListItem(params: ShoppingListItemInput): Promise<ShoppingListItem> {
        return this.executeMutation(
            "upsertShoppingListItem",
            `/api/stores/${params.storeId}/shopping-list`,
            "POST",
            async () => {
                const response = await apiClient.post<{ item: ShoppingListItem }>(
                    `/api/stores/${params.storeId}/shopping-list`,
                    params
                );
                return response.item;
            },
            params
        );
    }

    async toggleShoppingListItemChecked(
        storeId: string,
        id: string,
        isChecked: boolean
    ): Promise<CheckConflictResult> {
        return this.executeMutation(
            "toggleShoppingListItemChecked",
            `/api/stores/${storeId}/shopping-list/${id}/toggle`,
            "POST",
            async () => {
                const response = await apiClient.post<CheckConflictResult>(
                    `/api/stores/${storeId}/shopping-list/${id}/toggle`,
                    {
                        isChecked,
                    }
                );
                return {
                    conflict: response.conflict,
                    conflictUser: response.conflictUser,
                    itemId: response.itemId,
                    itemName: response.itemName,
                };
            },
            { isChecked }
        );
    }

    /**
     * Delete shopping list item AND the associated store item
     */
    async deleteShoppingListItem(storeId: string, id: string): Promise<void> {
        return this.executeMutation(
            "deleteShoppingListItem",
            `/api/stores/${storeId}/shopping-list/${id}/delete-with-item`,
            "DELETE",
            async () => {
                await apiClient.delete(
                    `/api/stores/${storeId}/shopping-list/${id}/delete-with-item`
                );
            }
        );
    }

    /**
     * Remove shopping list item only (keeps the store item)
     */
    async removeShoppingListItem(storeId: string, id: string): Promise<void> {
        return this.executeMutation(
            "removeShoppingListItem",
            `/api/stores/${storeId}/shopping-list/${id}`,
            "DELETE",
            async () => {
                await apiClient.delete(`/api/stores/${storeId}/shopping-list/${id}`);
            }
        );
    }

    async clearCheckedShoppingListItems(storeId: string): Promise<number> {
        return this.executeMutation(
            "clearCheckedShoppingListItems",
            `/api/stores/${storeId}/shopping-list/clear-checked`,
            "POST",
            async () => {
                const response = await apiClient.post<{ success: boolean; count: number }>(
                    `/api/stores/${storeId}/shopping-list/clear-checked`,
                    {}
                );
                return response.count;
            },
            {}
        );
    }
}
