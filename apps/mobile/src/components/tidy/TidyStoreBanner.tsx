import { IonIcon } from "@ionic/react";
import { chevronForward, pulseOutline } from "ionicons/icons";
import React, { useState } from "react";
import { useTidyReport } from "../../db/tidyHooks";
import { TidyUpModal } from "./TidyUpModal";
import "./TidyStoreBanner.scss";

/**
 * A store's items screen points at Diagnostics only when that store has something to review,
 * and opens it scoped to that store. Renders nothing when the store is clean.
 */
export const TidyStoreBanner: React.FC<{ storeId: string }> = ({ storeId }) => {
    const { data: report } = useTidyReport();
    const [isOpen, setIsOpen] = useState(false);
    const count =
        report?.suggestions.filter((s) => s.type !== "shoppingName" && s.storeId === storeId)
            .length ?? 0;

    return (
        <>
            {count > 0 && (
                <button
                    type="button"
                    className="row-button tidy-store-banner"
                    onClick={() => setIsOpen(true)}
                >
                    <IonIcon
                        className="tidy-store-banner__icon"
                        icon={pulseOutline}
                        aria-hidden="true"
                    />
                    <span className="tidy-store-banner__text">
                        {count === 1 ? "1 name anomaly" : `${count} name anomalies`} in this store
                    </span>
                    <span className="tidy-store-banner__action">Diagnostics</span>
                    <IonIcon
                        className="tidy-store-banner__chevron"
                        icon={chevronForward}
                        aria-hidden="true"
                    />
                </button>
            )}
            <TidyUpModal isOpen={isOpen} onClose={() => setIsOpen(false)} storeId={storeId} />
        </>
    );
};
