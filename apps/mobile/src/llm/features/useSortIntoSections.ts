/**
 * Hook for "Sort into sections": runs the batched section-sort over one aisle's items.
 */

import { useCallback } from "react";
import { useShield } from "../../components/shield/useShield";
import { useLLMConfig } from "../config/useLLMConfig";
import { runLLM } from "../shared/runLLM";
import {
    sectionSortResultSchema,
    sortIntoSections,
    type SectionSortInput,
    type SectionSortOutcome,
    type SectionSortProgress,
    type SectionSortResult,
} from "./sectionSort";
import { SECTION_SORT_PROMPT } from "./sectionSortPrompt";

const SHIELD_ID = "sort-into-sections";

export function useSortIntoSections() {
    // `effectiveConfig`, not `config`: the stored one omits defaults the user never overrode.
    const { effectiveConfig, provider, apiKey, isReady } = useLLMConfig();
    const { raiseShield, lowerShield } = useShield();

    const runModel = useCallback(
        async (userText: string, progress: SectionSortProgress): Promise<SectionSortResult> => {
            if (!isReady) {
                throw new Error(`No ${provider.label} API key configured`);
            }
            raiseShield(SHIELD_ID, `Sorting items: ${progress.done}/${progress.total} done...`);
            const response = await runLLM({
                tier: "smart",
                schema: sectionSortResultSchema,
                prompt: SECTION_SORT_PROMPT,
                userText,
                config: effectiveConfig,
                apiKey,
            });
            return response.data;
        },
        [effectiveConfig, provider, apiKey, isReady, raiseShield]
    );

    /** Resolves to no proposals, without a model call, when there is nothing to sort. */
    return useCallback(
        async (input: SectionSortInput): Promise<SectionSortOutcome> => {
            try {
                return await sortIntoSections(input, runModel);
            } finally {
                lowerShield(SHIELD_ID);
            }
        },
        [runModel, lowerShield]
    );
}
