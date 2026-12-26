import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { itemVocabularyQueryOptions } from "../../db/tidyHooks";
import { useLLMConfig } from "../config/useLLMConfig";
import { runLLM } from "../shared/runLLM";
import {
    checkShoppingNames,
    shoppingNameResultSchema,
    type ShoppingNameFix,
    type ShoppingNameInput,
} from "./shoppingNames";

/** A recipe must never wait longer than this on a nicety. */
const CHECK_TIMEOUT_MS = 20_000;

/**
 * Checks the shopping names of recipe lines about to be saved. Best effort by design: with no
 * API key, no network or a slow model it finds nothing, and the recipe saves as it is.
 */
export function useShoppingNameCheck() {
    const queryClient = useQueryClient();
    // `effectiveConfig`, not `config`: the stored one omits defaults the user never overrode.
    const { effectiveConfig, apiKey, isReady } = useLLMConfig();

    return useCallback(
        async (
            recipeName: string,
            ingredients: readonly ShoppingNameInput[]
        ): Promise<ShoppingNameFix[]> => {
            if (!isReady || ingredients.length === 0) return [];
            let timer: number | undefined;
            const timeout = new Promise<never>((_, reject) => {
                timer = window.setTimeout(
                    () => reject(new Error("Shopping name check timed out")),
                    CHECK_TIMEOUT_MS
                );
            });
            const check = async () =>
                checkShoppingNames({
                    recipeName,
                    ingredients,
                    vocabulary: await queryClient.fetchQuery(itemVocabularyQueryOptions()),
                    ask: async (prompt, payload) =>
                        (
                            await runLLM({
                                tier: "smart",
                                schema: shoppingNameResultSchema,
                                prompt,
                                userText: JSON.stringify(payload),
                                config: effectiveConfig,
                                apiKey,
                            })
                        ).data,
                });
            try {
                return await Promise.race([check(), timeout]);
            } catch (error) {
                console.warn("[shoppingNames] check skipped", error);
                return [];
            } finally {
                window.clearTimeout(timer);
            }
        },
        [queryClient, effectiveConfig, apiKey, isReady]
    );
}
