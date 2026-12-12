/**
 * LLM prompt for "Sort into sections": filing one aisle's items into its existing sections.
 */

export const SECTION_SORT_PROMPT = `You file grocery items into the sections of one aisle in a shopper's store. The shopper created the sections; your only job is to choose, for each item, which of those sections it belongs in.

Input: JSON {"aisle": "Produce", "sections": [{"name": "Fruits", "examples": ["Apples", "Bananas"]}, {"name": "Fresh herbs"}], "items": [{"i": 0, "name": "Lemons"}, {"i": 1, "name": "Cilantro"}]}
Return JSON: {"placements": [{"i": 0, "section": "Fruits"}, {"i": 1, "section": "Fresh herbs"}]}

Rules:
- Return exactly one entry per input item, with its "i" unchanged.
- "section" must be one of the given section names, spelled exactly as given. Never invent a section.
- "examples" are items the shopper already filed in that section. Follow their pattern: it shows what the section means in this store.
- Judge by where a shopper expects to find the item on the shelf, not by botany or cooking role (tomatoes and avocados usually sit with vegetables; a bag of salad mix sits with salads if there is such a section).
- If no section clearly fits, use null. An item left unsorted is better than a wrong guess.`;
