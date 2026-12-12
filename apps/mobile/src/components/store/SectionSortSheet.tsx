import type { StoreAisle } from "@basket-bot/core";
import {
    IonButton,
    IonCheckbox,
    IonContent,
    IonModal,
    IonSelect,
    IonSelectOption,
    IonToggle,
} from "@ionic/react";
import React, { useMemo, useState } from "react";
import { usePlaceItemsInAisle, useStoreItemsWithDetails, useStoreSections } from "../../db/hooks";
import { useToast } from "../../hooks/useToast";
import {
    itemsToSort,
    type SectionSortOutcome,
    type SortItem,
} from "../../llm/features/sectionSort";
import { useSortIntoSections } from "../../llm/features/useSortIntoSections";
import { formatErrorMessage } from "../../utils/errorUtils";
import { FormField } from "../shared/FormField";
import { EditorFooter } from "../shared/EditorFooter";
import { ModalHeader } from "../shared/ModalHeader";
import { RobotLine } from "../shared/RobotLine";
import "./SectionSortSheet.scss";

/** IonSelect can't hold `null`; this stands for "the aisle, no section". */
const UNSORTED = "__unsorted__";

type SectionSortSheetProps = {
    storeId: string;
    /** The aisle being sorted; the sheet is open while this is set. */
    aisle: StoreAisle | null;
    onDismiss: () => void;
};

/**
 * "Sort into sections" for one aisle. Setup (what to include) → the AI pass → a review grouped
 * by proposed section, where any row can be re-pointed or unticked → one bulk write.
 *
 * Remount it per aisle (`key`) so a new run never inherits the previous review's edits.
 */
