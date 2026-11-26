import type { TidyAlias, TidySuggestion } from "@basket-bot/core";
import { IonContent, IonModal } from "@ionic/react";
import { checkmarkDoneOutline } from "ionicons/icons";
import React, { Suspense, useCallback, useMemo, useState } from "react";
import { queryKeys } from "../../db/queryKeys";
import {
    type TidyAiScanState,
    useApplyTidyItemFix,
    useApplyTidyShoppingName,
    useDeleteItemAlias,
    useDismissTidySuggestion,
    useRestoreTidyDismissals,
    useTidyReportSuspense,
} from "../../db/tidyHooks";
import RefreshConfig from "../../hooks/refresh/RefreshConfig";
import {
    TIDY_SCAN_PHASES,
    type TidyScanPhase,
    type TidyScanProgress,
} from "../../llm/features/tidyScan";
import { LLMButton } from "../../llm/shared/LLMButton";
import { ModalHeader } from "../shared/ModalHeader";
import { RobotLine } from "../shared/RobotLine";
import RobotLoadingContent from "../shared/RobotLoadingContent";
import { RowRemoveButton } from "../shared/RowRemoveButton";
import TabEmptyState from "../shared/TabEmptyState";
import { TidyConventions } from "./TidyConventions";
import { TidySuggestionCard } from "./TidySuggestionCard";
import { buildTidyFix, initialDraft, suggestionItemIds, type TidyDraft } from "./tidyDrafts";
import { useTidyAiScan } from "./useTidyAiScan";
import "./TidyUpModal.scss";

/**
 * Diagnostics: the user-facing name of what the code calls "Tidy Up". The robot runs a name
 * diagnostic, reports anomalies, and the user repairs (as proposed, or as edited) or dismisses
 * each one. Opened from the app menu (all stores) or from a store's items screen (that store).
 */
export const TIDY_TITLE = "Diagnostics";

type TidyTab = "items" | "recipes" | "remembered";

type TidyUpModalProps = {
    isOpen: boolean;
    onClose: () => void;
    /** Open scoped to one store's items; the user can widen it to every store. */
    storeId?: string | null;
};

const anomalyCount = (count: number) => (count === 1 ? "1 anomaly" : `${count} anomalies`);

const PHASE_LABELS: Record<TidyScanPhase, string> = {
    duplicates: "Comparing lookalike items",
    verify: "Double-checking merges",
    style: "Reviewing capitals",
    shopping: "Reading recipe lines",
};

/** "Phase 2 of 4 · Double-checking merges · 3 / 9", or the stopping notice. */
const scanStatus = (progress: TidyScanProgress | null, isStopping: boolean): string => {
    if (isStopping) return "Stopping after the calls in flight…";
    if (!progress) return "Preparing scan…";
    const step = TIDY_SCAN_PHASES.indexOf(progress.phase) + 1;
    const count = progress.total > 0 ? ` · ${progress.done} / ${progress.total}` : "";
    return `Phase ${step} of ${TIDY_SCAN_PHASES.length} · ${PHASE_LABELS[progress.phase]}${count}`;
};

/** The hint under the scan button: what it does, or how the last run went. */
const scanSummary = (results: TidyAiScanState | null, error: string | null): string => {
    if (error) return `Scan failed: ${error}`;
    if (!results) {
        return "Several small, focused passes: lookalike duplicates (each merge double-checked), generic Title Case, and recipe shopping names. Rules cover the rest for free.";
    }
    const found =
        results.suggestions.length === 1 ? "1 found" : `${results.suggestions.length} found`;
    const stopped = results.stopped ? " · stopped early" : "";
    const failed = results.failures
        ? ` · ${results.failures} of ${results.calls} calls failed`
        : "";
    return `Last scan: ${found} in ${results.calls} calls${stopped}${failed}.`;
};

type Group = { id: string; label: string; suggestions: TidySuggestion[] };

