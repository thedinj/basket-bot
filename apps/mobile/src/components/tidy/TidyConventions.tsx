import { ITEM_NAME_CONVENTIONS } from "@basket-bot/core";
import React from "react";

type TidyConventionsProps = {
    /** Held by the screen, so switching tabs doesn't re-expand a panel the user closed. */
    isOpen: boolean;
    onToggle: () => void;
};

/**
 * The naming conventions, spelled out. Rendered from `ITEM_NAME_CONVENTIONS` in
 * `@basket-bot/core`, the same list the rule engine and every naming prompt are built on, so
 * what this screen tells people is what the suggestions actually do.
 */
export const TidyConventions: React.FC<TidyConventionsProps> = ({ isOpen, onToggle }) => {
    return (
        <section className="tidy-conventions" aria-labelledby="tidy-conventions-label">
            <div className="tidy-conventions__header">
                <h2 id="tidy-conventions-label" className="ruled-label tidy-conventions__label">
                    Naming conventions
                </h2>
                <button
                    type="button"
                    className="form-field__action"
                    aria-expanded={isOpen}
                    aria-controls="tidy-conventions-list"
                    onClick={onToggle}
                >
                    {isOpen ? "Hide" : "Show"}
                </button>
            </div>
            {isOpen && (
                <dl id="tidy-conventions-list" className="tidy-conventions__list">
                    {ITEM_NAME_CONVENTIONS.map((convention) => (
                        <div key={convention.rule} className="tidy-conventions__row">
                            <dt className="tidy-conventions__rule">{convention.rule}</dt>
                            <dd className="tidy-conventions__detail">
                                {convention.detail}
                                <span className="tidy-conventions__example">
                                    {convention.example}
                                </span>
                            </dd>
                        </div>
                    ))}
                </dl>
            )}
        </section>
    );
};
