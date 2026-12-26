import { LLMModalProvider } from "@/llm/shared";
import { IonIcon, IonLabel, IonRouterOutlet, IonTabBar, IonTabButton, IonTabs } from "@ionic/react";
import { Suspense, useEffect, useRef } from "react";
import { Route } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { usePreloadCoreData } from "../db/hooks";
import { APP_TABS } from "../hooks/appTabs";
import { useTabNavWatchdog } from "../hooks/useTabNavWatchdog";
import { HouseholdProvider } from "../households/HouseholdProvider";
import Plans from "../pages/Plans";
import Recipes from "../pages/Recipes";
import ShoppingList from "../pages/ShoppingList";
import { AppHeaderProvider } from "./layout/AppHeaderProvider";
import { AppMenu } from "./layout/AppMenu";
import ShieldProvider from "./shield/ShieldProvider";
import TabPageGuard from "./TabPageGuard";

/**
 * Main app component with authenticated routes and tabs
 * Only rendered when user is authenticated
 */
const Main: React.FC = () => {
    const { isAuthReady } = useAuth();
    const { prefetchCoreData } = usePreloadCoreData();
    const hasPrefetched = useRef(false);

    // Records to the on-device debug log when a tab tap fails to navigate, so the
    // intermittent "stuck on a tab" report can be diagnosed from the phone instead of
    // inferred. App menu → About → tap the build row 7×.
    useTabNavWatchdog();

    // Preload static/core data on app initialization
    // Wait for auth to be fully ready (tokens validated and refreshed if needed)
    useEffect(() => {
        if (isAuthReady && !hasPrefetched.current) {
            hasPrefetched.current = true;
            prefetchCoreData().catch((error: unknown) => {
                // Prefetch errors are non-critical - data will be fetched when actually needed
                console.warn("[Main] Prefetch failed, will fetch on demand:", error);
            });
        }
    }, [isAuthReady, prefetchCoreData]);

    const tabs = APP_TABS;

    // Add body class when tab bar is present for conditional FAB positioning
    useEffect(() => {
        if (tabs.length > 1) {
            document.body.classList.add("has-tabs");
        } else {
            document.body.classList.remove("has-tabs");
        }

        return () => {
            document.body.classList.remove("has-tabs");
        };
    }, [tabs.length]);

    return (
        <HouseholdProvider>
            <ShieldProvider>
                <LLMModalProvider>
                    <AppHeaderProvider>
                        {/* Own boundary: the menu's modals read preferences and API keys, and a
                            suspension escaping from here would hide and re-show the tab pages,
                            which scrambles Ionic's record of them (utils/tabPageVisibility.ts). */}
                        <Suspense fallback={null}>
                            <AppMenu />
                        </Suspense>
                        <TabPageGuard />
                        <IonTabs>
                            <IonRouterOutlet id="main-content" animated={false}>
                                {/* REMEMBER: Most specific routes first */}
                                <Route exact path="/shoppinglist" component={ShoppingList} />
                                <Route exact path="/recipes" component={Recipes} />
                                <Route exact path="/plans" component={Plans} />
                            </IonRouterOutlet>

                            {tabs.length > 1 && (
                                <IonTabBar slot="bottom">
                                    {tabs.map(({ tab, href, icon, label }) => (
                                        <IonTabButton key={tab} tab={tab} href={href}>
                                            <IonIcon aria-hidden="true" icon={icon} />
                                            <IonLabel>{label}</IonLabel>
                                        </IonTabButton>
                                    ))}
                                </IonTabBar>
                            )}
                        </IonTabs>
                    </AppHeaderProvider>
                </LLMModalProvider>
            </ShieldProvider>
        </HouseholdProvider>
    );
};

export default Main;
