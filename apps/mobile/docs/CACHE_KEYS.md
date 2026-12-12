# Cache Key Encyclopedia (Mobile / TanStack Query)

Single source of truth for every TanStack Query cache in the mobile app: what each key
holds, which hook owns it, and **which mutations must cascade into it**. Stale-data bugs
happen when a mutation changes data but fails to invalidate a query that displays that
data — this document exists so the cascade is auditable rather than guessed.

> **Query keys are an exact vocabulary.** `invalidateQueries({ queryKey: K })` only
> refreshes a query when `K` is a **prefix** of that query's key (element-by-element,
> shallow-equal). A typo or wrong casing (`["shoppingListItems"]` vs
> `["shopping-list-items"]`, `["store", id]` vs `["stores", id]`) silently no-ops.

> **This document is executable.** Two suites drive every mutation hook and assert the exact set
> of keys it invalidates against the tables below — `src/db/cacheCascade.test.ts` for the store
> domain and `src/db/mealsCascade.test.ts` for recipes/plans/tags. Each carries a coverage guard
> that fails when a mutation hook in its modules has no documented cascade, so a new mutation
> cannot ship without a row here. Update §2/§3 and the matching suite together.

## 0. Required: build every key with the `queryKeys` factory

**Never hand-write a query-key array.** All keys are declared once in
[`src/db/queryKeys.ts`](../src/db/queryKeys.ts) and must be built by calling a function on
the exported `queryKeys` object. Raw string arrays (`["items", storeId]`) are a typo
waiting to silently no-op; a mistyped factory call is a **compile error** instead.

```ts
import { queryKeys } from "@/db/queryKeys" // or a relative path within src/db

useQuery({ queryKey: queryKeys.items.byStore(storeId), queryFn: … })
queryClient.invalidateQueries({ queryKey: queryKeys.shoppingListItems.byStore(storeId) })
<RefreshConfig queryKeys={[queryKeys.stores.detail(storeId)]}>
```

This applies to **every** cache API: `useQuery` / `useSuspenseQuery` / `useInfiniteQuery`,
`invalidateQueries`, `removeQueries`, `refetchQueries`, `cancelQueries`, `setQueryData`,
`getQueryData`, `prefetchQuery`, and the `RefreshConfig queryKeys` / `refresh([...])`
helpers. The tables below document the **shape and cascade** of each key; the factory is
where they are actually declared. The two must stay in sync (see below).

## How to keep this file up to date

When you touch caching, update this file **and** `src/db/queryKeys.ts` **in the same change**:

