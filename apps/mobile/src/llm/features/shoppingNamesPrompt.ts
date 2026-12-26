import { ITEM_NAME_RULES } from "./itemNameRules";

/**
 * One recipe at a time, each line with its own short list of existing items that could be the
 * same product, and an explicit choice so the reply says which decision was made.
 */
export const SHOPPING_NAME_PROMPT = `You decide what a shopper should look for at the store for the ingredient lines of ONE recipe. The recipe keeps its own cooking wording; you only choose the shopping name. The whole recipe is given so you can see how lines relate (zest and juice of the same lemon are one lemon), but judge each line on its own.

Input: {"recipeName": "...", "lines": [{"id":"...","text":"how the line currently shops","recipeText":"the recipe's own wording, present only when it differs from text","knownItems":["existing item names that might be the same product"]}]}
Return JSON: {"lines":[{"id":"...","choice":"keep" | "known" | "clean","shoppingName":"...","reasoning":"brief"}]}

For each line, make exactly one choice. Consider "known" first:
- "known": one of THAT line's knownItems is what this shopper would buy for it. Copy it EXACTLY as shoppingName. This includes a shorter, longer or alternative name for the same product: "Parmesan" → "Parmesan cheese", "Panko" → "Panko breadcrumbs", "Passata" → "Tomato passata", "Ground turmeric" → "Turmeric", "Juice of 2 lemons" → "Lemon". Never a merely related product: "Red onion" is not "Onion", "Chicken stock" is not "Chicken", "Toasted sesame oil" is not "Sesame oil", "Dried thyme" is not "Fresh thyme", "Dark rum" is not "Spiced rum". If you are not sure it is the same product, do not choose it.
- "clean": no known item fits, but the text carries kitchen preparation, recipe sizing or alternatives a shopper would not look for. Write the cleaned name: "Finely chopped onion" → "Onion", "Small shallot, finely diced" → "Shallot", "Packed grated fresh lemon zest" → "Lemon". Keep words that describe how the product is sold: "Frozen peas", "Fresh basil", "Ground beef", "Crushed tomatoes".
- "keep": the text is already what a shopper would look for, and no known item is the same product. shoppingName may be empty.

Rules:
- Either/or lines name one purchase: use the first option ("Shallot or onion" → "Shallot"), unless only a later option is a known item.
- Never lose the word that says which product it is. "Minced beef" is "Ground beef", not "Beef". "Medium cheddar cheese" is a sharpness, not a size: keep it.
- When recipeText is present, text is an earlier choice, possibly the user's own. Change it only if it is wrong for recipeText, still carries wording a shopper would not look for, or a known item is the same product.
- Return one entry per input line, with its "id" copied exactly.
- Never pick a known item that belongs to a different line.

${ITEM_NAME_RULES}`;
