"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TabItem {
  id: string;
  label: string;
  href: string;
  icon?: string;
  pinned: boolean;
  openedAt: number;
}

interface TabNavigationContextValue {
  tabs: TabItem[];
  activeTab: string | null;
  openTab: (tab: Omit<TabItem, "pinned" | "openedAt">) => void;
  closeTab: (id: string) => void;
  pinTab: (id: string) => void;
  unpinTab: (id: string) => void;
}

const MAX_TABS = 8;
const MAX_PINNED = 3;
const SESSION_KEY = "arctos_tabs";
const PIN_KEY = "arctos_pinned_tabs";

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const TabNavigationContext = createContext<TabNavigationContextValue>({
  tabs: [],
  activeTab: null,
  openTab: () => {},
  closeTab: () => {},
  pinTab: () => {},
  unpinTab: () => {},
});

// ---------------------------------------------------------------------------
// Browser storage as an EXTERNAL STORE
//
// [Wave 7b · OP-080, Shape C] This file carried TWO occurrences of
// `react-hooks/set-state-in-effect`, and neither of them was a fetch on
// mount — `@tanstack/react-query` would have nothing to do here:
//
//   1. On mount the provider read the tabs from session storage and wrote
//      them into state with `setTabs(...)`. The tabs thus lived in TWO
//      places: in storage and in React. A second effect
//      (`[tabs, initialized]`) kept the two in sync by hand.
//   2. `activeTab` was a state of its own that a third effect re-derived
//      from `pathname` and `tabs` on every route change.
//
// Both are now gone, and by the path React provides for exactly this
// question:
//
//   * The tabs live only in session storage, and the provider READS them
//     with `useSyncExternalStore`. That is not a rewrite of the old effect
//     but removes its cause: there are no longer two states that could
//     drift apart, no `initialized` marker field and no persistence effect.
//     The server snapshot is the empty list, so hydration stays free of
//     mismatches.
//
//     This also removes the CAUSE of OP-211 instead of just its effect:
//     child effects run before those of the parent, and a `setTabs(...)` of
//     the parent could throw away a child's registration that had just been
//     made. A child that registers now writes into the SAME store the
//     provider reads from; there is nothing left that could overtake it.
//     The checks from Wave 7a stay in place nonetheless — they measure the
//     behaviour, not the structure.
//
//   * `activeTab` is DERIVED during render. It was never a fact of its own:
//     the effect set exactly the ID of the tab whose target matches the
//     path, otherwise `null`.
//
// Session storage belongs to one browser tab each, but the persistent
// storage of the pins belongs to all of them; the `storage` event (which
// fires only in the OTHER tabs) therefore belongs to the subscription.
// ---------------------------------------------------------------------------

const EMPTY_TABS: TabItem[] = [];

const listeners = new Set<() => void>();

/** The raw state `cachedTabs` was built from. `null` = never built yet. */
let cachedKey: string | null = null;
let cachedTabs: TabItem[] = EMPTY_TABS;

function readRaw(storage: "session" | "local", key: string): string {
  if (typeof window === "undefined") return "";
  try {
    const s = storage === "session" ? sessionStorage : localStorage;
    return s.getItem(key) ?? "";
  } catch {
    // Storage blocked (private mode, third-party policy).
    return "";
  }
}

function parseTabs(raw: string): TabItem[] {
  if (!raw) return EMPTY_TABS;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TabItem[]) : EMPTY_TABS;
  } catch {
    return EMPTY_TABS;
  }
}

function parsePinnedIds(raw: string): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed as string[]) : new Set();
  } catch {
    return new Set();
  }
}

/**
 * `useSyncExternalStore` requires a snapshot that returns the SAME identity
 * while storage is unchanged — otherwise React renders endlessly. Hence the
 * cache keyed on the two raw strings.
 */
function getTabsSnapshot(): TabItem[] {
  const rawTabs = readRaw("session", SESSION_KEY);
  const rawPins = readRaw("local", PIN_KEY);
  const key = `${rawTabs}\u0000${rawPins}`;
  if (key !== cachedKey) {
    cachedKey = key;
    const pinnedIds = parsePinnedIds(rawPins);
    const parsed = parseTabs(rawTabs);
    cachedTabs =
      parsed.length === 0
        ? EMPTY_TABS
        : parsed.map((t) => ({ ...t, pinned: pinnedIds.has(t.id) }));
  }
  return cachedTabs;
}

