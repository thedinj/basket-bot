import type { TidyReport, TidySuggestion } from "@basket-bot/core";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { queryKeys } from "../../db/queryKeys";
import {
    itemVocabularyQueryOptions,
    useTidyAiScanResults,
    type TidyAiScanState,
} from "../../db/tidyHooks";
import { tidyApi } from "../../lib/api/tidy";
import { useLLMConfig } from "../../llm/config/useLLMConfig";
import { runTidyScan, type TidyScanProgress } from "../../llm/features/tidyScan";
import { suggestionItemIds } from "./tidyDrafts";

/**
 * Runs the on-demand AI scan and keeps its results in the query cache for the session.
 *
 * Not a mutation: it changes nothing on the server, it only reads and asks the model. Accepted
 * or dismissed AI suggestions are pruned from the cached results here (`prune`), along with any
 * other AI suggestion about an item that the accepted fix merged or renamed, since those may
 * now name a row that no longer exists.
 */
export function useTidyAiScan(report: TidyReport) {
    const queryClient = useQueryClient();
    const { effectiveConfig, apiKey } = useLLMConfig();
    const { data: results } = useTidyAiScanResults();
    const [progress, setProgress] = useState<TidyScanProgress | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isStopping, setIsStopping] = useState(false);
    // A ref, not state: the scan's workers read it between calls, long after this render.
    const stopRequested = useRef(false);

    const run = useCallback(async () => {
        setError(null);
        stopRequested.current = false;
        setIsStopping(false);
        setProgress({ phase: "duplicates", done: 0, total: 0 });
        try {
            const [input, vocabulary] = await Promise.all([
                tidyApi.getScanInput(),
                queryClient.fetchQuery(itemVocabularyQueryOptions()),
            ]);
            const result = await runTidyScan({
                input,
                vocabulary,
                report,
                config: effectiveConfig,
                apiKey,
                onProgress: setProgress,
                shouldStop: () => stopRequested.current,
            });
            queryClient.setQueryData<TidyAiScanState>(queryKeys.tidy.aiScan(), {
                ...result,
                finishedAt: new Date().toISOString(),
            });
        } catch (scanError) {
            setError(scanError instanceof Error ? scanError.message : "Scan failed");
        } finally {
            setProgress(null);
            setIsStopping(false);
        }
    }, [queryClient, report, effectiveConfig, apiKey]);

    /** Finish the calls in flight, start no more, and keep what was found. */
    const stop = useCallback(() => {
        stopRequested.current = true;
        setIsStopping(true);
    }, []);

    const prune = useCallback(
        (resolved: TidySuggestion) => {
            const touched = new Set(suggestionItemIds(resolved));
            queryClient.setQueryData<TidyAiScanState>(queryKeys.tidy.aiScan(), (current) =>
                current
                    ? {
                          ...current,
                          suggestions: current.suggestions.filter(
                              (s) =>
                                  s.key !== resolved.key &&
                                  !suggestionItemIds(s).some((id) => touched.has(id))
                          ),
                      }
                    : current
            );
        },
        [queryClient]
    );

    return {
        results: results ?? null,
        run,
        stop,
        prune,
        progress,
        isRunning: progress !== null,
        isStopping,
        error,
    };
}