export const SectionSortSheet: React.FC<SectionSortSheetProps> = ({
    storeId,
    aisle,
    onDismiss,
}) => {
    const { data: allSections } = useStoreSections(storeId);
    const { data: allItems } = useStoreItemsWithDetails(storeId);
    const sortIntoSections = useSortIntoSections();
    const placeItems = usePlaceItemsInAisle();
    const { showError, showSuccess } = useToast();

    const [includeSectioned, setIncludeSectioned] = useState(false);
    const [outcome, setOutcome] = useState<SectionSortOutcome | null>(null);
    /** The user's re-pointing of a row, over the model's proposal. */
    const [targets, setTargets] = useState<Map<string, string | null>>(new Map());
    const [skipped, setSkipped] = useState<Set<string>>(new Set());

    const sections = useMemo(
        () =>
            (allSections ?? [])
                .filter((s) => s.aisleId === aisle?.id)
                .sort((a, b) => a.sortOrder - b.sortOrder),
        [allSections, aisle?.id]
    );

    // Everything in the aisle: filed directly on it, or under one of its sections.
    const aisleItems = useMemo((): SortItem[] => {
        const sectionIds = new Set(sections.map((s) => s.id));
        return (allItems ?? [])
            .filter((item) =>
                item.sectionId ? sectionIds.has(item.sectionId) : item.aisleId === aisle?.id
            )
            .map((item) => ({ id: item.id, name: item.name, sectionId: item.sectionId }));
    }, [allItems, sections, aisle?.id]);

    const sectionlessCount = aisleItems.filter((item) => !item.sectionId).length;
    const candidateCount = itemsToSort(aisleItems, sections, includeSectioned).length;

    const rows = useMemo(
        () =>
            (outcome?.proposals ?? []).map((p) => ({
                ...p,
                target: targets.has(p.itemId) ? (targets.get(p.itemId) ?? null) : p.toSectionId,
            })),
        [outcome, targets]
    );
    const moves = rows.filter((r) => r.target !== r.fromSectionId && !skipped.has(r.itemId));

    const groups = useMemo(
        () =>
            [
                ...sections.map((s) => ({ key: s.id, name: s.name, id: s.id as string | null })),
                { key: UNSORTED, name: "Unsorted", id: null },
            ]
                .map((group) => ({ ...group, rows: rows.filter((r) => r.target === group.id) }))
                .filter((group) => group.rows.length > 0),
        [sections, rows]
    );

    const sectionName = (id: string | null) =>
        sections.find((s) => s.id === id)?.name ?? "no section";

    const handleSort = async () => {
        if (!aisle) return;
        try {
            const result = await sortIntoSections({
                aisleName: aisle.name,
                sections: sections.map((s) => ({ id: s.id, name: s.name })),
                items: aisleItems,
                includeSectioned,
            });
            if (result.proposals.length === 0) {
                showSuccess("No moves suggested. Every item stays where it is.");
                onDismiss();
                return;
            }
            setTargets(new Map());
            setSkipped(new Set());
            setOutcome(result);
        } catch (error) {
            showError(formatErrorMessage(error, "sort items into sections"));
        }
    };

    const handleApply = async () => {
        if (!aisle || moves.length === 0) return;
        try {
            const { updated } = await placeItems.mutateAsync({
                storeId,
                aisleId: aisle.id,
                placements: moves.map((m) => ({ itemId: m.itemId, sectionId: m.target })),
            });
            const unsorted = rows.filter((r) => r.target === null && r.fromSectionId === null);
            showSuccess(
                `Sorted ${updated} item${updated === 1 ? "" : "s"}.` +
                    (unsorted.length > 0 ? ` ${unsorted.length} left without a section.` : "")
            );
            onDismiss();
        } catch {
            // The toast comes from the global mutation handler.
        }
    };

    const setTarget = (itemId: string, value: string) =>
        setTargets((prev) => new Map(prev).set(itemId, value === UNSORTED ? null : value));

    const toggleSkipped = (itemId: string, checked: boolean) =>
        setSkipped((prev) => {
            const next = new Set(prev);
            if (checked) next.delete(itemId);
            else next.add(itemId);
            return next;
        });

    return (
        <IonModal isOpen={aisle !== null} onDidDismiss={onDismiss}>
            <ModalHeader
                title={outcome ? `Review ${aisle?.name ?? ""}` : "Sort into sections"}
                onClose={onDismiss}
            />
            <IonContent className="section-sort">
                {outcome === null ? (
                    <div className="editor-form section-sort__setup">
                        <RobotLine className="section-sort__robot">
                            {aisle?.name}: {sectionlessCount} of {aisleItems.length} item
                            {aisleItems.length === 1 ? "" : "s"} without a section.
                        </RobotLine>
                        <div>
                            <h2 className="ruled-label section-sort__label">
                                Sections
                                <span className="ruled-label__count">{sections.length}</span>
                            </h2>
                            <p className="section-sort__sections">
                                {sections.map((s) => s.name).join(" · ")}
                            </p>
                        </div>
                        <FormField
                            label="Scope"
                            hint="Items already in a section are listed only if they would move."
                        >
                            <div className="form-control">
                                <IonToggle
                                    labelPlacement="start"
                                    justify="space-between"
                                    checked={includeSectioned}
                                    onIonChange={(e) => setIncludeSectioned(e.detail.checked)}
                                >
                                    Include items already in a section
                                </IonToggle>
                            </div>
                        </FormField>
                    </div>
                ) : (
                    <>
                        {outcome.failedItemCount > 0 && (
                            <RobotLine className="section-sort__robot section-sort__robot--review">
                                {outcome.failedItemCount} items could not be sorted. They stay where
                                they are.
                            </RobotLine>
                        )}
                        {groups.map((group) => (
                            <section key={group.key} className="section-sort__group">
                                <h2 className="ruled-label section-sort__label">
                                    {group.name}
                                    <span className="ruled-label__count">{group.rows.length}</span>
                                </h2>
                                <ul className="section-sort__list">
                                    {group.rows.map((row) => {
                                        const isMove = row.target !== row.fromSectionId;
                                        return (
                                            <li key={row.itemId} className="section-sort__row">
                                                {isMove ? (
                                                    <IonCheckbox
                                                        className="section-sort__check"
                                                        checked={!skipped.has(row.itemId)}
                                                        onIonChange={(e) =>
                                                            toggleSkipped(
                                                                row.itemId,
                                                                e.detail.checked
                                                            )
                                                        }
                                                        aria-label={`Move ${row.name}`}
                                                    />
                                                ) : (
                                                    <span aria-hidden="true" />
                                                )}
                                                <span className="section-sort__text">
                                                    <span className="section-sort__name">
                                                        {row.name}
                                                    </span>
                                                    {row.fromSectionId && (
                                                        <span className="section-sort__from">
                                                            from {sectionName(row.fromSectionId)}
                                                        </span>
                                                    )}
                                                </span>
                                                <IonSelect
                                                    className="section-sort__select"
                                                    interface="action-sheet"
                                                    value={row.target ?? UNSORTED}
                                                    onIonChange={(e) =>
                                                        setTarget(
                                                            row.itemId,
                                                            String(e.detail.value)
                                                        )
                                                    }
                                                    aria-label={`Section for ${row.name}`}
                                                >
                                                    {sections.map((s) => (
                                                        <IonSelectOption key={s.id} value={s.id}>
                                                            {s.name}
                                                        </IonSelectOption>
                                                    ))}
                                                    <IonSelectOption value={UNSORTED}>
                                                        No section
                                                    </IonSelectOption>
                                                </IonSelect>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        ))}
                    </>
                )}
            </IonContent>
            <EditorFooter onBack={outcome ? () => setOutcome(null) : undefined}>
                {outcome === null ? (
                    <IonButton
                        className="editor-form__submit"
                        expand="block"
                        disabled={allItems === undefined || candidateCount === 0}
                        onClick={handleSort}
                    >
                        {allItems === undefined
                            ? "Loading items..."
                            : candidateCount === 0
                              ? "Nothing to sort"
                              : `Sort ${candidateCount} item${candidateCount === 1 ? "" : "s"}`}
                    </IonButton>
                ) : (
                    <IonButton
                        className="editor-form__submit"
                        expand="block"
                        disabled={moves.length === 0 || placeItems.isPending}
                        onClick={handleApply}
                    >
                        Apply {moves.length} move{moves.length === 1 ? "" : "s"}
                    </IonButton>
                )}
            </EditorFooter>
        </IonModal>
    );
};
