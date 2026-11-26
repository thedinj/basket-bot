import pluralize from "pluralize";
import { normalizeItemName } from "./normalizeName.js";

/**
 * Store-item naming: the house style, the loose match key that lets every entry path find the
 * item a store already has, and the rule engine that proposes fixes for names that predate the
 * style.
 *
 * The style was chosen from production data (Nov 2026: 831 items across 8 stores), not taste:
 *  - Sentence case: 551 of 603 multi-word names already were.
 *  - Natural word order, qualifier first: "Fresh thyme" outnumbered "Thyme, fresh" 149 to 40
 *    items and 368 to 82 uses.
 *  - Plurality as people shop: "Shallots", "Eggs" and "Oranges" are plural, "Lemon", "Avocado"
 *    and "Onion" are singular. Forcing either would make the list read wrong, so matching
 *    ignores plurality instead of the style dictating it.
 *  - A qualifier stays when the product is sold that way ("Shredded carrots", "Ground beef",
 *    "Frozen peas"); kitchen steps ("chopped", "peeled", "thawed") never belong in a name.
 *  - Sizes, alternatives and recipe wording ("(14.5 oz each)", "Juice of 2 lemons") are not
 *    part of what is bought.
 */

/** The rules, in the words shown to people (Diagnostics screen) and to models (LLM prompts). */
export const ITEM_NAME_CONVENTIONS = [
    {
        rule: "Sentence case",
        detail: "Capitalize the first word only. Brands and proper nouns keep their capitals.",
        example: "Heavy whipping cream · Better Than Bouillon · San Marzano tomatoes",
    },
    {
        rule: "Qualifier first",
        detail: "Say it the way it is said aloud. No comma-inverted names.",
        example: "Fresh thyme, not Thyme, fresh",
    },
    {
        rule: "Plural as shopped",
        detail: "Use the form you would say at the store. Matching ignores plurals either way.",
        example: "Eggs · Shallots · Lemon · Avocado",
    },
    {
        rule: "Sold forms only",
        detail: "Keep a qualifier when the product is sold that way. Drop kitchen steps.",
        example: "Ground beef · Shredded carrots, not Chopped green pepper",
    },
    {
        rule: "No extra detail",
        detail: "Sizes, alternatives and recipe wording go in the list item's notes.",
        example: "Diced tomatoes, not Diced tomato (14.5 oz each)",
    },
] as const;

/** Uppercase the first character when it is a letter; leave everything else alone. */
const capitalizeFirst = (value: string): string =>
    value.length > 0 && /\p{L}/u.test(value[0])
        ? value[0].toLocaleUpperCase() + value.slice(1)
        : value;

const lowercaseFirst = (value: string): string =>
    value.length > 0 ? value[0].toLocaleLowerCase() + value.slice(1) : value;

const collapse = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * The form a brand-new store item is saved under.
 *
 * Trims, collapses whitespace, drops trailing punctuation, and fixes case only where the input
 * plainly carries no intent: all lowercase ("milk" → "Milk", what list parsers and quick typing
 * produce) or ALL CAPS ("MILK" → "Milk"). Anything with deliberate mixed case is left exactly as
 * typed, because that is how brands survive ("Better Than Bouillon", "Dr Pepper"). Never changes
 * `normalizeItemName` of the input, so formatting can never turn a lookup hit into a miss.
 */
export function formatItemName(name: string): string {
    const value = collapse(name).replace(/[\s.,;:]+$/u, "");
    if (!/\p{L}/u.test(value)) return value;

    if (value === value.toLocaleLowerCase()) {
        return capitalizeFirst(value);
    }

    // Short all-caps tokens are usually acronyms ("BBQ", "IPA"); only treat it as shouting
    // when there is enough of it to be a word.
    const letters = value.replace(/[^\p{L}]/gu, "");
    if (letters.length > 3 && value === value.toLocaleUpperCase()) {
        return capitalizeFirst(value.toLocaleLowerCase());
    }

    return value;
}

/** Filler that never distinguishes one product from another. */
const MATCH_STOPWORDS = new Set(["a", "an", "and", "of", "the"]);

/**
 * The loose identity of a name: lowercased, punctuation and apostrophes removed, filler words
 * dropped, every word singularized, and word order ignored. So "Lemons" = "Lemon",
 * "Thyme, fresh" = "Fresh thyme", "Boneless, skinless chicken breasts" = "Boneless skinless
 * chicken breast", "7-Up" = "7 Up".
 *
 * This is a *lookup* key, never a storage key: it is what `getOrCreateStoreItemByName` falls
 * back to after the exact `nameNorm`, and what Diagnostics groups duplicates by. Two stored items
 * may share it (that is a duplicate to review), which is why the exact match is always tried
 * first: a store that deliberately keeps "Apple" and "Apples" apart still gets the one it asked
 * for. `pluralize` mangles a few words ("molasses" → "molass"), but identically on both sides of
 * the comparison, so the key still matches.
 */
