import type { RecipeTag, RecipeWithDetails } from "@basket-bot/core";
import {
    IonButton,
    IonContent,
    IonFooter,
    IonModal,
    IonPage,
    IonSpinner,
    IonToolbar,
} from "@ionic/react";
import { useMemo } from "react";
import {
    ALL_FILTER_SECTIONS,
    countRecipeGaps,
    DEFAULT_SORT,
    type RecipeFilterSection,
    type RecipeFilters,
    type RecipeSort,
} from "../../utils/recipeSearch";
import TagChip from "./TagChip";

import "./RecipeFilterSheet.scss";

interface RecipeFilterSheetProps {
    isOpen: boolean;
    filters: RecipeFilters;
    allTags: RecipeTag[];
    /** The recipes the sheet filters, used only to count what each "missing" option selects. */
    recipes: RecipeWithDetails[];
    onFiltersChange: (f: RecipeFilters) => void;
    onReset: () => void;
    /** Omit both to open the sheet without a "sort" section — there is no list behind it. */
    sort?: RecipeSort;
    onSortChange?: (s: RecipeSort) => void;
    onDismiss: () => void;
    sections?: readonly RecipeFilterSection[];
    heading?: string;
    primaryAction?: { label: string; onClick: () => void; isWorking?: boolean };
}

const SORT_FIELDS: { value: RecipeSort["by"]; label: string }[] = [
    { value: "name", label: "Name" },
    { value: "cookTime", label: "Cook time" },
    { value: "ingredientCount", label: "Ingredients" },
    { value: "dateAdded", label: "Date added" },
    { value: "updatedAt", label: "Last edited" },
];

const TIME_PRESETS = [15, 30, 60] as const;

/** A trailing count on a chip or segment: how many recipes that option alone selects. */
const OptionCount: React.FC<{ count?: number }> = ({ count }) =>
    count === undefined ? null : <span className="recipe-filter-sheet__count">{count}</span>;

type SegmentOption<T extends string> = { value: T; label: string; count?: number };

/**
 * One row of a mutually exclusive choice (Any / Has / Missing): the tag any/all switch's
 * pressed-lilac track, stretched to fill the row.
 */
const SegmentedFilter = <T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: T;
    options: SegmentOption<T>[];
    onChange: (value: T) => void;
}): React.ReactElement => (
    <div className="recipe-filter-sheet__segment-row">
        <span className="recipe-filter-sheet__segment-label">{label}</span>
        <div className="recipe-filter-sheet__segment" role="group" aria-label={label}>
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    className="recipe-filter-sheet__mode-btn"
                    aria-pressed={value === o.value}
                    onClick={() => onChange(o.value)}
                >
                    {o.label}
                    <OptionCount count={o.count} />
                </button>
            ))}
        </div>
    </div>
);

