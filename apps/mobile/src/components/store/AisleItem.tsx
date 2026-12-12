import type { StoreAisle } from "@basket-bot/core";
import { IonIcon, IonReorder } from "@ionic/react";
import { createOutline, reorderThree } from "ionicons/icons";
import { LLM_ICON_SRC } from "../../llm/shared/constants";
import { AislePlate } from "../shared/AislePlate";
import { aislePlate } from "../shared/grouping.utils";
import { useStoreManagement } from "./StoreManagementContext";

interface AisleItemProps {
    aisle: StoreAisle;
    showReorderHandle?: boolean;
    /**
     * When given (and the handle is hidden), the end slot holds the robot "Sort into sections"
     * button instead of an empty placeholder. Only passed for aisles that have sections.
     */
    onSortIntoSections?: (aisle: StoreAisle) => void;
}

export const AisleItem: React.FC<AisleItemProps> = ({
    aisle,
    showReorderHandle = true,
    onSortIntoSections,
}) => {
    const { openEditAisleModal } = useStoreManagement();
    // Exactly what the shopping list shows for this aisle: the same plate and the same label
    // beside it ("[AISLE 3]" alone, "[7] Baking", "[🥬] Produce"), so edits preview here as-is.
    const plate = aislePlate({ aisleId: aisle.id, aisleName: aisle.name, aisleEmoji: aisle.emoji });

    return (
        <div className="aisle-row aisle-row--aisle">
            <button
                type="button"
                className="row-button aisle-row__main"
                onClick={() => openEditAisleModal(aisle)}
                aria-label={`Edit aisle ${aisle.name}`}
            >
                <AislePlate badge={plate.badge} kind={plate.badgeKind} />
                <span className="aisle-row__name">{plate.label}</span>
                <IonIcon className="aisle-row__edit" icon={createOutline} aria-hidden="true" />
            </button>
            {showReorderHandle ? (
                <IonReorder className="aisle-row__handle">
                    <IonIcon icon={reorderThree} aria-hidden="true" />
                </IonReorder>
            ) : onSortIntoSections ? (
                <button
                    type="button"
                    className="row-button aisle-row__handle aisle-row__sort"
                    onClick={() => onSortIntoSections(aisle)}
                    aria-label={`Sort ${aisle.name} items into sections`}
                >
                    <IonIcon src={LLM_ICON_SRC} aria-hidden="true" />
                </button>
            ) : (
                <span className="aisle-row__handle" aria-hidden="true" />
            )}
        </div>
    );
};