1. **Add a query hook** → add a builder to `queryKeys` **and** add a row to
   [§1 Cache registry](#1-cache-registry).
2. **Add/change a mutation** → update its row in [§2 Mutation cascade table](#2-mutation-cascade-table)
   **and** the reverse index in [§3 Invalidated-by index](#3-invalidated-by-index).
3. **Rule of thumb:** a mutation must invalidate the key of _every_ cache in §1 whose
   "Contains" column includes data the mutation can change — not just the obvious one.
   Use §1's "Joins / derived from" column to find the non-obvious ones.

The builders live in `src/db/queryKeys.ts`; the hooks that consume them live in
`src/db/hooks.ts` (stores/items/shopping-list/households), `src/db/mealsHooks.ts`
(recipes/plans/tags), and a few local hooks (`usePreference`, `useSecureStorage`, `useAuthMutations`).

### Key → factory builder

| Literal tuple                                                | Factory call                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| `["auth", "me"]`                                             | `queryKeys.auth.me()`                                             |
| `["auth", "invitation-required"]`                            | `queryKeys.auth.invitationRequired()`                             |
| `["preference", key]`                                        | `queryKeys.preference(key)`                                       |
| `["secure-storage", key]`                                    | `queryKeys.secureStorage(key)`                                    |
| `["llm-catalog"]`                                            | `queryKeys.llmCatalog()`                                          |
| `["stores"]`                                                 | `queryKeys.stores.all()`                                          |
| `["stores", storeId]`                                        | `queryKeys.stores.detail(storeId)`                                |
| `["store-templates"]`                                        | `queryKeys.storeTemplates()`                                      |
| `["quantityUnits"]`                                          | `queryKeys.quantityUnits()`                                       |
| `["appSettings"]` (prefix)                                   | `queryKeys.appSettings.all()`                                     |
| `["appSettings", key]`                                       | `queryKeys.appSettings.detail(key)`                               |
| `["aisles", storeId]`                                        | `queryKeys.aisles.byStore(storeId)`                               |
| `["aisles", "detail", id]`                                   | `queryKeys.aisles.detail(id)`                                     |
| `["sections", storeId]`                                      | `queryKeys.sections.byStore(storeId)`                             |
| `["sections", "detail", id]`                                 | `queryKeys.sections.detail(id)`                                   |
| `["items"]` (prefix)                                         | `queryKeys.items.all()`                                           |
| `["items", storeId]`                                         | `queryKeys.items.byStore(storeId)`                                |
| `["items", "with-details", storeId]`                         | `queryKeys.items.withDetails(storeId)`                            |
| `["items", "detail", id]`                                    | `queryKeys.items.detail(id)`                                      |
| `["items", "orphans", storeId]`                              | `queryKeys.items.orphans(storeId)`                                |
| `["store-items", "search", storeId]` (prefix)                | `queryKeys.storeItemSearch.byStore(storeId)`                      |
| `["store-items", "search", storeId, term]`                   | `queryKeys.storeItemSearch.forTerm(storeId, term)`                |
| `["shopping-list-items"]` (prefix)                           | `queryKeys.shoppingListItems.all()`                               |
| `["shopping-list-items", storeId]`                           | `queryKeys.shoppingListItems.byStore(storeId)`                    |
| `["recipes", householdId]`                                   | `queryKeys.recipes.byHousehold(householdId)`                      |
| `["recipes", householdId, recipeId]`                         | `queryKeys.recipes.detail(householdId, recipeId)`                 |
| `["tags", householdId]`                                      | `queryKeys.tags(householdId)`                                     |
| `["plans", householdId]`                                     | `queryKeys.plans.byHousehold(householdId)`                        |
| `["plans", householdId, planId]`                             | `queryKeys.plans.detail(householdId, planId)`                     |
| `["pool-count", householdId, tagIds, maxCookingTimeMinutes]` | `queryKeys.poolCount(householdId, tagIds, maxCookingTimeMinutes)` |
| `["plans-history", householdId]`                             | `queryKeys.plansHistory(householdId)`                             |
| `["households"]`                                             | `queryKeys.households()`                                          |
| `["household", householdId]`                                 | `queryKeys.household.detail(householdId)`                         |
| `["household", householdId, "invitations"]`                  | `queryKeys.household.invitations(householdId)`                    |
| `["invitations"]`                                            | `queryKeys.invitations()`                                         |
| `["notifications", "counts"]`                                | `queryKeys.notificationCounts()`                                  |
| `["tidy"]` (prefix)                                          | `queryKeys.tidy.all()`                                            |
| `["tidy", "report"]`                                         | `queryKeys.tidy.report()`                                         |
| `["tidy", "vocabulary"]`                                     | `queryKeys.tidy.vocabulary()`                                     |
| `["tidy", "ai-scan"]`                                        | `queryKeys.tidy.aiScan()`                                         |

---

## 1. Cache registry

### Store domain (`db/hooks.ts`)

| Key                    | Contains                                     | Owner hook                     | Joins / derived from | Stale time        |
| ---------------------- | -------------------------------------------- | ------------------------------ | -------------------- | ----------------- |
| `["stores"]`           | All of the user's stores (list)              | `useStores` (suspense)         | —                    | prefetched 30 min |
| `["stores", storeId]`  | One store's detail                           | `useStore`, `useStoreSuspense` | —                    | default (2 min)   |
| `["store-templates"]`  | Server catalog of new-store starting layouts | `useStoreTemplates`            | —                    | **Infinity**      |
| `["quantityUnits"]`    | Static unit reference data                   | `useQuantityUnits`             | —                    | **Infinity**      |
| `["appSettings", key]` | One app setting value                        | `useAppSetting`                | —                    | 5 min             |

### Store layout (`db/hooks.ts`)

| Key                          | Contains                       | Owner hook         | Joins / derived from | Stale time        |
| ---------------------------- | ------------------------------ | ------------------ | -------------------- | ----------------- |
| `["aisles", storeId]`        | Aisles for a store (ordered)   | `useStoreAisles`   | —                    | prefetched 30 min |
| `["aisles", "detail", id]`   | _(reserved — no reader yet)_   | —                  | —                    | —                 |
| `["sections", storeId]`      | Sections for a store (ordered) | `useStoreSections` | belongs to an aisle  | prefetched 30 min |
| `["sections", "detail", id]` | One section's detail           | `useSection`       | aisle                | default           |

### Store items (`db/hooks.ts`)

| Key                                        | Contains                                        | Owner hook                 | Joins / derived from | Stale time |
| ------------------------------------------ | ----------------------------------------------- | -------------------------- | -------------------- | ---------- |
| `["items", storeId]`                       | Store items, names only (sorted)                | `useStoreItems`            | —                    | default    |
| `["items", "with-details", storeId]`       | Store items **joined with aisle+section names** | `useStoreItemsWithDetails` | `aisles`, `sections` | default    |
| `["items", "detail", id]`                  | One store item's detail                         | `useItem`                  | —                    | default    |
| `["items", "orphans", storeId]`            | Obliteration candidates (server-computed)       | `useOrphanItems`           | shopping-list rows   | 0 (+no gc) |
| `["store-items", "search", storeId, term]` | Autocomplete search results                     | `useStoreItemAutocomplete` | store items          | 30 s       |

### Shopping list (`db/hooks.ts`)

| Key                                | Contains                                                                                                        | Owner hook                        | Joins / derived from          | Stale time |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------- | ---------- |
| `["shopping-list-items", storeId]` | Shopping-list items, **joined with store-item + aisle/section names and aisle emoji, ordered by aisle/section** | `useShoppingListItems` (suspense) | `items`, `aisles`, `sections` | default    |

### Recipes & meal planning (`db/mealsHooks.ts`)

| Key                                                          | Contains                                                                 | Owner hook                   | Joins / derived from                 | Stale time |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------- | ------------------------------------ | ---------- |
| `["recipes", householdId]`                                   | Recipe **list — full `RecipeWithDetails`, including ingredients + tags** | `useRecipes` (suspense)      | ingredients, tags                    | 2 min      |
| `["recipes", householdId, recipeId]`                         | One recipe's detail (ingredients + tags)                                 | `useRecipe`                  | ingredients, tags                    | default    |
| `["tags", householdId]`                                      | Household recipe tags                                                    | `useTags`                    | —                                    | 5 min      |
| `["plans", householdId]`                                     | Meal plans (list)                                                        | `usePlans`                   | —                                    | 1 min      |
| `["plans", householdId, planId]`                             | One plan (slots + routes)                                                | `usePlan`                    | recipes, ingredients                 | 30 s       |
| `["pool-count", householdId, tagIds, maxCookingTimeMinutes]` | Count of eligible recipes for slot filters                               | `usePoolCount`               | recipes, tags                        | 30 s       |
| `["plans-history", householdId]`                             | Paged dispatched-plan history                                            | `usePlansHistory` (infinite) | dispatched plans (`useDispatchPlan`) | 1 min      |

### Diagnostics — "Tidy Up" in code (`db/tidyHooks.ts`)

| Key                      | Contains                                                                                  | Owner hook                                          | Joins / derived from        | Stale time               |
| ------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------- | ------------------------ |
| `["tidy", "report"]`     | Rule suggestions (all stores + recipes), remembered names, dismissed keys                 | `useTidyReport`, `useTidyReportSuspense`            | items, ingredients, aliases | 0 (refetched every open) |
| `["tidy", "vocabulary"]` | Item names across the user's stores, one per match key, most used first                   | `useItemVocabulary`, `itemVocabularyQueryOptions`   | items                       | 5 min                    |
| `["tidy", "ai-scan"]`    | Last AI scan's suggestions — **written with `setQueryData`, never fetched** (`skipToken`) | `useTidyAiScanResults` (written by `useTidyAiScan`) | report, scan input, LLM     | Infinity (+ no gc)       |

The report is deliberately **not** in ordinary item mutations' cascades: it is only read by the
Diagnostics screen, the menu pill and the store-items banner, and the screen refetches it on
every open. A slightly stale menu count is accepted.

### Households & sharing (`db/hooks.ts`)

| Key                                         | Contains                                                                       | Owner hook                                     | Stale time |
| ------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------- | ---------- |
| `["households"]`                            | Households the user belongs to                                                 | `useHouseholds`                                | 2 min      |
| `["household", householdId]`                | Household detail + members                                                     | `useHouseholdDetail`                           | 2 min      |
| `["household", householdId, "invitations"]` | Pending invites for a household                                                | `useHouseholdInvitations`                      | 2 min      |
| `["invitations"]`                           | Invites addressed to the current user                                          | `usePendingInvitations`                        | 2 min      |
| `["notifications", "counts"]`               | Notification badge counts (pending household invitations for the current user) | `useNotificationCounts` _(no UI consumer yet)_ | 5 min      |

### Auth & local device state

| Key                               | Contains                             | Owner hook                                             | Notes                      |
| --------------------------------- | ------------------------------------ | ------------------------------------------------------ | -------------------------- |
| `["auth", "me"]`                  | Current authenticated user           | `useAuthUser`                                          | 5 min                      |
| `["auth", "invitation-required"]` | Whether registration needs an invite | `Register.tsx`                                         | —                          |
| `["preference", key]`             | A Capacitor Preferences value        | `usePreference` (suspense)                             | updated via `setQueryData` |
| `["secure-storage", key]`         | A secure-storage value               | `useSecureValue` (read) / `useSaveSecureValue` (write) | —                          |
| `["llm-catalog"]`                 | Server-served LLM model catalogue    | `useLLMCatalog` (non-suspense)                         | 1 h stale; no mutations    |

---

## 2. Mutation cascade table

Each mutation must invalidate every cache whose data it changes. `*` means the **broad
prefix** (no `storeId`/`householdId`), which matches that key for **all** stores/households —
use it when the mutation can affect more than one, or the set is unknown.

### Store / layout mutations (`db/hooks.ts`)

| Mutation                        | Writes                                    | Invalidates                                                                                                                                   |
| ------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `useCreateStore`                | store (+layout when a template is chosen) | `["stores"]`, `["aisles", newStoreId]`, `["sections", newStoreId]`                                                                            |
| `useUpdateStore`                | store                                     | `["stores"]`, `["stores", id]`                                                                                                                |
| `useDeleteStore`                | store                                     | `["stores"]`                                                                                                                                  |
| `useDuplicateStore`             | store (+layout/items)                     | `["stores"]`                                                                                                                                  |
| `useReorderStores`              | per-user store tab order                  | `["stores"]`                                                                                                                                  |
| `useUpdateStoreHousehold`       | store sharing                             | `["stores", storeId]`, `["stores"]`                                                                                                           |
| `useUpdateStoreVisibility`      | store hidden flag                         | `["stores", storeId]`, `["stores"]`                                                                                                           |
| `useSaveAppSetting`             | app setting                               | `["appSettings", key]`                                                                                                                        |
| `useCreateAisle`                | aisle                                     | `["aisles", storeId]`                                                                                                                         |
| `useUpdateAisle`                | aisle name                                | `["aisles", storeId]`, `["aisles","detail",id]`, `["items", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]` |
| `useDeleteAisle`                | aisle                                     | `["aisles", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                                                 |
| `useReorderAisles`              | aisle order                               | `["aisles", storeId]`, `["shopping-list-items", storeId]`                                                                                     |
| `useCreateSection`              | section                                   | `["sections", storeId]`                                                                                                                       |
| `useUpdateSection`              | section name/aisle                        | `["sections", storeId]`, `["sections","detail",id]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                   |
| `useDeleteSection`              | section                                   | `["sections", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                                               |
| `useMoveSection`                | section aisle + order                     | `["sections", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                                               |
| `useReorderSections`            | section order                             | `["sections", storeId]`, `["shopping-list-items", storeId]`                                                                                   |
| `useBulkApplyAislesAndSections` | aisles (+ emoji) + sections (bulk)        | `["aisles", storeId]`, `["sections", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                        |

### Store-item mutations (`db/hooks.ts`)

| Mutation                  | Writes                          | Invalidates                                                                                                                                            |
| ------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useCreateItem`           | store item                      | `["items", storeId]`, `["items","with-details",storeId]`                                                                                               |
| `useUpdateItem`           | store item name/location        | `["items", storeId]`, `["items","with-details",storeId]`, `["items","detail",id]`, `["shopping-list-items", storeId]`                                  |
| `useMergeItems`           | folds one item into another     | `["items", storeId]`, `["items","with-details",storeId]`, `["items","detail",id]`, `["items","detail",intoItemId]`, `["shopping-list-items", storeId]` |
| `usePlaceItemsInAisle`    | many items' section (one aisle) | `["items", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                                                           |
| `useGetOrCreateStoreItem` | store item (maybe new)          | `["items", storeId]`, `["items","with-details",storeId]`                                                                                               |
| `useDeleteItem`           | store item (+its list item)     | `["items", storeId]`, `["items","with-details",storeId]`, `["shopping-list-items", storeId]`                                                           |
| `useDeleteOrphanItems`    | many store items (unused)       | `["items", storeId]`, `["items","with-details",storeId]`, `["items","orphans",storeId]`, `["shopping-list-items", storeId]`                            |
| `useToggleFavorite`       | favorite flag (optimistic)      | `["items", storeId]`, `["items","with-details",storeId]`, `["items","detail",id]`                                                                      |

### Shopping-list mutations (`db/hooks.ts` + components)

| Mutation                                                            | Writes                                   | Invalidates                                                                                                                                              |
| ------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useUpsertShoppingListItem`                                         | list item (may create store item)        | `["shopping-list-items", storeId]`, `["items", storeId]`, `["items","with-details",storeId]`, `["store-items","search",storeId]`                         |
| `useToggleItemChecked`                                              | checked flag (optimistic)                | `["shopping-list-items", storeId]`                                                                                                                       |
| `useSwipeUpdateShoppingListItem` (`ShoppingListItem` swipe actions) | `isUnsure` / `snoozedUntil` (optimistic) | `["shopping-list-items", storeId]`                                                                                                                       |
| `useDeleteShoppingListItem`                                         | list item (+store item)                  | `["shopping-list-items", storeId]`                                                                                                                       |
| `useRemoveShoppingListItem`                                         | list item only                           | `["shopping-list-items", storeId]`                                                                                                                       |
| `useClearCheckedItems`                                              | list items (optimistic)                  | `["shopping-list-items", storeId]`                                                                                                                       |
| `useMoveItemToStore`                                                | list item + target store item            | `["shopping-list-items", sourceStoreId]`, `["shopping-list-items", targetStoreId]`, `["items", targetStoreId]`, `["items","with-details",targetStoreId]` |
| `useBulkImport` (`components/shoppinglist`)                         | many list/store items                    | `["shopping-list-items", storeId]` (+ per-item via `useUpsert…`/`useGetOrCreate…`)                                                                       |
| `GroupedShoppingList` auto-categorize                               | item categories                          | `["shopping-list-items", storeId]`, `["items", storeId]`, `["items","with-details",storeId]`                                                             |

### Recipe / ingredient / tag / plan mutations (`db/mealsHooks.ts`)

| Mutation                                                        | Writes                           | Invalidates                                                                                  |
| --------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------- |
| `useCreateRecipe`                                               | recipe                           | `["recipes", householdId]`                                                                   |
| `useUpdateRecipe`                                               | recipe fields                    | `["recipes", householdId]`, `["recipes", householdId, recipeId]`                             |
| `useDeleteRecipe`                                               | recipe                           | `["recipes", householdId]`                                                                   |
| `useAddIngredient`                                              | ingredient                       | `["recipes", householdId, recipeId]`, `["recipes", householdId]`                             |
| `useUpdateIngredient`                                           | ingredient                       | `["recipes", householdId, recipeId]`, `["recipes", householdId]`                             |
| `useDeleteIngredient`                                           | ingredient                       | `["recipes", householdId, recipeId]`, `["recipes", householdId]`                             |
| `useAssignTag` / `useRemoveTag`                                 | recipe↔tag link                  | `["recipes", householdId]`, `["recipes", householdId, recipeId]`                             |
| `useCreateTag`                                                  | tag                              | `["tags", householdId]`                                                                      |
| `useUpdateTag` / `useDeleteTag`                                 | tag                              | `["tags", householdId]`, `["recipes", householdId]`                                          |
| `useAddRecipeToShoppingList`                                    | list + store items (multi-store) | `["shopping-list-items"]`\*, `["items"]`\*                                                   |
| `useCreatePlan` / `useDeletePlan`                               | plan                             | `["plans", householdId]`                                                                     |
| `useUpdatePlan`                                                 | plan                             | `["plans", householdId, planId]`, `["plans", householdId]`                                   |
| `useUpdatePlanSlots` / `useUpdatePlanRoutes` / `useRerollSlots` | plan slots/routes                | `["plans", householdId, planId]`                                                             |
| `useDispatchPlan`                                               | plan + shopping list + history   | `["plans", householdId]`, `["plans", householdId, planId]`, `["plans-history", householdId]` |

### Household / invitation mutations (`db/hooks.ts`)

| Mutation               | Invalidates                                                        |
| ---------------------- | ------------------------------------------------------------------ |
| `useCreateHousehold`   | `["households"]`                                                   |
| `useUpdateHousehold`   | `["household", id]`, `["households"]`                              |
| `useDeleteHousehold`   | `["household", id]`, `["households"]`, `["stores"]`                |
| `useInviteMember`      | `["household", householdId]`                                       |
| `useRemoveMember`      | `["household", householdId]`, `["households"]`, `["stores"]`       |
| `useAcceptInvitation`  | `["invitations"]`, `["households"]`, `["notifications", "counts"]` |
| `useDeclineInvitation` | `["invitations"]`, `["notifications", "counts"]`                   |
| `useCancelInvitation`  | `["household", householdId, "invitations"]`                        |

### Diagnostics mutations (`db/tidyHooks.ts`) — pinned by `db/tidyCascade.test.ts`

| Mutation                   | Writes                                      | Invalidates                                                                                                                                                                                                   |
| -------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useApplyTidyItemFix`      | merges/renames store items, records aliases | `["tidy","report"]`, `["tidy","vocabulary"]`, `["items", storeId]`, `["items","with-details",storeId]`, `["items","orphans",storeId]`, `["store-items","search",storeId]`, `["shopping-list-items", storeId]` |
| `useApplyTidyShoppingName` | one ingredient's shopping name              | `["tidy","report"]`, `["recipes", householdId, recipeId]`, `["recipes", householdId]`                                                                                                                         |
| `useDismissTidySuggestion` | a per-user dismissal                        | `["tidy","report"]`                                                                                                                                                                                           |
| `useRestoreTidyDismissals` | clears the user's dismissals                | `["tidy","report"]`                                                                                                                                                                                           |
| `useDeleteItemAlias`       | forgets a remembered name (resolution only) | `["tidy","report"]`                                                                                                                                                                                           |

Accepted or dismissed **AI** suggestions are pruned from `["tidy","ai-scan"]` by
`useTidyAiScan().prune` (a `setQueryData`, not an invalidation), together with any other AI
suggestion about an item the fix merged or renamed.

### Cross-cutting / lifecycle

| Operation                                                     | Effect                                                                 |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `useLoginMutation`                                            | `invalidateQueries()` (all) + `removeQueries(["shopping-list-items"])` |
| `useLogoutMutation`                                           | `invalidateQueries()` then `queryClient.clear()` (wipe all)            |
| `useSaveAppSetting` / `usePreference`                         | `usePreference` writes via `setQueryData(["preference", key])`         |
| `checkAndInvalidateCoreDataCache` / `forceClearCoreDataCache` | `["quantityUnits"]`, `["appSettings"]` (on app-version bump)           |
| `RefreshConfig.refresh(keys?)` / pull-to-refresh              | invalidates the passed keys, or all queries if none                    |

---

## 3. Invalidated-by index

Reverse lookup: "if I change X, who refreshes it?" When you add a mutation that writes to
one of these caches, add it here too.

| Cache key                                   | Invalidated by                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `["stores"]`                                | create/update/delete/duplicate store, update household/visibility, delete household, remove member                                                                                                                                                                                                                                                                                     |
| `["stores", storeId]`                       | `useUpdateStore`, `useUpdateStoreHousehold`, `useUpdateStoreVisibility`                                                                                                                                                                                                                                                                                                                |
| `["aisles", storeId]`                       | create/update/delete/reorder aisle, `useBulkApplyAislesAndSections` (**not** `useMoveSection` — aisle rows are unchanged when a section moves)                                                                                                                                                                                                                                         |
| `["sections", storeId]`                     | create/update/delete/reorder/move section, `useBulkApplyAislesAndSections`                                                                                                                                                                                                                                                                                                             |
| `["items", storeId]`                        | create/update/merge/get-or-create/delete item, place items in aisle, toggle favorite, **`useUpdateAisle`** (plain list only — _not_ delete aisle), move-item-to-store (target), upsert list item, bulk import, auto-categorize, **add-recipe-to-list** (`["items"]`\*)                                                                                                                 |
| `["items", "with-details", storeId]`        | create/update/merge/get-or-create/delete item, place items in aisle, toggle favorite, update/delete aisle, `useBulkApplyAislesAndSections`, update/delete/move section, upsert list item, move-item-to-store (target), auto-categorize, **add-recipe-to-list** (`["items"]`\*)                                                                                                         |
| `["items", "detail", id]`                   | `useUpdateItem`, `useMergeItems` (both ids), `useToggleFavorite`                                                                                                                                                                                                                                                                                                                       |
| `["items", "orphans", storeId]`             | `useDeleteOrphanItems`, `useApplyTidyItemFix` (a merge can place or remove an item; the preview is also refetched on every open)                                                                                                                                                                                                                                                       |
| `["store-items", "search", storeId, …]`     | `useUpsertShoppingListItem`                                                                                                                                                                                                                                                                                                                                                            |
| `["shopping-list-items", storeId]`          | upsert/toggle/delete/remove/clear/move list item, update/delete aisle, update/delete/move/reorder section, reorder aisle, `useBulkApplyAislesAndSections`, **`useUpdateItem`**, **`useMergeItems`**, **`usePlaceItemsInAisle`**, **`useDeleteItem`**, `useDeleteOrphanItems` (defensive), bulk import, auto-categorize, **`useAddRecipeToShoppingList`** (`["shopping-list-items"]`\*) |
| `["recipes", householdId]`                  | create/update/delete recipe, **add/update/delete ingredient**, assign/remove tag, update/delete tag                                                                                                                                                                                                                                                                                    |
| `["recipes", householdId, recipeId]`        | update recipe, add/update/delete ingredient, assign/remove tag                                                                                                                                                                                                                                                                                                                         |
| `["tags", householdId]`                     | create/update/delete tag                                                                                                                                                                                                                                                                                                                                                               |
| `["plans", householdId]`                    | create/update/delete/dispatch plan                                                                                                                                                                                                                                                                                                                                                     |
| `["plans", householdId, planId]`            | update plan/slots/routes, reroll, dispatch                                                                                                                                                                                                                                                                                                                                             |
| `["plans-history", householdId]`            | **`useDispatchPlan`** (dispatching records the plan in history)                                                                                                                                                                                                                                                                                                                        |
| `["households"]`                            | create/update/delete household, remove member, accept invitation                                                                                                                                                                                                                                                                                                                       |
| `["household", householdId]`                | update/delete household, invite/remove member                                                                                                                                                                                                                                                                                                                                          |
| `["household", householdId, "invitations"]` | `useCancelInvitation`                                                                                                                                                                                                                                                                                                                                                                  |
| `["invitations"]`                           | accept/decline invitation                                                                                                                                                                                                                                                                                                                                                              |
| `["notifications", "counts"]`               | accept/decline invitation (clears a pending household invite)                                                                                                                                                                                                                                                                                                                          |
| `["tidy", "report"]`                        | every `db/tidyHooks.ts` mutation (and refetched whenever Diagnostics opens)                                                                                                                                                                                                                                                                                                            |
| `["tidy", "vocabulary"]`                    | `useApplyTidyItemFix`                                                                                                                                                                                                                                                                                                                                                                  |
| `["quantityUnits"]`, `["appSettings"]`      | app-version bump (`coreDataVersion`)                                                                                                                                                                                                                                                                                                                                                   |

---

## 4. Known non-obvious cascades (do not remove)

These are the joins that make "obvious" invalidation insufficient:

- **`["shopping-list-items", storeId]` joins store-item + aisle/section data**, so it must
  be invalidated by store-item edits (`useUpdateItem`), aisle/section edits, and reorders —
  not only by shopping-list mutations.
- **`["items", "with-details", storeId]` joins aisle/section names**, so aisle/section
  edits must invalidate it.
- **`["recipes", householdId]` (list) carries full ingredient details** and drives the
  add-to-shopping-list flow in `Meals.tsx`. Ingredient mutations must invalidate the list,
  not just the recipe detail — otherwise the cart is built from stale ingredients.
- **Ops that create a store item** (`getOrCreateStoreItemByName`, upsert, move-to-store,
  add-recipe-to-list) must invalidate both `["items", storeId]` **and**
  `["items", "with-details", storeId]`.
- **`["items", "orphans", storeId]` cannot be derived on the client.** An item is an orphan
  only if _no_ member has it on a list, including private rows this client never receives —
  so the key is served straight from the server, with `staleTime: 0` and `gcTime: 0` because
  it gates a permanent delete. `useDeleteOrphanItems` invalidating
  `["shopping-list-items", storeId]` is **defensive only**: an orphan is on no list by
  definition, so nothing there can change. It is kept for parity with `useDeleteItem`, so a
  future loosening of the predicate does not silently strand the shopping list.

## 5. Prefer fresh reads over snapshots

Passing a whole `RecipeWithDetails` / `StoreItem` object into `useState` defeats
invalidation — the snapshot won't update when its cache is invalidated. Hold an **id** and
read via the query hook so the component re-renders with fresh data after a cascade.

## 6. Server-pushed invalidation

While the Shopping List tab shows a store, `useStoreEvents` (`realtime/useStoreEvents.ts`) holds
that store's server-sent event stream open (`GET /api/stores/{storeId}/events`, opened with
`apiClient.openStream`; parsing and reconnect in `lib/realtime/storeEventStream.ts`). Events carry
**no data** — only a kind — and the client refetches through the ordinary GETs. The kind → keys
map lives in `invalidationsForKind` (`realtime/storeSync.ts`); keep this table in step with it.

| Event                                               | Refetches                                                                                                                                                                           | Marks stale only (`refetchType: "none"`)                                                         |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `change` `list`                                     | `["shopping-list-items", storeId]`                                                                                                                                                  | `["items", storeId]`, `["items", "with-details", storeId]`, `["store-items", "search", storeId]` |
| `change` `layout`                                   | `["shopping-list-items", storeId]`, `["items", storeId]`, `["items", "with-details", storeId]`, `["aisles", storeId]`, `["sections", storeId]`, `["stores", storeId]`, `["stores"]` | —                                                                                                |
| `change` `access`                                   | `["stores"]`, `["stores", storeId]`                                                                                                                                                 | —                                                                                                |
| `event: access` / 403 / 404 (stream stops for good) | same as `change` `access`                                                                                                                                                           | —                                                                                                |
| `event: ready` (connect / reconnect)                | `["shopping-list-items", storeId]` (resync — events may have been missed)                                                                                                           | —                                                                                                |
| fallback poll, every 20 s while not connected       | `["shopping-list-items", storeId]`                                                                                                                                                  | —                                                                                                |

Rules (`startStoreSync`):

- **Coalesced**: events are debounced 300 ms per store, and keys named by several pending kinds
  are invalidated once.
- **Never mid-mutation**: while `queryClient.isMutating() > 0` the pending invalidation is held
  (re-checked every 300 ms), so a refetch cannot overwrite an in-flight optimistic update.
- **Never mid-tap**: while a finger is on the screen, or within 600 ms of one leaving
  (`utils/interactionGate.ts`, fed by `useInteractionGate` at the app root), the invalidation is held
  the same way — a refetch that reflows the list between aiming at a row and touching it sends
  the tap to whatever slid into that row's place. Capped at 5 s (`MAX_INTERACTION_HOLD_MS`), so a
  continuously worked list still catches up.
- **Resume**: `@capacitor/app` `appStateChange` → active forces a reconnect, whose `ready` resyncs.
- Invalidation goes straight to `queryClient`, not `RefreshConfig.refresh`, so no pull-to-refresh
  spinner appears.

Other screens reading the same `byStore` keys (Unsure Items, store-item maps) update for free
while mounted over the shopping list; no separate stream is opened for them. Nothing here is a
mutation hook, so the cascade tests' coverage guards do not apply to it.

**A row that the refetch moves, or adds, takes no taps until it settles.** Applying someone
else's change rearranges the list, which is how a tap ends up on the wrong item — you aim at a
row, it shifts, and your finger lands on its replacement. `AnimatedGroup` gives every row that
moves (a layout animation) or arrives (a key that wasn't there before) about 700 ms of
`pointer-events: none`, dimmed so the row visibly says it isn't taking taps yet. Rows moving
while `interactionGate.isActive()` are exempt: those are the user's own doing, and shielding
them would make checking several items in a row feel like wading.
