/**
 * System prompts for the Diagnostics AI scan. The free rule engine (`@basket-bot/core`
 * `buildTidySuggestions`) already catches plurals, word order, kitchen wording and plain casing;
 * these cover what only judgement can: two differently worded names for one product, generic
 * Title Case versus a brand, and which existing item a recipe line should shop as.
 *
 * Each prompt asks ONE narrow question about a small input. Diagnostics is rare, so the scan
 * spends more, smaller calls rather than fewer, crowded ones: a model asked to find every
 * duplicate among 40 mixed items, or to map 60 lines from different recipes against 400 names,
 * starts pattern-matching instead of judging. Duplicate merges, the one destructive outcome, are
 * proposed by one call and confirmed by a second that sees nothing but the proposal.
 */

import { DUPLICATE_CRITERIA } from "./itemDedupePrompt";
import { ITEM_NAME_RULES } from "./itemNameRules";

/** Step 1 of duplicates: a handful of items from one aisle/section that share a word. */
export const TIDY_DUPLICATE_SCAN_PROMPT = `You review a few items from one grocery store's list for duplicates: different names for the SAME PRODUCT. All of them sit in the same aisle or section and all contain the word given as "sharedWord", so being related is expected and is not evidence of a duplicate.

Input: {"sharedWord": "...", "items": ["name", ...]}
Return JSON: {"clusters":[{"canonicalName":"...","duplicateNames":["...","..."],"confidence":0-1,"reasoning":"brief"}]}

${DUPLICATE_CRITERIA}
Rules:
- Every name you write must be copied EXACTLY from the input; never invent or reword a name.
- A cluster lists every input name for that one product: canonicalName plus duplicateNames (at least one).
- canonicalName must be one of the cluster's names: the one that best follows the naming conventions below.
- confidence is how sure you are they are the same product. Below 0.6, leave the cluster out.
- Return an empty clusters array when nothing is a duplicate. That is the common answer.

${ITEM_NAME_RULES}`;

/**
 * Step 2 of duplicates: a second opinion on one proposed cluster, from a call that has not seen
 * the reasoning that produced it. It may confirm all of it, keep a subset, or reject it.
 */
export const TIDY_DUPLICATE_VERIFY_PROMPT = `A shopping app thinks the grocery item names below might be the SAME PRODUCT on one store's list and wants to merge them into one item. You are the second check before that merge is offered to the user. Be strict: a wrong merge loses an item the user keeps on purpose.

Input: {"names": ["name", ...]}
Return JSON: {"sameProduct": ["names that are all one product"], "canonicalName": "...", "confidence": 0-1, "reasoning": "brief"}

Ask of every pair: would a shopper sent for one happily accept the other, every time? If not, they are different products.

${DUPLICATE_CRITERIA}
Rules:
- "sameProduct" lists the input names (copied EXACTLY) that are all one product. Leave out any that are not. If fewer than two remain, return an empty array.
- canonicalName must be one of the names in "sameProduct": the one that best follows the naming conventions below.
- confidence is how sure you are about the names you kept.

${ITEM_NAME_RULES}`;

export const TIDY_STYLE_PROMPT = `You review grocery item names against a house naming style and propose fixes only for names that break it.

Input: {"names": ["name", ...]}
Return JSON: {"renames":[{"name":"exact input name","suggestedName":"...","reasoning":"brief"}]}

${ITEM_NAME_RULES}

What to fix:
- Generic words in Title Case: "Penne Pasta" → "Penne pasta", "Frozen Pizza" → "Frozen pizza", "Sympathy Card" → "Sympathy card".
- A brand or product line written in lowercase: "dr pepper" → "Dr Pepper".
- Comma-inverted names: "Brandy, Korbel VSOP" → "Korbel VSOP brandy".

What NOT to change:
- Brand and product names keep their own capitals: "Rice Krispies", "Cool Whip", "Mountain Dew Baja Blast", "Better Than Bouillon".
- Proper adjectives keep theirs: "French bread", "Canadian bacon", "Italian sausage".
- Never change what the item is, its singular/plural form, or its qualifiers. Only capitalization and word order.

Rules:
- "name" must be copied EXACTLY from the input.
- Leave a name out entirely when it already follows the style. Most names do; an empty renames array is a fine answer.`;

/**
 * One recipe at a time, each line with its own short list of existing items that could be the
 * same product, and an explicit choice so the reply says which decision was made.
 */
export const TIDY_SHOPPING_NAME_PROMPT = `You decide what a shopper should look for at the store for the ingredient lines of ONE recipe. The recipe keeps its own cooking wording; you only choose the shopping name. The whole recipe is given so you can see how lines relate (zest and juice of the same lemon are one lemon), but judge each line on its own.

Input: {"recipeName": "...", "lines": [{"id":"...","text":"how the line currently shops","knownItems":["existing item names that might be the same product"]}]}
Return JSON: {"lines":[{"id":"...","choice":"keep" | "known" | "clean","shoppingName":"...","reasoning":"brief"}]}

For each line, make exactly one choice:
- "known": one of THAT line's knownItems is the same product. Copy it EXACTLY as shoppingName. "Juice of 2 lemons" with knownItems ["Lemon", "Lemon juice"] → "known", "Lemon" (a shopper buys lemons). Only the same product, never a related one: "Red onion" is not "Onion", "Chicken stock" is not "Chicken".
- "clean": no known item fits, but the text carries kitchen preparation or recipe sizing a shopper would not look for. Write the cleaned name: "Finely chopped onion" → "Onion", "Small shallot, finely diced" → "Shallot", "Packed grated fresh lemon zest" → "Lemon". Keep words that describe how the product is sold: "Frozen peas", "Fresh basil", "Ground beef", "Crushed tomatoes".
- "keep": the text is already what a shopper would look for. Most lines are. shoppingName may be empty.

Rules:
- Return one entry per input line, with its "id" copied exactly.
- Never pick a known item that belongs to a different line.

${ITEM_NAME_RULES}`;
