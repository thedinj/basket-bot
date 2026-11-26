import type { TidySuggestion } from "@basket-bot/core";
import { IonIcon, IonInput } from "@ionic/react";
import clsx from "clsx";
import { checkmarkOutline, closeOutline } from "ionicons/icons";
import React from "react";
import { LLM_ICON_SRC } from "../../llm/shared/constants";
import { RobotLine } from "../shared/RobotLine";
import { buildTidyFix, REASON_LABELS, type TidyDraft } from "./tidyDrafts";

type TidySuggestionCardProps = {
    suggestion: TidySuggestion;
    draft: TidyDraft;
    onDraftChange: (draft: TidyDraft) => void;
    onRepair: () => void;
    onDismiss: () => void;
    isBusy: boolean;
};

const TYPE_LABELS: Record<TidySuggestion["type"], string> = {
    merge: "Merge",
    rename: "Rename",
    shoppingName: "Shopping name",
};

const usageLabel = (count: number) => (count === 1 ? "1 use" : `${count} uses`);

/**
 * One reviewable fix. The proposed name is a live, editable field — accepting applies whatever
 * is in it — so "override the suggestion" is just typing. A merge's members are toggles: leave
 * one out and it is kept as its own item.
 */
export const TidySuggestionCard: React.FC<TidySuggestionCardProps> = ({
    suggestion,
    draft,
    onDraftChange,
    onRepair,
    onDismiss,
    isBusy,
}) => {
    const result = buildTidyFix(suggestion, draft);
    const nameInputId = `tidy-name-${suggestion.key}`;

    const toggleMember = (itemId: string) =>
        onDraftChange({
            ...draft,
            excludedIds: draft.excludedIds.includes(itemId)
                ? draft.excludedIds.filter((id) => id !== itemId)
                : [...draft.excludedIds, itemId],
        });

    return (
        <article
            className="surface-card tidy-card"
            aria-label={`${TYPE_LABELS[suggestion.type]} suggestion`}
        >
            <div className="tidy-card__body">
                <div className="tidy-card__meta">
                    <span className="tidy-card__type">
                        {suggestion.type === "merge"
                            ? `Merge ${suggestion.items.length}`
                            : TYPE_LABELS[suggestion.type]}
                    </span>
                    {suggestion.source === "ai" && (
                        <span className="info-pill info-pill--accent">
                            <IonIcon src={LLM_ICON_SRC} aria-hidden="true" />
                            AI
                        </span>
                    )}
                    {suggestion.reasons.map((reason) => (
                        <span key={reason} className="info-pill">
                            {REASON_LABELS[reason]}
                        </span>
                    ))}
                </div>

                {suggestion.type === "merge" && (
                    <div className="tidy-card__members" role="group" aria-label="Items to merge">
                        {suggestion.items.map((item) => {
                            const included = !draft.excludedIds.includes(item.id);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    className="preset-chip tidy-card__member"
                                    aria-pressed={included}
                                    onClick={() => toggleMember(item.id)}
                                >
                                    <span className="tidy-card__member-name">{item.name}</span>
                                    <span className="tidy-card__member-uses">
                                        {usageLabel(item.usageCount)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {suggestion.type === "rename" && (
                    <p className="tidy-card__from">
                        <span className="tidy-card__from-label">Now</span>
                        {suggestion.item.name}
                        <span className="tidy-card__from-uses">
                            {" · "}
                            {usageLabel(suggestion.item.usageCount)}
                        </span>
                    </p>
                )}

                {suggestion.type === "shoppingName" && (
                    <p className="tidy-card__from">
                        <span className="tidy-card__from-label">Recipe line</span>
                        {suggestion.ingredientName}
                        {suggestion.currentShoppingName && (
                            <span className="tidy-card__from-uses">
                                {" · shops as "}
                                {suggestion.currentShoppingName}
                            </span>
                        )}
                    </p>
                )}

                <label className="tidy-card__field" htmlFor={nameInputId}>
                    <span className="form-field__label">
                        {suggestion.type === "merge"
                            ? "Keep as"
                            : suggestion.type === "rename"
                              ? "Rename to"
                              : "Shop as"}
                    </span>
                    <div className="form-control">
                        <IonInput
                            id={nameInputId}
                            value={draft.name}
                            placeholder={
                                suggestion.type === "shoppingName"
                                    ? suggestion.ingredientName
                                    : undefined
                            }
                            autocapitalize="sentences"
                            onIonInput={(event) =>
                                onDraftChange({ ...draft, name: event.detail.value ?? "" })
                            }
                        />
                    </div>
                </label>

                {suggestion.type === "rename" && suggestion.mergesInto && (
                    <p className="form-field__hint">
                        Lands on the existing “{suggestion.mergesInto.name}”: the two merge.
                    </p>
                )}
                {suggestion.type === "shoppingName" && (
                    <p className="form-field__hint">
                        Only the shopping list uses this. The recipe keeps its wording. Leave blank
                        to shop under the recipe line.
                    </p>
                )}
                {!result.ok && result.error !== "No change." && (
                    <p className="form-field__error" role="alert">
                        {result.error}
                    </p>
                )}

                {suggestion.reasoning && (
                    <RobotLine cursor={false} className="tidy-card__reasoning">
                        {suggestion.reasoning}
                    </RobotLine>
                )}
            </div>

            <div className="card-actions">
                <button
                    type="button"
                    className="card-actions__btn"
                    onClick={onDismiss}
                    disabled={isBusy}
                >
                    <IonIcon icon={closeOutline} aria-hidden="true" />
                    Dismiss
                </button>
                <button
                    type="button"
                    className={clsx("card-actions__btn", "card-actions__btn--primary")}
                    onClick={onRepair}
                    disabled={isBusy || !result.ok}
                >
                    <IonIcon icon={checkmarkOutline} aria-hidden="true" />
                    Repair
                </button>
            </div>
        </article>
    );
};
