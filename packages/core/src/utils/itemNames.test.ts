import { describe, expect, it } from "vitest";
import { formatItemName, itemMatchKey, suggestItemName } from "./itemNames";
import { normalizeItemName } from "./normalizeName";

/** Cases are real production names (Nov 2026 snapshot) unless noted. */

describe("formatItemName", () => {
    it("capitalizes an all-lowercase name", () => {
        expect(formatItemName("milk")).toBe("Milk");
        expect(formatItemName("ground beef")).toBe("Ground beef");
    });

    it("tames shouting but leaves short acronyms", () => {
        expect(formatItemName("MILK")).toBe("Milk");
        expect(formatItemName("BBQ")).toBe("BBQ");
    });

    it("leaves deliberate mixed case alone, because that is how brands survive", () => {
        for (const name of ["Better Than Bouillon", "Dr Pepper", "Rice Krispies", "iPhone case"]) {
            expect(formatItemName(name)).toBe(name);
        }
    });

    it("tidies whitespace and trailing punctuation", () => {
        expect(formatItemName("  Heavy   cream. ")).toBe("Heavy cream");
    });

    it("never changes the storage key, so formatting cannot turn a lookup hit into a miss", () => {
        for (const name of ["milk", "MILK", "  Heavy   cream ", "Dr Pepper", "7-up"]) {
            expect(normalizeItemName(formatItemName(name))).toBe(
                normalizeItemName(name).replace(/[\s.,;:]+$/u, "")
            );
        }
    });
});

describe("itemMatchKey", () => {
    const same = (a: string, b: string) => expect(itemMatchKey(a)).toBe(itemMatchKey(b));
    const different = (a: string, b: string) => expect(itemMatchKey(a)).not.toBe(itemMatchKey(b));

    it("ignores plurality — the production duplicate clusters", () => {
        same("Lemon", "Lemons");
        same("Tomato", "Tomatoes");
        same("Light bulbs", "Light bulb");
        same("Cherry tomatoes", "Cherry tomato");
        same("Boneless skinless chicken breasts", "Boneless, skinless chicken breast");
    });

    it("ignores word order and punctuation", () => {
        same("Thyme, fresh", "Fresh thyme");
        same("7-Up", "7 Up");
        same("Sweet and sour sauce", "Sweet & sour sauce");
        same("Rao's marinara sauce", "Raos marinara sauce");
    });

    it("keeps genuinely different products apart", () => {
        different("Red onion", "Onion");
        different("Ground beef", "Ground beef, 80/20 fat ratio");
        different("Whole milk", "Skim milk");
        different("Fresh mozzarella", "Shredded mozzarella");
    });
});

describe("suggestItemName", () => {
    const fix = (name: string) => suggestItemName(name)?.name ?? null;

    it("leaves conforming names alone", () => {
        for (const name of [
            "Milk",
            "Fresh thyme",
            "Shredded carrots",
            "Ground beef",
            "Diced tomatoes",
            "Better Than Bouillon",
            "Rice Krispies",
            "Penne Pasta", // Title Case is left to the AI pass: usually a brand.
        ]) {
            expect(fix(name)).toBeNull();
        }
    });

    it("flips comma-inverted names to qualifier-first", () => {
        expect(fix("Thyme, fresh")).toBe("Fresh thyme");
        expect(fix("Buttermilk, whole")).toBe("Whole buttermilk");
        expect(fix("Lettuce, red leaf")).toBe("Red leaf lettuce");
        expect(fix("Rice, long grain")).toBe("Long grain rice");
        expect(fix("Mozzarella cheese, shredded")).toBe("Shredded mozzarella cheese");
        expect(suggestItemName("Thyme, fresh")?.reasons).toEqual(["word-order"]);
    });

    it("keeps a multi-word proper name's capitals when it moves", () => {
        expect(fix("Popcorn, Old Vienna")).toBe("Old Vienna popcorn");
        expect(fix("Better Than Bouillon, beef")).toBe("Beef Better Than Bouillon");
    });

    it("joins a comma between adjectives instead of flipping", () => {
        expect(fix("Boneless, skinless chicken breast")).toBe("Boneless skinless chicken breast");
    });

    it("drops kitchen steps but keeps sold forms", () => {
        expect(fix("Chopped green pepper")).toBe("Green pepper");
        expect(fix("Finely chopped pickled gherkins")).toBe("Pickled gherkins");
        expect(fix("Large shrimp, peeled and deveined")).toBe("Large shrimp");
        expect(fix("Small onion, finely minced")).toBe("Small onion");
        expect(fix("Snipped fresh parsley")).toBe("Fresh parsley");
        expect(fix("Shredded mozzarella")).toBeNull();
    });

    it("drops an adverb with the step it modifies", () => {
        expect(fix("Thinly sliced red onion")).toBe("Red onion");
        expect(fix("Roughly chopped dill")).toBe("Dill");
    });

    it("drops recipe instructions in a comma tail", () => {
        expect(fix("Medium carrot, peeled and diced")).toBe("Medium carrot");
        expect(fix("Skinless, boneless chicken thighs, cut into 1.5-inch pieces")).toBe(
            "Skinless boneless chicken thighs"
        );
        expect(fix("Top sirloin steak, thinly sliced into strip")).toBe("Top sirloin steak");
        expect(fix("Unsalted butter, at room temperature")).toBe("Unsalted butter");
    });

    it("treats sold forms and sizes as cooking detail only in recipe context", () => {
        const recipe = (name: string) => suggestItemName(name, { context: "recipe" })?.name ?? null;
        expect(fix("Sharp cheddar cheese, shredded")).toBe("Shredded sharp cheddar cheese");
        expect(recipe("Sharp cheddar cheese, shredded")).toBe("Sharp cheddar cheese");
        expect(fix("Small onion, finely minced")).toBe("Small onion");
        expect(recipe("Small onion, finely minced")).toBe("Onion");
        expect(recipe("Diced tomatoes")).toBeNull();
    });

    it("strips sizes, alternatives and recipe wording", () => {
        expect(fix("Diced tomato (14.5 oz each)")).toBe("Diced tomato");
        expect(fix("Hot sauce (Frank's or Cholula)")).toBe("Hot sauce");
        expect(fix("Juice of 2 lemons")).toBe("Lemons");
        expect(fix("Sprig of fresh thyme")).toBe("Fresh thyme");
        expect(fix("Can of diced tomatoes and chilis")).toBe("Diced tomatoes and chilis");
    });

    it("does not flip a tail that carries a number", () => {
        expect(fix("Ground beef, 80/20 fat ratio")).toBeNull();
    });

    it("fixes plain casing problems", () => {
        expect(suggestItemName("milk")).toEqual({ name: "Milk", reasons: ["casing"] });
        expect(fix("PAPER TOWELS")).toBe("Paper towels");
    });
});
