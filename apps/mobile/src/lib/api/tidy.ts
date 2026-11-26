import type {
    ApplyTidyFixRequest,
    ItemVocabulary,
    TidyReport,
    TidyScanInput,
} from "@basket-bot/core";
import { apiClient } from "./client";

/** Diagnostics ("Tidy Up" in code). See `apps/backend/src/lib/services/tidyService.ts`. */
export const tidyApi = {
    async getReport(): Promise<TidyReport> {
        const response = await apiClient.get<{ report: TidyReport }>("/api/tidy");
        return response.report;
    },

    async getScanInput(): Promise<TidyScanInput> {
        const response = await apiClient.get<{ input: TidyScanInput }>("/api/tidy/scan-input");
        return response.input;
    },

    async getVocabulary(): Promise<ItemVocabulary> {
        const response = await apiClient.get<{ vocabulary: ItemVocabulary }>(
            "/api/tidy/vocabulary"
        );
        return response.vocabulary;
    },

    async applyFix(fix: ApplyTidyFixRequest): Promise<void> {
        await apiClient.post("/api/tidy/apply", fix);
    },

    async dismiss(key: string): Promise<void> {
        await apiClient.post("/api/tidy/dismissals", { key });
    },

    async restoreDismissed(): Promise<number> {
        const response = await apiClient.delete<{ restored: number }>("/api/tidy/dismissals");
        return response.restored;
    },

    async deleteAlias(aliasId: string): Promise<void> {
        await apiClient.delete(`/api/tidy/aliases/${aliasId}`);
    },
};