const RecipeFilterSheet: React.FC<RecipeFilterSheetProps> = ({
    isOpen,
    filters,
    sort,
    allTags,
    recipes,
    onFiltersChange,
    onSortChange,
    onReset,
    onDismiss,
    sections = ALL_FILTER_SECTIONS,
    heading,
    primaryAction,
}) => {
    const setTagMode = (m: "any" | "all") => onFiltersChange({ ...filters, tagMode: m });
    // "Untagged" and specific tags select disjoint sets, as do "Unknown" and a max time, so
    // turning one on turns the other off rather than combining them into an empty result.
    const toggleTag = (id: string) => {
        const next = new Set(filters.tagIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onFiltersChange({ ...filters, tagIds: next, untagged: false });
    };
    const toggleUntagged = () =>
        onFiltersChange({ ...filters, untagged: !filters.untagged, tagIds: new Set() });
    const setMaxTime = (v: number | null) =>
        onFiltersChange({
            ...filters,
            maxCookingTimeMinutes: v,
            cookTimeUnknown: v === null ? filters.cookTimeUnknown : false,
        });
    const toggleUnknownTime = () =>
        onFiltersChange({
            ...filters,
            cookTimeUnknown: !filters.cookTimeUnknown,
            maxCookingTimeMinutes: null,
        });
    const set = <K extends keyof RecipeFilters>(key: K, value: RecipeFilters[K]) =>
        onFiltersChange({ ...filters, [key]: value });
    const gaps = useMemo(() => countRecipeGaps(recipes), [recipes]);
    const effectiveSort = sort ?? DEFAULT_SORT;
    const setSortBy = (by: RecipeSort["by"]) => onSortChange?.({ ...effectiveSort, by });
    const toggleDir = () =>
        onSortChange?.({ ...effectiveSort, dir: effectiveSort.dir === "asc" ? "desc" : "asc" });

    const shows = (section: RecipeFilterSection) =>
        sections.includes(section) && (section !== "sort" || !!onSortChange);

    return (
        // A sheet modal's wrapper is full-height and anchored to the bottom, with the
        // breakpoint applied as translateY(8%) — so its last 8%, the footer included, sits
        // below the screen edge. `expandToScroll={false}` is what makes Ionic cap the inner
        // .ion-page at the breakpoint height and pin ion-footer to the *visible* bottom,
        // and it only finds that page box if we render an explicit IonPage.
        <IonModal
            isOpen={isOpen}
            onDidDismiss={onDismiss}
            breakpoints={[0, 0.92]}
            initialBreakpoint={0.92}
            expandToScroll={false}
            handle
        >
            <IonPage>
                <IonContent
                    className={`recipe-filter-sheet${primaryAction ? " recipe-filter-sheet--with-primary" : ""}`}
                >
                    {heading && <div className="recipe-filter-sheet__heading">{heading}</div>}

                    {/* ── Sort ──────────────────────────────────────────────────── */}
                    {shows("sort") && (
                        <div className="recipe-filter-sheet__section">
                            <p className="form-field__label recipe-filter-sheet__section-label">
                                Sort
                            </p>
                            <div className="recipe-filter-sheet__sort-row">
                                <div className="recipe-filter-sheet__sort-chips">
                                    {SORT_FIELDS.map((f) => (
                                        <button
                                            key={f.value}
                                            type="button"
                                            className={`preset-chip${effectiveSort.by === f.value ? " preset-chip--active" : ""}`}
                                            onClick={() => setSortBy(f.value)}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    className="preset-chip preset-chip--accent"
                                    onClick={toggleDir}
                                    aria-label={
                                        effectiveSort.dir === "asc"
                                            ? "Ascending, tap to reverse"
                                            : "Descending, tap to reverse"
                                    }
                                >
                                    {effectiveSort.dir === "asc" ? "↑ Asc" : "↓ Desc"}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* ── Cook time ─────────────────────────────────────────────── */}
                    {shows("time") && (
                        <div className="recipe-filter-sheet__section">
                            <p className="form-field__label recipe-filter-sheet__section-label">
                                Max cook time
                            </p>
                            <div className="recipe-filter-sheet__time-section">
                                <div className="recipe-filter-sheet__time-presets">
                                    {TIME_PRESETS.map((t) => (
                                        <button
                                            key={t}
                                            type="button"
                                            className={`preset-chip${filters.maxCookingTimeMinutes === t ? " preset-chip--active" : ""}`}
                                            onClick={() =>
                                                setMaxTime(
                                                    filters.maxCookingTimeMinutes === t ? null : t
                                                )
                                            }
                                        >
                                            ≤{t}m
                                        </button>
                                    ))}
                                    {shows("timeUnknown") && (
                                        <button
                                            type="button"
                                            className="preset-chip"
                                            aria-pressed={filters.cookTimeUnknown}
                                            onClick={toggleUnknownTime}
                                        >
                                            Unknown
                                            <OptionCount count={gaps.cookTimeUnknown} />
                                        </button>
                                    )}
                                    {(filters.maxCookingTimeMinutes !== null ||
                                        filters.cookTimeUnknown) && (
                                        <button
                                            type="button"
                                            className="recipe-filter-sheet__time-clear"
                                            onClick={() =>
                                                onFiltersChange({
                                                    ...filters,
                                                    maxCookingTimeMinutes: null,
                                                    cookTimeUnknown: false,
                                                })
                                            }
                                        >
                                            Any
                                        </button>
                                    )}
                                </div>
                                <label className="recipe-filter-sheet__time-custom-row">
                                    <span className="recipe-filter-sheet__time-label">
                                        Custom max
                                    </span>
                                    <span className="recipe-filter-sheet__time-input-wrap">
                                        <input
                                            type="number"
                                            className="recipe-filter-sheet__time-input"
                                            value={filters.maxCookingTimeMinutes ?? ""}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                const parsed = raw.trim()
                                                    ? parseInt(raw, 10)
                                                    : null;
                                                const val =
                                                    parsed !== null && !Number.isNaN(parsed)
                                                        ? Math.max(1, parsed)
                                                        : null;
                                                setMaxTime(val);
                                            }}
                                            placeholder="—"
                                            min={1}
                                        />
                                        <span className="recipe-filter-sheet__time-unit">min</span>
                                    </span>
                                </label>
                            </div>
                        </div>
                    )}

                    {/* ── Tags ──────────────────────────────────────────────────── */}
                    {shows("tags") && (
                        <div className="recipe-filter-sheet__section">
                            <div className="recipe-filter-sheet__tags-header">
                                <p className="form-field__label recipe-filter-sheet__section-label">
                                    {/* With the any/all control hidden the mode is fixed, so
                                        say which one is in force rather than leaving it implied. */}
                                    {shows("tagMode") ? "Tags" : `Tags · match ${filters.tagMode}`}
                                </p>
                                {allTags.length > 0 && shows("tagMode") && (
                                    <div
                                        className="recipe-filter-sheet__tag-mode"
                                        role="group"
                                        aria-label="Tag match mode"
                                    >
                                        <button
                                            type="button"
                                            className="recipe-filter-sheet__mode-btn"
                                            aria-pressed={filters.tagMode === "any"}
                                            onClick={() => setTagMode("any")}
                                        >
                                            Match any
                                        </button>
                                        <button
                                            type="button"
                                            className="recipe-filter-sheet__mode-btn"
                                            aria-pressed={filters.tagMode === "all"}
                                            onClick={() => setTagMode("all")}
                                        >
                                            Match all
                                        </button>
                                    </div>
                                )}
                            </div>
                            {allTags.length > 0 ? (
                                <div className="recipe-filter-sheet__tags">
                                    {shows("untagged") && (
                                        <button
                                            type="button"
                                            className="preset-chip recipe-filter-sheet__untagged"
                                            aria-pressed={filters.untagged}
                                            onClick={toggleUntagged}
                                        >
                                            Untagged
                                            <OptionCount count={gaps.untagged} />
                                        </button>
                                    )}
                                    {allTags.map((tag) => (
                                        <button
                                            key={tag.id}
                                            type="button"
                                            className="recipe-filter-sheet__tag-btn"
                                            aria-pressed={filters.tagIds.has(tag.id)}
                                            onClick={() => toggleTag(tag.id)}
                                        >
                                            <TagChip
                                                tag={tag}
                                                size="md"
                                                selected={
                                                    filters.tagIds.size > 0
                                                        ? filters.tagIds.has(tag.id)
                                                        : undefined
                                                }
                                            />
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <p className="recipe-filter-sheet__tags-empty">No tags yet.</p>
                            )}
                        </div>
                    )}

                    {/* ── Randomizer pool ───────────────────────────────────────── */}
                    {shows("pool") && (
                        <div className="recipe-filter-sheet__section">
                            <p className="form-field__label recipe-filter-sheet__section-label">
                                Randomizer
                            </p>
                            <div className="recipe-filter-sheet__segments">
                                <SegmentedFilter
                                    label="Pool"
                                    value={filters.pool}
                                    onChange={(v) => set("pool", v)}
                                    options={[
                                        { value: "any", label: "Any" },
                                        { value: "in", label: "In pool" },
                                        {
                                            value: "excluded",
                                            label: "Excluded",
                                            count: gaps.poolExcluded,
                                        },
                                    ]}
                                />
                            </div>
                        </div>
                    )}

                    {/* ── Completeness ──────────────────────────────────────────── */}
                    {(shows("steps") || shows("source") || shows("ingredients")) && (
                        <div className="recipe-filter-sheet__section">
                            <p className="form-field__label recipe-filter-sheet__section-label">
                                Details
                            </p>
                            <div className="recipe-filter-sheet__segments">
                                {shows("steps") && (
                                    <SegmentedFilter
                                        label="Instructions"
                                        value={filters.steps}
                                        onChange={(v) => set("steps", v)}
                                        options={[
                                            { value: "any", label: "Any" },
                                            { value: "yes", label: "Has" },
                                            {
                                                value: "no",
                                                label: "Missing",
                                                count: gaps.stepsMissing,
                                            },
                                        ]}
                                    />
                                )}
                                {shows("source") && (
                                    <SegmentedFilter
                                        label="Source"
                                        value={filters.source}
                                        onChange={(v) => set("source", v)}
                                        options={[
                                            { value: "any", label: "Any" },
                                            { value: "yes", label: "Has" },
                                            {
                                                value: "no",
                                                label: "Missing",
                                                count: gaps.sourceMissing,
                                            },
                                        ]}
                                    />
                                )}
                                {shows("ingredients") && (
                                    <SegmentedFilter
                                        label="Ingredients"
                                        value={filters.ingredients}
                                        onChange={(v) => set("ingredients", v)}
                                        options={[
                                            { value: "any", label: "Any" },
                                            { value: "yes", label: "Has" },
                                            {
                                                value: "none",
                                                label: "None",
                                                count: gaps.ingredientsNone,
                                            },
                                            {
                                                value: "unsure",
                                                label: "Unsure",
                                                count: gaps.ingredientsUnsure,
                                            },
                                        ]}
                                    />
                                )}
                            </div>
                        </div>
                    )}
                </IonContent>

                <IonFooter className="recipe-filter-sheet-footer">
                    <IonToolbar>
                        {/* One column, not two toolbar children: ion-toolbar lays its default
                        slot out as a single fixed-height row and clips anything stacked. */}
                        <div className="recipe-filter-sheet__footer-stack">
                            {primaryAction && (
                                <IonButton
                                    expand="block"
                                    className="recipe-filter-sheet__primary"
                                    onClick={primaryAction.onClick}
                                    disabled={primaryAction.isWorking}
                                >
                                    {primaryAction.isWorking ? (
                                        <IonSpinner name="dots" />
                                    ) : (
                                        primaryAction.label
                                    )}
                                </IonButton>
                            )}
                            <div className="recipe-filter-sheet__footer">
                                <IonButton fill="outline" color="medium" onClick={onReset}>
                                    Reset
                                </IonButton>
                                <IonButton onClick={onDismiss}>Done</IonButton>
                            </div>
                        </div>
                    </IonToolbar>
                </IonFooter>
            </IonPage>
        </IonModal>
    );
};

export default RecipeFilterSheet;
