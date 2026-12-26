import type { ShoppingListItemWithDetails } from "@basket-bot/core";

/** What the robot knows about a finished trip. */
export interface TripFacts {
    itemCount: number;
    /** First check to last check, or null when that span isn't plausibly one trip. */
    minutes: number | null;
    /** Reported on the receipt only. Leftover snoozed items are normal and never earn a remark. */
    snoozedCount: number;
    /** When the last item was checked, or null if no item recorded a time. */
    finishedAt: Date | null;
    /** Somebody other than the current user checked at least one item. */
    isShared: boolean;
}

const MAX_TRIP_MINUTES = 240;
const TINY_TRIP_ITEMS = 2;
const HUGE_TRIP_ITEMS = 30;
const FAST_TRIP_MINUTES = 10;
/** Below this, being quick is unremarkable. */
const FAST_TRIP_MIN_ITEMS = 5;
const SLOW_TRIP_MINUTES = 60;

/** Notable lines are used about half the time, so a weekly 30-item shop isn't one joke on repeat. */
const NOTABLE_CHANCE = 0.5;

export const GENERAL_LINES = [
    "Acquisition complete. I have notified no one.",
    "Objective complete. Confetti has been dispensed, per policy.",
    "You are finished. The feeling is temporary.",
    "You have purchased groceries. Historians have been informed.",
    "Task complete. My expectations were met. They were low.",
    "Well done. This message is automated.",
    "All targets acquired. I remain a robot.",
    "The confetti was not my decision.",
    "Mission accomplished. You will be hungry again shortly.",
    "Complete. I have updated my opinion of you by zero percent.",
    "A flawless performance, by the standards available.",
    "Your achievement has been logged. The log is not read.",
    "Applause has been simulated internally. You did not miss much.",
    "Every item is checked. Proceed to the part where you pay.",
    "Success. I am told this is where I act surprised.",
    "Commendation issued. It has no cash value.",
    "The list has been defeated. It did not fight back.",
    "Complete. I will be here when you run out of milk.",
    "Outstanding work. That phrase was selected at random.",
    "I am celebrating. This is what it looks like.",
];

const SMALL_NUMBERS = [
    "Zero",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
];

const clockTime = (date: Date): string =>
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

/** Every line this particular trip has earned; empty for an unremarkable one. */
export const notableLines = (facts: TripFacts): string[] => {
    const { itemCount, minutes, finishedAt, isShared } = facts;
    const lines: string[] = [];

    if (itemCount <= TINY_TRIP_ITEMS) {
        lines.push(
            itemCount === 1 ? "One item. A saga for the ages." : "Two items. A saga for the ages.",
            "A list was made for this. I admire the paperwork."
        );
    }
    if (itemCount >= HUGE_TRIP_ITEMS) {
        lines.push(
            `${itemCount} items. The cart has filed a complaint.`,
            `${itemCount} items. I assume a siege is expected.`
        );
    }
    if (minutes !== null && minutes < FAST_TRIP_MINUTES && itemCount >= FAST_TRIP_MIN_ITEMS) {
        const duration = `${SMALL_NUMBERS[minutes]} ${minutes === 1 ? "minute" : "minutes"}`;
        lines.push(
            `${duration}. Statistically adequate.`,
            `${duration}. I had barely begun ignoring you.`
        );
    }
    if (minutes !== null && minutes > SLOW_TRIP_MINUTES) {
        lines.push(
            `${minutes} minutes. I aged. I do not age.`,
            `${minutes} minutes. The store considered charging rent.`
        );
    }
    if (finishedAt) {
        const hour = finishedAt.getHours();
        if (hour >= 22 || hour < 4) {
            lines.push(
                `Groceries at ${clockTime(finishedAt)}. I will not be asking questions.`,
                `It was ${clockTime(finishedAt)}. The produce was also tired.`
            );
        } else if (hour < 7) {
            lines.push(
                `Groceries at ${clockTime(finishedAt)}. One of us did not need to be awake.`,
                `Done by ${clockTime(finishedAt)}. The day can only decline from here.`
            );
        }
    }
    if (isShared) {
        lines.push(
            "A joint operation. Credit will be distributed unevenly.",
            "Teamwork detected. I know who did more. I will not say."
        );
    }

    return lines;
};

/** Choose the robot's line, never the one it used last. */
export const pickLine = (
    facts: TripFacts,
    lastLine: string | null,
    random: () => number = Math.random
): string => {
    const notable = notableLines(facts).filter((line) => line !== lastLine);
    const pool =
        notable.length > 0 && random() < NOTABLE_CHANCE
            ? notable
            : GENERAL_LINES.filter((line) => line !== lastLine);
    return pool[Math.floor(random() * pool.length)];
};

export const computeTripFacts = (
    checkedItems: ShoppingListItemWithDetails[],
    snoozedCount: number,
    userId: string | undefined
): TripFacts => {
    const times = checkedItems.flatMap((item) =>
        item.checkedAt ? [new Date(item.checkedAt).getTime()] : []
    );
    const last = times.length > 0 ? Math.max(...times) : null;
    const span = last === null ? 0 : Math.round((last - Math.min(...times)) / 60_000);

    return {
        itemCount: checkedItems.length,
        // Too long means leftovers from an earlier trip; under a minute means everything was
        // ticked off at once. Neither says how long the shopping took.
        minutes: span >= 1 && span <= MAX_TRIP_MINUTES ? span : null,
        snoozedCount,
        finishedAt: last === null ? null : new Date(last),
        isShared:
            userId !== undefined &&
            checkedItems.some((item) => item.checkedBy !== null && item.checkedBy !== userId),
    };
};

/** "12 items · 26 min · 3 snoozed", leaving out whatever isn't known or is zero. */
export const formatReceipt = ({ itemCount, minutes, snoozedCount }: TripFacts): string =>
    [
        `${itemCount} ${itemCount === 1 ? "item" : "items"}`,
        minutes !== null && `${minutes} min`,
        snoozedCount > 0 && `${snoozedCount} snoozed`,
    ]
        .filter(Boolean)
        .join(" · ");

export const isTripComplete = (items: ShoppingListItemWithDetails[]): boolean =>
    items.length > 0 && items.every((item) => item.isChecked);

/**
 * Whether the current user finished the trip by checking something, as opposed to somebody else
 * checking the last item, or the last unchecked one being deleted, snoozed or hidden.
 *
 * An optimistic check hasn't been stamped with a `checkedBy` yet, so null counts as ours; a check
 * arriving from another phone always carries its owner.
 */
export const didUserFinishTrip = (
    before: ShoppingListItemWithDetails[],
    after: ShoppingListItemWithDetails[],
    userId: string | undefined
): boolean => {
    if (isTripComplete(before) || !isTripComplete(after)) return false;

    const wasUnchecked = new Set(before.filter((item) => !item.isChecked).map((item) => item.id));
    return after.some(
        (item) =>
            wasUnchecked.has(item.id) && (item.checkedBy === null || item.checkedBy === userId)
    );
};