export function itemMatchKey(name: string): string {
    return normalizeItemName(name)
        .replace(/['’`]/g, "")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((token) => token.length > 0 && !MATCH_STOPWORDS.has(token))
        .map((token) => pluralize.singular(token))
        .sort()
        .join(" ");
}

/** Reasons a name was flagged. Shown to the user as short tags; kept in sync with `tidyReasonSchema`. */
export type ItemNameIssue = "word-order" | "kitchen-prep" | "extra-detail" | "casing";

export interface SuggestItemNameOptions {
    /**
     * `store` (default) judges an existing store item. `recipe` judges the shopping form of a
     * recipe line, where "shredded" and "small" are cooking detail rather than product identity.
     */
    context?: "store" | "recipe";
}

export interface ItemNameSuggestion {
    name: string;
    reasons: ItemNameIssue[];
}

/**
 * Steps done in the kitchen, never at the store. A leading run of these is dropped
 * ("Finely chopped onion" → "Onion"), and a comma tail made only of these is dropped
 * ("Large shrimp, peeled and deveined" → "Large shrimp").
 *
 * Deliberately excludes forms a product is *sold* in — sliced, diced, shredded, grated, ground,
 * crushed, crumbled, fresh, frozen, canned, dried — because "Shredded carrots" and "Crushed
 * tomatoes" are what is on the shelf.
 */
const KITCHEN_WORDS = new Set([
    "chopped",
    "minced",
    "peeled",
    "deveined",
    "finely",
    "roughly",
    "thinly",
    "coarsely",
    "freshly",
    "softened",
    "melted",
    "thawed",
    "beaten",
    "cubed",
    "trimmed",
    "snipped",
    "julienned",
    "halved",
    "quartered",
    "divided",
    "packed",
    "sifted",
    "rinsed",
    "drained",
    "seeded",
    "cored",
    "torn",
    "cut",
    "into",
    "removed",
    "discarded",
    "reserved",
    "stemmed",
    "separated",
]);

/** Adverbs of preparation: the word after one is a kitchen step too ("thinly sliced"). */
const PREP_ADVERBS = new Set(["finely", "thinly", "thickly", "roughly", "coarsely", "freshly"]);

/**
 * Forms that are a product on a store shelf ("Shredded carrots", "Sliced cheese") but a kitchen
 * step in a recipe line ("Cheddar cheese, shredded"). Only treated as kitchen wording in
 * `recipe` context, and there only in a comma tail or after a prep adverb.
 */
const RECIPE_ONLY_STEPS = new Set(["sliced", "diced", "grated", "shredded", "crushed", "cubed"]);

/** Recipe sizing that says how much to buy, not what: "Small onion" shops as "Onion". */
const RECIPE_SIZES = new Set(["small", "medium", "large"]);

/** Words that may accompany kitchen steps in a dropped comma tail ("to taste", "for serving"). */
const KITCHEN_FILLER = new Set([
    "and",
    "or",
    "to",
    "taste",
    "optional",
    "for",
    "serving",
    "garnish",
    "at",
    "room",
    "temperature",
    "plus",
    "more",
    "well",
    "lightly",
    "very",
]);

/** "Juice of 2 lemons" → "lemons": the part of the thing named is not what is bought. */
const PART_OF =
    /^(?:juice|zest|zest and juice|juice and zest)\s+of\s+(?:\d+\s+|an?\s+|one\s+)?(.+)$/i;

/** "Sprig of fresh thyme", "Can of diced tomatoes" → the thing itself. */
const MEASURE_OF =
    /^(?:\d+\s+)?(?:sprigs?|cloves?|pinch(?:es)?|dash(?:es)?|handfuls?|stalks?|pieces?|knobs?|heads?|bunch(?:es)?|cans?|jars?|packages?|bags?|boxes?|bottles?)\s+of\s+(.+)$/i;

const words = (value: string): string[] => value.split(" ").filter(Boolean);

/** Whether a name's first letter is capitalized only because it comes first. */
const isCapitalizedByPosition = (value: string): boolean => {
    const [first, ...rest] = words(value);
    if (!first) return false;
    const firstIsAcronym = first.length > 1 && first === first.toLocaleUpperCase();
    return !firstIsAcronym && rest.every((word) => word === word.toLocaleLowerCase());
};

/**
 * A rule-based fix for a name that breaks the house style, or null when it is fine.
 *
 * Only fixes what can be judged from the string alone. It never touches deliberate mixed case
 * (Title Case is far more often a brand than a mistake — "Rice Krispies", "Cool Whip"), which is
 * left to the AI style pass. Every suggestion is a *proposal* the user can edit or dismiss, so
 * the comma flip is allowed to be imperfect on brands ("Pepsi, Caffeine Free").
 */
export function suggestItemName(
    name: string,
    options: SuggestItemNameOptions = {}
): ItemNameSuggestion | null {
    const recipe = options.context === "recipe";
    const isKitchenWord = (word: string): boolean =>
        KITCHEN_WORDS.has(word) ||
        PREP_ADVERBS.has(word) ||
        (recipe && RECIPE_ONLY_STEPS.has(word));
    const original = collapse(name);
    let value = original;
    const reasons = new Set<ItemNameIssue>();

    // Parenthetical detail: sizes, alternatives, notes.
    if (/\([^)]*\)/.test(value)) {
        const stripped = collapse(value.replace(/\s*\([^)]*\)\s*/g, " "));
        if (stripped.length > 0) {
            value = stripped;
            reasons.add("extra-detail");
        }
    }

    const partOf = PART_OF.exec(value);
    if (partOf) {
        value = partOf[1];
        reasons.add("extra-detail");
    } else {
        const measureOf = MEASURE_OF.exec(value);
        if (measureOf) {
            value = measureOf[1];
            reasons.add("extra-detail");
        }
    }

    // A single comma: either a dropped kitchen tail, a joined adjective list, or an inversion.
    // Any kitchen step in a tail makes the whole tail cooking instructions ("peeled and
    // deveined", "cut into 1.5-inch pieces", "ends trimmed and diced"), as does a tail of
    // nothing but filler ("at room temperature", "to taste").
    const isKitchenTail = (tail: string): boolean => {
        const tailWords = words(tail.toLocaleLowerCase());
        return (
            tailWords.length > 0 &&
            (tailWords.some(isKitchenWord) || tailWords.every((word) => KITCHEN_FILLER.has(word)))
        );
    };

    // Peel kitchen tails off the end first, so "Skinless, boneless chicken thighs, cut into
    // 1.5-inch pieces" is down to one comma before word order is judged.
    const commaParts = value.split(",").map(collapse);
    while (commaParts.length > 1 && isKitchenTail(commaParts[commaParts.length - 1])) {
        commaParts.pop();
        reasons.add("kitchen-prep");
    }
    value = commaParts.join(", ");
    if (commaParts.length === 2) {
        const head = commaParts[0];
        const tail = commaParts[1];
        const tailWords = words(tail.toLocaleLowerCase());

        if (head.length > 0 && tail.length > 0) {
            if (!/\d/.test(tail)) {
                if (words(head).length === 1 && tailWords.length >= 3) {
                    // "Boneless, skinless chicken breast": a comma between adjectives.
                    value = `${head} ${tail}`;
                } else {
                    // "Thyme, fresh" → "Fresh thyme".
                    const movedHead = isCapitalizedByPosition(head) ? lowercaseFirst(head) : head;
                    value = `${capitalizeFirst(tail)} ${movedHead}`;
                }
                reasons.add("word-order");
            }
        }
    }

    // A leading run of kitchen steps. An adverb takes the word after it along ("Thinly sliced
    // red onion" → "Red onion"), and in a recipe so does a size ("Small onion" → "Onion").
    const leading = words(value);
    let skip = 0;
    while (skip < leading.length - 1) {
        const word = leading[skip].toLocaleLowerCase();
        if (PREP_ADVERBS.has(word) && skip < leading.length - 2) {
            skip += 2;
        } else if (KITCHEN_WORDS.has(word) || (recipe && RECIPE_SIZES.has(word))) {
            skip++;
        } else {
            break;
        }
    }
    if (skip > 0) {
        value = leading.slice(skip).join(" ");
        reasons.add("kitchen-prep");
    }

    const formatted = formatItemName(value);
    if (reasons.size > 0) {
        value = capitalizeFirst(formatted);
    } else if (formatted !== value) {
        value = formatted;
        reasons.add("casing");
    }

    if (value.length === 0 || value === original) return null;
    return { name: value, reasons: [...reasons] };
}