const TidyUpContent: React.FC<{ onClose: () => void; storeId: string | null }> = ({
    onClose,
    storeId,
}) => {
    const { data: report } = useTidyReportSuspense();
    const scan = useTidyAiScan(report);

    const applyItemFix = useApplyTidyItemFix();
    const applyShoppingName = useApplyTidyShoppingName();
    const dismiss = useDismissTidySuggestion();
    const restore = useRestoreTidyDismissals();
    const deleteAlias = useDeleteItemAlias();

    const [tab, setTab] = useState<TidyTab>("items");
    const [conventionsOpen, setConventionsOpen] = useState(true);
    const [scopeStoreId, setScopeStoreId] = useState<string | null>(storeId);
    const [drafts, setDrafts] = useState<Record<string, TidyDraft>>({});
    // Hidden locally the moment they are handled, so the card doesn't linger while the report
    // refetches.
    const [resolvedKeys, setResolvedKeys] = useState<ReadonlySet<string>>(new Set());
    const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());
    // A bulk repair in flight: how far through its list it is. Locks the other bulk buttons.
    const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);

    const scopeStore = report.stores.find((store) => store.id === scopeStoreId) ?? null;

    const suggestions = useMemo(() => {
        const dismissed = new Set(report.dismissedKeys);
        const ruleKeys = new Set(report.suggestions.map((s) => s.key));
        const ai = (scan.results?.suggestions ?? []).filter(
            (s) => !dismissed.has(s.key) && !ruleKeys.has(s.key)
        );
        return [...report.suggestions, ...ai].filter((s) => !resolvedKeys.has(s.key));
    }, [report, scan.results, resolvedKeys]);

    const itemGroups = useMemo<Group[]>(
        () =>
            report.stores
                .filter((store) => !scopeStore || store.id === scopeStore.id)
                .map((store) => ({
                    id: store.id,
                    label: store.name,
                    suggestions: suggestions.filter(
                        (s) => s.type !== "shoppingName" && s.storeId === store.id
                    ),
                }))
                .filter((group) => group.suggestions.length > 0),
        [report.stores, scopeStore, suggestions]
    );

    const recipeGroups = useMemo<Group[]>(() => {
        const byRecipe = new Map<string, Group>();
        for (const s of suggestions) {
            if (s.type !== "shoppingName") continue;
            const group = byRecipe.get(s.recipeId) ?? {
                id: s.recipeId,
                label: s.recipeName,
                suggestions: [],
            };
            group.suggestions.push(s);
            byRecipe.set(s.recipeId, group);
        }
        return [...byRecipe.values()].sort((a, b) => a.label.localeCompare(b.label));
    }, [suggestions]);

    const aliasGroups = useMemo(
        () =>
            report.stores
                .filter((store) => !scopeStore || store.id === scopeStore.id)
                .map((store) => ({
                    store,
                    aliases: report.aliases.filter((alias) => alias.storeId === store.id),
                }))
                .filter((group) => group.aliases.length > 0),
        [report.stores, report.aliases, scopeStore]
    );

    const itemCount = itemGroups.reduce((sum, g) => sum + g.suggestions.length, 0);
    const recipeCount = recipeGroups.reduce((sum, g) => sum + g.suggestions.length, 0);
    const aliasCount = aliasGroups.reduce((sum, g) => sum + g.aliases.length, 0);

    const draftFor = (s: TidySuggestion) => drafts[s.key] ?? initialDraft(s);

    const markBusy = (key: string, busy: boolean) =>
        setBusyKeys((current) => {
            const next = new Set(current);
            if (busy) next.add(key);
            else next.delete(key);
            return next;
        });

    const markResolved = useCallback(
        (s: TidySuggestion) => {
            setResolvedKeys((current) => new Set(current).add(s.key));
            if (s.source === "ai") scan.prune(s);
        },
        [scan]
    );

    /** Applies one suggestion as currently edited. Resolves false when it could not be. */
    const repair = async (s: TidySuggestion): Promise<boolean> => {
        const result = buildTidyFix(s, draftFor(s));
        if (!result.ok) return false;
        markBusy(s.key, true);
        try {
            if (result.fix.kind === "setShoppingName") {
                await applyShoppingName.mutateAsync(result.fix);
            } else {
                await applyItemFix.mutateAsync(result.fix);
            }
            markResolved(s);
            return true;
        } catch {
            // The global mutation handler has already shown and logged the error.
            return false;
        } finally {
            markBusy(s.key, false);
        }
    };

    const handleDismiss = async (s: TidySuggestion) => {
        markBusy(s.key, true);
        try {
            await dismiss.mutateAsync({ key: s.key });
            markResolved(s);
        } catch {
            // Reported by the global mutation handler.
        } finally {
            markBusy(s.key, false);
        }
    };

    const isRepairable = (s: TidySuggestion) => buildTidyFix(s, draftFor(s)).ok;

    /**
     * Repairs a list in order, as each card currently reads. A suggestion about an item an
     * earlier repair in the same run already merged or renamed is skipped rather than applied
     * to a row that may be gone; it comes back on the next report if it still applies. Stops at
     * the first failure, which the global mutation handler has already reported.
     */
    const repairAll = async (list: TidySuggestion[]) => {
        const queue = list.filter(isRepairable);
        const touched = new Set<string>();
        setBulk({ done: 0, total: queue.length });
        try {
            for (const [index, s] of queue.entries()) {
                const ids = suggestionItemIds(s);
                if (!ids.some((id) => touched.has(id))) {
                    if (!(await repair(s))) break;
                    ids.forEach((id) => touched.add(id));
                }
                setBulk({ done: index + 1, total: queue.length });
            }
        } finally {
            setBulk(null);
        }
    };

    const renderGroup = (group: Group, kind: "store" | "recipe") => {
        const repairable = group.suggestions.filter(isRepairable);
        const repairableAi = repairable.filter((s) => s.source === "ai");
        // "Repair AI" only earns a button when it differs from "Repair all".
        const showAll = repairable.length > 1;
        const showAi = repairableAi.length > 0 && repairableAi.length < repairable.length;
        const groupBusy = bulk !== null || group.suggestions.some((s) => busyKeys.has(s.key));
        return (
            <section key={group.id} className="tidy-group" aria-label={group.label}>
                <h2 className="ruled-label tidy-group__label">
                    {kind === "recipe" ? `Recipe · ${group.label}` : group.label}
                    <span className="ruled-label__count">{group.suggestions.length}</span>
                </h2>
                {(showAll || showAi) && (
                    <div className="tidy-group__bulk">
                        {showAll && (
                            <button
                                type="button"
                                className="form-field__action form-field__action--standalone"
                                onClick={() => repairAll(repairable)}
                                disabled={groupBusy}
                            >
                                Repair all {repairable.length}
                            </button>
                        )}
                        {showAi && (
                            <button
                                type="button"
                                className="form-field__action form-field__action--standalone"
                                onClick={() => repairAll(repairableAi)}
                                disabled={groupBusy}
                            >
                                Repair AI {repairableAi.length}
                            </button>
                        )}
                    </div>
                )}
                <div className="tidy-group__cards">
                    {group.suggestions.map((s) => (
                        <TidySuggestionCard
                            key={s.key}
                            suggestion={s}
                            draft={draftFor(s)}
                            onDraftChange={(draft) =>
                                setDrafts((current) => ({ ...current, [s.key]: draft }))
                            }
                            onRepair={() => repair(s)}
                            onDismiss={() => handleDismiss(s)}
                            isBusy={busyKeys.has(s.key)}
                        />
                    ))}
                </div>
            </section>
        );
    };

    const renderAliasRow = (alias: TidyAlias) => (
        <li key={alias.id} className="tidy-alias">
            <span className="tidy-alias__text">
                <span className="tidy-alias__name">{alias.alias}</span>
                <span className="tidy-alias__arrow" aria-hidden="true">
                    →
                </span>
                <span className="sr-only">resolves to</span>
                <span className="tidy-alias__item">{alias.itemName}</span>
            </span>
            <RowRemoveButton
                label={`Forget ${alias.alias}`}
                onClick={() => deleteAlias.mutate({ aliasId: alias.id })}
                disabled={deleteAlias.isPending}
            />
        </li>
    );

    const tabGroups = tab === "items" ? itemGroups : tab === "recipes" ? recipeGroups : [];
    const tabAi = tabGroups
        .flatMap((group) => group.suggestions)
        .filter((s) => s.source === "ai" && isRepairable(s));

    const totalAnomalies = itemCount + recipeCount;
    const status = bulk
        ? `Applying repairs · ${bulk.done} / ${bulk.total}`
        : scan.isRunning
          ? scanStatus(scan.progress, scan.isStopping)
          : totalAnomalies === 0
            ? "No anomalies detected."
            : `${anomalyCount(totalAnomalies)} detected.`;

    return (
        <RefreshConfig queryKeys={[queryKeys.tidy.report()]}>
            <ModalHeader title={TIDY_TITLE} onClose={onClose}>
                <div className="tidy-tabs" role="group" aria-label="Show">
                    <button
                        type="button"
                        className="preset-chip"
                        aria-pressed={tab === "items"}
                        onClick={() => setTab("items")}
                    >
                        Items · {itemCount}
                    </button>
                    <button
                        type="button"
                        className="preset-chip"
                        aria-pressed={tab === "recipes"}
                        onClick={() => setTab("recipes")}
                    >
                        Recipes · {recipeCount}
                    </button>
                    <button
                        type="button"
                        className="preset-chip"
                        aria-pressed={tab === "remembered"}
                        onClick={() => setTab("remembered")}
                    >
                        Remembered · {aliasCount}
                    </button>
                </div>
            </ModalHeader>
            <IonContent>
                <div className="tidy">
                    <RobotLine cursor={!scan.isRunning} aria-live="polite">
                        {status}
                    </RobotLine>

                    {scopeStore && tab !== "recipes" && (
                        <p className="tidy__scope">
                            Showing {scopeStore.name} only.{" "}
                            <button
                                type="button"
                                className="form-field__action form-field__action--standalone"
                                onClick={() => setScopeStoreId(null)}
                            >
                                All stores
                            </button>
                        </p>
                    )}

                    {tab !== "remembered" && (
                        <>
                            <TidyConventions
                                isOpen={conventionsOpen}
                                onToggle={() => setConventionsOpen((open) => !open)}
                            />

                            <section className="tidy-scan" aria-label="AI scan">
                                {scan.isRunning ? (
                                    <button
                                        type="button"
                                        className="form-field__action form-field__action--standalone tidy-scan__stop"
                                        onClick={scan.stop}
                                        disabled={scan.isStopping}
                                    >
                                        Stop scan
                                    </button>
                                ) : (
                                    <LLMButton onClick={scan.run}>
                                        {scan.results ? "Scan again with AI" : "Scan with AI"}
                                    </LLMButton>
                                )}
                                <p className="form-field__hint">
                                    {scanSummary(scan.results, scan.error)}
                                </p>
                                {!scan.isRunning && tabAi.length > 0 && (
                                    <button
                                        type="button"
                                        className="form-field__action form-field__action--standalone tidy-scan__accept"
                                        onClick={() => repairAll(tabAi)}
                                        disabled={bulk !== null}
                                    >
                                        {tabAi.length === 1
                                            ? "Repair the 1 AI finding"
                                            : `Repair all ${tabAi.length} AI findings`}
                                    </button>
                                )}
                            </section>
                        </>
                    )}

                    {tab === "items" &&
                        (itemGroups.length > 0 ? (
                            itemGroups.map((group) => renderGroup(group, "store"))
                        ) : (
                            <TabEmptyState
                                variant="inline"
                                icon={checkmarkDoneOutline}
                                title="Items nominal"
                                body="No item names need attention."
                            />
                        ))}

                    {tab === "recipes" &&
                        (recipeGroups.length > 0 ? (
                            recipeGroups.map((group) => renderGroup(group, "recipe"))
                        ) : (
                            <TabEmptyState
                                variant="inline"
                                icon={checkmarkDoneOutline}
                                title="Recipes nominal"
                                body="Every recipe line shops under a clean name."
                            />
                        ))}

                    {tab === "remembered" && (
                        <>
                            <p className="form-field__hint tidy__intro">
                                Old names that now land on an existing item, learned from merges and
                                repairs. Forget one to let it become its own item again.
                            </p>
                            {aliasGroups.length > 0 ? (
                                aliasGroups.map(({ store, aliases }) => (
                                    <section
                                        key={store.id}
                                        className="tidy-group"
                                        aria-label={store.name}
                                    >
                                        <h2 className="ruled-label tidy-group__label">
                                            {store.name}
                                            <span className="ruled-label__count">
                                                {aliases.length}
                                            </span>
                                        </h2>
                                        <ul className="boxed-list tidy-aliases">
                                            {aliases.map(renderAliasRow)}
                                        </ul>
                                    </section>
                                ))
                            ) : (
                                <TabEmptyState
                                    variant="inline"
                                    icon={checkmarkDoneOutline}
                                    title="Nothing remembered"
                                    body="Merged names appear here."
                                />
                            )}
                        </>
                    )}

                    {tab !== "remembered" && report.dismissedKeys.length > 0 && (
                        <p className="tidy__dismissed">
                            {report.dismissedKeys.length} dismissed.{" "}
                            <button
                                type="button"
                                className="form-field__action form-field__action--standalone"
                                onClick={() => {
                                    setResolvedKeys(new Set());
                                    restore.mutate();
                                }}
                                disabled={restore.isPending}
                            >
                                Restore
                            </button>
                        </p>
                    )}
                </div>
            </IonContent>
        </RefreshConfig>
    );
};

const LoadingFallback: React.FC<{ onClose: () => void }> = ({ onClose }) => (
    <>
        <ModalHeader title={TIDY_TITLE} onClose={onClose} />
        <IonContent>
            <div className="tidy__loading">
                <RobotLoadingContent />
            </div>
        </IonContent>
    </>
);

export const TidyUpModal: React.FC<TidyUpModalProps> = ({ isOpen, onClose, storeId = null }) => (
    <IonModal isOpen={isOpen} onDidDismiss={onClose}>
        {isOpen && (
            <Suspense fallback={<LoadingFallback onClose={onClose} />}>
                <TidyUpContent onClose={onClose} storeId={storeId} />
            </Suspense>
        )}
    </IonModal>
);

export default TidyUpModal;
