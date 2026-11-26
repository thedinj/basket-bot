import { IonIcon, IonSearchbar } from "@ionic/react";
import { filterOutline } from "ionicons/icons";
import pluralize from "pluralize";
import {
    ALL_FILTER_SECTIONS,
    describeActiveFilters,
    type RecipeFilterSection,
    type RecipeFilters,
    type RecipeSort,
} from "../../utils/recipeSearch";

import "./RecipeSearchHeader.scss";

/** The clear mark on an active-filter chip; the chip itself is the button. */
const ChipX: React.FC = () => (
    <span className="meals-active-chip__x" aria-hidden="true">
        ×
    </span>
);

interface RecipeSearchHeaderProps {
    query: string;
    onQueryChange: (value: string) => void;
    filters: RecipeFilters;
    sort: RecipeSort;
    onFiltersChange: (filters: RecipeFilters) => void;
    onSortChange: (sort: RecipeSort) => void;
    onOpenFilters: () => void;
    onReset: () => void;
    resultCount: number;
    sections?: readonly RecipeFilterSection[];
}

const RecipeSearchHeader: React.FC<RecipeSearchHeaderProps> = ({
    query,
    onQueryChange,
    filters,
    sort,
    onFiltersChange,
    onSortChange,
    onOpenFilters,
    onReset,
    resultCount,
    sections = ALL_FILTER_SECTIONS,
}) => {
    // A pinned filter has no chip: tapping one to clear it would be a no-op.
    const chips = describeActiveFilters(filters, sort, sections);
    const activeFilterCount = chips.length;
    const noun = pluralize("recipe", resultCount);
    const placeholder =
        activeFilterCount > 0
            ? `Search ${resultCount} matching ${noun}`
            : `Search ${resultCount} ${noun}`;

    return (
        <div className="meals-search-header">
            <div className="meals-filter-bar">
                <IonSearchbar
                    className="search-field"
                    value={query}
                    onIonInput={(e) => onQueryChange(e.detail.value ?? "")}
                    placeholder={placeholder}
                    debounce={150}
                />
                <button
                    type="button"
                    className={`meals-filter-btn${activeFilterCount > 0 ? " meals-filter-btn--active" : ""}`}
                    onClick={onOpenFilters}
                    aria-label="Open filter and sort options"
                >
                    <IonIcon icon={filterOutline} />
                    {activeFilterCount > 0 && (
                        <span className="meals-filter-btn__badge">{activeFilterCount}</span>
                    )}
                </button>
            </div>

            {activeFilterCount > 0 && (
                <div className="meals-filter-row">
                    <div className="meals-active-filters">
                        {chips.map((chip) => (
                            <button
                                key={chip.key}
                                type="button"
                                className={`meals-active-chip${chip.kind === "sort" ? " meals-active-chip--sort" : ""}`}
                                onClick={() =>
                                    chip.kind === "sort"
                                        ? onSortChange(chip.cleared)
                                        : onFiltersChange(chip.cleared)
                                }
                                aria-label={`Clear filter: ${chip.label}`}
                            >
                                {chip.label}
                                <ChipX />
                            </button>
                        ))}
                    </div>
                    <button
                        type="button"
                        className="meals-filter-reset"
                        onClick={onReset}
                        aria-label="Reset all filters"
                    >
                        Reset
                    </button>
                </div>
            )}
        </div>
    );
};

export default RecipeSearchHeader;