/** The server knows neither session nor persistent storage. */
function getTabsServerSnapshot(): TabItem[] {
  return EMPTY_TABS;
}

function subscribeTabs(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

function writeTabs(tabs: TabItem[]) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(tabs));
  } catch {
    // storage full — silently fail
  }
  emit();
}

function writePinnedIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify([...ids]));
  } catch {
    // storage full — silently fail
  }
  emit();
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function TabProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  const tabs = useSyncExternalStore(
    subscribeTabs,
    getTabsSnapshot,
    getTabsServerSnapshot,
  );

  // Derived, not set: the active tab is the one whose target matches the
  // current path. That is exactly what the effect did before, just one
  // render pass later.
  const activeTab = useMemo(
    () => tabs.find((t) => t.href === pathname)?.id ?? null,
    [tabs, pathname],
  );

  const openTab = useCallback(
    (newTab: Omit<TabItem, "pinned" | "openedAt">) => {
      const prev = getTabsSnapshot();

      // [Wave 7a · OP-080] An already open tab is UPDATED, not just
      // activated.
      //
      // Previously this said `return prev` — the tab kept the label, target
      // and icon from the moment it was created, forever. That hit two
      // cases, both visible on screen:
      //
      //   * Language switch. Pages register their tab with `t("title")`.
      //     The language picker only sets a cookie and calls
      //     `router.refresh()`; client components are NOT remounted in the
      //     process. The tab bar therefore stayed German while the rest of
      //     the UI was English — and the wrong-language text additionally
      //     moved into session storage, where it survived the rest of the
      //     session.
      //   * Renaming. `/assets/[id]` and `/work-items/[id]` register the
      //     object's name as the label. After a rename the tab still showed
      //     the old name.
      //
      // Unchanged values are NOT written. Otherwise every call would write to
      // storage, notify the listeners, trigger a new render and with it the
      // registering effect again — a loop. That is the same trap as before
      // with `setTabs` and a new array every time, and it is still covered
      // by the checks.
      const existing = prev.find((t) => t.id === newTab.id);
      if (existing) {
        if (
          existing.label === newTab.label &&
          existing.href === newTab.href &&
          existing.icon === newTab.icon
        ) {
          return;
        }
        writeTabs(
          prev.map((t) =>
            t.id === newTab.id
              ? {
                  ...t,
                  label: newTab.label,
                  href: newTab.href,
                  icon: newTab.icon,
                }
              : t,
          ),
        );
        return;
      }

      const tab: TabItem = {
        ...newTab,
        pinned: false,
        openedAt: Date.now(),
      };

      let next = [...prev, tab];

      // Enforce max tabs — remove oldest non-pinned if exceeded
      if (next.length > MAX_TABS) {
        const nonPinned = next
          .filter((t) => !t.pinned)
          .sort((a, b) => a.openedAt - b.openedAt);
        if (nonPinned.length > 0) {
          const toRemove = nonPinned[0];
          next = next.filter((t) => t.id !== toRemove.id);
        }
      }

      writeTabs(next);
    },
    [],
  );

  const closeTab = useCallback((id: string) => {
    const prev = getTabsSnapshot();
    if (!prev.some((t) => t.id === id)) return;
    writeTabs(prev.filter((t) => t.id !== id));
  }, []);

  const pinTab = useCallback((id: string) => {
    const prev = getTabsSnapshot();
    if (prev.filter((t) => t.pinned).length >= MAX_PINNED) return;
    if (!prev.some((t) => t.id === id)) return;
    writePinnedIds(
      new Set(prev.filter((t) => t.pinned || t.id === id).map((t) => t.id)),
    );
  }, []);

  const unpinTab = useCallback((id: string) => {
    const prev = getTabsSnapshot();
    if (!prev.some((t) => t.pinned && t.id === id)) return;
    writePinnedIds(
      new Set(prev.filter((t) => t.pinned && t.id !== id).map((t) => t.id)),
    );
  }, []);

  const value = useMemo(
    () => ({ tabs, activeTab, openTab, closeTab, pinTab, unpinTab }),
    [tabs, activeTab, openTab, closeTab, pinTab, unpinTab],
  );

  return (
    <TabNavigationContext.Provider value={value}>
      {children}
    </TabNavigationContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useTabNavigation() {
  return useContext(TabNavigationContext);
}
