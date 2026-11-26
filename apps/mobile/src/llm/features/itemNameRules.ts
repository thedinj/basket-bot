import { ITEM_NAME_CONVENTIONS } from "@basket-bot/core";

/**
 * The house naming conventions, as prompt text. Built from `ITEM_NAME_CONVENTIONS` in
 * `@basket-bot/core` — the same list the Diagnostics screen shows — so every prompt that
 * produces an item or shopping name (bulk import, recipe shopping map, the Diagnostics scans)
 * follows the rules the user can read, and changing a rule changes all of them at once.
 */
export const ITEM_NAME_RULES = `Item naming conventions (follow exactly):
${ITEM_NAME_CONVENTIONS.map((c) => `- ${c.rule}: ${c.detail} e.g. ${c.example}`).join("\n")}`;
