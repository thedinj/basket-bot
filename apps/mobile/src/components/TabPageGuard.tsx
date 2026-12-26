import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { clientErrorLog } from "../lib/clientErrorLog";
import {
    describeTabPages,
    getTabPageElements,
    readTabPage,
    repairTabPages,
} from "../utils/tabPageVisibility";

/** Long enough for Ionic to finish hiding the outgoing page, short enough not to be noticed. */
const SETTLE_MS = 100;

/**
 * Keeps the visible tab page matching the URL when Ionic's outlet loses track of it (see
 * `utils/tabPageVisibility.ts` for how that happens). Mounted inside `IonTabs`' parent; renders
 * nothing.
 *
 * Checks after every URL change and after every transition the outlet completes. The second
 * matters because a slow transition can finish after the URL check and undo it. It is a layout
 * effect because those re-run when a Suspense boundary re-shows the tree, which leaves every page
 * invisible without any navigation to trigger a check.
 */
const TabPageGuard: React.FC = () => {
    const { pathname } = useLocation();

    useLayoutEffect(() => {
        let timer: number | undefined;

        const check = () => {
            const path = window.location.pathname;
            const before = describeTabPages(getTabPageElements().map(readTabPage));
            if (!repairTabPages(path)) return;
            void clientErrorLog.record({
                operation: "tab-nav-repaired",
                message: `url=${path} | pages=${before}`,
            });
        };
        const schedule = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(check, SETTLE_MS);
        };

        const outlet = document.getElementById("main-content");
        outlet?.addEventListener("ionNavDidChange", schedule);
        schedule();

        return () => {
            window.clearTimeout(timer);
            outlet?.removeEventListener("ionNavDidChange", schedule);
        };
    }, [pathname]);

    return null;
};

export default TabPageGuard;
