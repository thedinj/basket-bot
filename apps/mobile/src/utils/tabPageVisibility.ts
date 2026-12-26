/**
 * Which tab page the outlet should be showing, and what to change when it isn't.
 *
 * Ionic decides what to hide from its own record of which element belongs to which route, and
 * that record can be wrong in two ways (both reproduced against @ionic/react-router 8.7):
 *  - A tap that reverses a transition still in flight (A → B → A) is dropped, so the URL says
 *    A while B stays on screen. The next tab then hides A and leaves B covering it.
 *  - A Suspense boundary above the pages hiding and re-showing them makes every `IonPage`
 *    register again, all against the *current* route, so each later tap hides the wrong page.
 *
 * Each tab page therefore names its own route in `data-tab-page`, which neither fault can
 * disturb, and `TabPageGuard` compares that with the URL once a navigation settles.
 */

export interface TabPageState {
    /** The page's `data-tab-page`: the href of the tab it belongs to. */
    href: string | null;
    hidden: boolean;
    invisible: boolean;
}

export type TabPageFix = "show" | "hide" | null;

/**
 * One entry per page, in order. All null when the outlet is already right, or when the page for
 * `pathname` isn't mounted: hiding the others then would leave nothing on screen.
 */
export const planTabPageFixes = (
    pages: readonly TabPageState[],
    pathname: string
): TabPageFix[] => {
    if (!pages.some((page) => page.href === pathname)) return pages.map(() => null);
    return pages.map((page) => {
        if (page.href === pathname) return page.hidden || page.invisible ? "show" : null;
        return page.href !== null && !page.hidden ? "hide" : null;
    });
};

export const getTabPageElements = (): Element[] => [
    ...document.querySelectorAll("#main-content > .ion-page"),
];

export const readTabPage = (el: Element): TabPageState => ({
    href: el.getAttribute("data-tab-page"),
    hidden: el.classList.contains("ion-page-hidden"),
    invisible: el.classList.contains("ion-page-invisible"),
});

/** e.g. `/shoppinglist[VISIBLE] /recipes[hidden]`, for the on-device debug log. */
export const describeTabPages = (pages: readonly TabPageState[]): string =>
    pages
        .map(
            ({ href, hidden, invisible }) =>
                `${href ?? "?"}${hidden ? "[hidden]" : "[VISIBLE]"}${invisible ? "[invisible]" : ""}`
        )
        .join(" ") || "none";

/** Makes the outlet show exactly the page for `pathname`. Returns whether anything was wrong. */
export const repairTabPages = (pathname: string): boolean => {
    const elements = getTabPageElements();
    const fixes = planTabPageFixes(elements.map(readTabPage), pathname);
    fixes.forEach((fix, i) => {
        const el = elements[i];
        if (fix === "show") {
            el.classList.remove("ion-page-hidden", "ion-page-invisible");
            el.removeAttribute("aria-hidden");
        } else if (fix === "hide") {
            el.classList.add("ion-page-hidden");
            el.setAttribute("aria-hidden", "true");
        }
    });
    return fixes.some((fix) => fix !== null);
};
