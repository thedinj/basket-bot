import { IonButton, IonIcon } from "@ionic/react";
import { star, starOutline } from "ionicons/icons";
import { useStoreItemsWithDetails, useToggleFavorite } from "../../db/hooks";

interface FavoriteToggleButtonProps {
    storeId: string;
    storeItemId: string;
    /** Shown until the store's item cache answers; the cache wins once it does. */
    initialIsFavorite: boolean;
    disabled?: boolean;
}

/**
 * Header star that favorites a store item in place (for `ModalHeader`'s `actions`). It applies
 * immediately, the way the star on a store item row does, so Cancel does not undo it.
 *
 * Editors hold a snapshot of the item they opened with, so the on/off state is read from the
 * store's item cache. `useToggleFavorite` updates that cache optimistically, which keeps the
 * star in sync with the rows behind the sheet.
 */
export const FavoriteToggleButton: React.FC<FavoriteToggleButtonProps> = ({
    storeId,
    storeItemId,
    initialIsFavorite,
    disabled,
}) => {
    const { data: items } = useStoreItemsWithDetails(storeId);
    const toggleFavorite = useToggleFavorite();
    const isFavorite =
        items?.find((item) => item.id === storeItemId)?.isFavorite ?? initialIsFavorite;

    return (
        <IonButton
            onClick={() => toggleFavorite.mutate({ id: storeItemId, storeId })}
            disabled={disabled}
            color={isFavorite ? "warning" : undefined}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
        >
            <IonIcon slot="icon-only" icon={isFavorite ? star : starOutline} />
        </IonButton>
    );
};
