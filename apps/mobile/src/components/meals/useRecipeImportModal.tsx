import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useQuantityUnits } from "../../db/hooks";
import { itemVocabularyQueryOptions } from "../../db/tidyHooks";
import { useLLMConfig } from "../../llm/config/useLLMConfig";
import {
    applyShoppingMap,
    applyShoppingNameFixes,
    importedShoppingInputs,
    recipeImportResponseSchema,
    shoppingMapResponseSchema,
    type RecipeImportResponse,
} from "../../llm/features/recipeImport";
import { RECIPE_IMPORT_PROMPT } from "../../llm/features/recipeImportPrompt";
import { RECIPE_SHOPPING_MAP_PROMPT } from "../../llm/features/recipeShoppingMapPrompt";
import { useShoppingNameCheck } from "../../llm/features/useShoppingNameCheck";
import { runLLM } from "../../llm/shared/runLLM";
import { useLLMModal } from "../../llm/shared/useLLMModal";
import { matchUnitId } from "../../utils/stringUtils";
import type { RecipeInitialData } from "./RecipeEditorModal";
import RecipeImportPreview from "./RecipeImportPreview";

/** Names offered to the conversion prompt; the check after it searches the whole vocabulary. */
const MAP_KNOWN_ITEMS_LIMIT = 400;

interface ImportInteractionState {
    excludedIds: Set<number>;
    unsureIds: Set<number>;
}

/**
 * Hook to open the LLM recipe import modal.
 * On accept, calls onAccepted with pre-populated form data for the Recipe Editor.
 */
export function useRecipeImportModal(onAccepted: (data: RecipeInitialData) => void) {
    const { openModal } = useLLMModal();
    const { data: units } = useQuantityUnits();
    // `effectiveConfig`, not `config`: the stored one omits every default the user never
    // overrode, so its model fields can be blank.
    const { effectiveConfig: llmConfig, apiKey } = useLLMConfig();
    const queryClient = useQueryClient();
    const checkShoppingNames = useShoppingNameCheck();

    const openRecipeImport = useCallback(() => {
        openModal<RecipeImportResponse, ImportInteractionState>({
            title: "Import Recipe",
            prompt: RECIPE_IMPORT_PROMPT,
            tier: "smart",
            schema: recipeImportResponseSchema,
            userInstructions:
                "Paste recipe text or upload a photo of a recipe card or cookbook page.",
            buttonText: "Extract Recipe",
            shieldMessage: "Extracting recipe with AI...",
            postProcess: async (response) => {
                const ingredients = response.data.recipe.ingredients.map((ing, index) => ({
                    index,
                    name: ing.name,
                    qty: ing.qty,
                    unit: ing.unit,
                }));
                // What the household's stores already call things, so "Lemons" shops as the
                // existing "Lemon". Best effort: an import must not fail for want of it.
                const knownItems = await queryClient
                    .fetchQuery(itemVocabularyQueryOptions())
                    .catch(() => [] as string[]);
                const mapResponse = await runLLM({
                    tier: "smart",
                    schema: shoppingMapResponseSchema,
                    prompt: RECIPE_SHOPPING_MAP_PROMPT,
                    userText: JSON.stringify({
                        recipeName: response.data.recipe.name,
                        ingredients,
                        knownItems: knownItems.slice(0, MAP_KNOWN_ITEMS_LIMIT),
                    }),
                    config: llmConfig,
                    apiKey,
                });
                // The conversion juggles pantry, quantities and names at once, and misses some.
                // Only the lines it left unsettled are asked about again.
                const mapped = applyShoppingMap(response.data.recipe, mapResponse.data);
                const fixes = await checkShoppingNames(mapped.name, importedShoppingInputs(mapped));
                return {
                    data: { recipe: applyShoppingNameFixes(mapped, fixes) },
                    raw: response.raw,
                };
            },
            initialState: (response) => ({
                excludedIds: new Set<number>(
                    response.data.recipe.ingredients
                        .map((ing, idx) => (ing.excluded === true ? idx : -1))
                        .filter((idx) => idx !== -1)
                ),
                unsureIds: new Set<number>(),
            }),
            renderOutput: (response, { excludedIds, unsureIds }, setState) => (
                <RecipeImportPreview
                    recipe={response.data.recipe}
                    excludedIds={excludedIds}
                    unsureIds={unsureIds}
                    onToggleExcluded={(idx, excluded) => {
                        setState((prev) => {
                            const nextExcluded = new Set(prev.excludedIds);
                            if (excluded) nextExcluded.add(idx);
                            else nextExcluded.delete(idx);
                            if (!excluded) return { ...prev, excludedIds: nextExcluded };
                            const nextUnsure = new Set(prev.unsureIds);
                            nextUnsure.delete(idx);
                            return { excludedIds: nextExcluded, unsureIds: nextUnsure };
                        });
                    }}
                    onToggleUnsure={(idx) => {
                        setState((prev) => {
                            const nextUnsure = new Set(prev.unsureIds);
                            if (nextUnsure.has(idx)) {
                                nextUnsure.delete(idx);
                                return { ...prev, unsureIds: nextUnsure };
                            }
                            nextUnsure.add(idx);
                            if (!prev.excludedIds.has(idx)) {
                                return { ...prev, unsureIds: nextUnsure };
                            }
                            const nextExcluded = new Set(prev.excludedIds);
                            nextExcluded.delete(idx);
                            return { excludedIds: nextExcluded, unsureIds: nextUnsure };
                        });
                    }}
                />
            ),
            onAccept: (response, { excludedIds, unsureIds }) => {
                const { name, source, description, steps, cookingTimeMinutes, ingredients } =
                    response.data.recipe;
                const initialData: RecipeInitialData = {
                    name,
                    source: source ?? undefined,
                    description: description ?? undefined,
                    steps: steps ?? undefined,
                    cookingTimeMinutes: cookingTimeMinutes ?? undefined,
                    ingredients: ingredients.map((ing, idx) => ({
                        name: ing.name,
                        shoppingName: ing.shoppingName ?? null,
                        qty: ing.qty !== null ? String(ing.qty) : "",
                        shoppingQty: ing.shoppingQty ?? null,
                        unitId: matchUnitId(ing.unit, units),
                        shoppingUnitId: matchUnitId(ing.shoppingUnit ?? null, units),
                        excluded: excludedIds.has(idx),
                        isUnsure: unsureIds.has(idx),
                    })),
                };
                onAccepted(initialData);
            },
        });
    }, [openModal, units, onAccepted, llmConfig, apiKey, queryClient, checkShoppingNames]);

    return { openRecipeImport };
}
