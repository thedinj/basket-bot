import { pickLine, type TripFacts } from "./tripRules";

const LAST_LINE_KEY = "trip-debrief-last-line";

interface TripRecord {
    itemIds: Set<string>;
    line: string;
    celebrated: boolean;
}

/**
 * The latest finished trip per store, for this session. Module-level so that leaving the store
 * and coming back, or unchecking and rechecking an item, shows the same line without a replay.
 */
const trips = new Map<string, TripRecord>();

const readLastLine = (): string | null => {
    try {
        return localStorage.getItem(LAST_LINE_KEY);
    } catch {
        return null;
    }
};

const writeLastLine = (line: string): void => {
    try {
        localStorage.setItem(LAST_LINE_KEY, line);
    } catch {
        // Only costs us a possible repeat.
    }
};

/** The record for this trip. A new trip begins when an item appears that the last one lacked. */
export const recallTrip = (storeId: string, itemIds: string[], facts: TripFacts): TripRecord => {
    const known = trips.get(storeId);
    if (known && itemIds.every((id) => known.itemIds.has(id))) return known;

    const line = pickLine(facts, readLastLine());
    writeLastLine(line);
    const record: TripRecord = { itemIds: new Set(itemIds), line, celebrated: false };
    trips.set(storeId, record);
    return record;
};

export const markCelebrated = (storeId: string): void => {
    const record = trips.get(storeId);
    if (record) record.celebrated = true;
};
