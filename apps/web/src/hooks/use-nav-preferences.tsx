"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

// ──────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────

export type SidebarMode = "full" | "condensed";

export interface NavPreferences {
  pinnedRoutes: string[];
  collapsedGroups: string[];
  sidebarMode: SidebarMode;
}

interface NavPreferencesContextValue {
  prefs: NavPreferences;
  loading: boolean;
  togglePin: (route: string) => void;
  isPinned: (route: string) => boolean;
  toggleGroupCollapse: (groupKey: string) => void;
  isGroupCollapsed: (groupKey: string) => boolean;
  /** Expand only the given group, collapse all others */
  setActiveGroup: (groupKey: string) => void;
  /** Current sidebar mode */
  sidebarMode: SidebarMode;
  /** Toggle sidebar mode between full and condensed */
  toggleSidebarMode: () => void;
}

const DEFAULT_PREFS: NavPreferences = {
  pinnedRoutes: [],
  collapsedGroups: [],
  sidebarMode: "condensed",
};

// Groups are collapsed by default — only the active group is expanded.
// collapsedGroups tracks explicitly OPENED groups (inverted logic).
// When no user prefs exist, we auto-expand only the group matching the current path.
const _ALL_GROUP_KEYS = [
  "erm",
  "isms",
  "icsAudit",
  "bcms",
  "dpms",
  "tprmContracts",
  "bpmArchitecture",
  "esg",
  "whistleblowing",
  "platform",
];

const MAX_PINS = 8;

// ──────────────────────────────────────────────────────────────
// Context
// ──────────────────────────────────────────────────────────────

const NavPreferencesContext = createContext<NavPreferencesContextValue>({
  prefs: DEFAULT_PREFS,
  loading: true,
  togglePin: () => {},
  isPinned: () => false,
  toggleGroupCollapse: () => {},
  isGroupCollapsed: () => true,
  setActiveGroup: () => {},
  sidebarMode: "condensed",
  toggleSidebarMode: () => {},
});

// ──────────────────────────────────────────────────────────────
// Provider
// ──────────────────────────────────────────────────────────────

interface NavPreferencesProviderProps {
  children: ReactNode;
}

// #NIGHT-042: shared react-query cache key so any re-mount of this
// Provider (e.g. nested layouts) hits the same cached payload instead
// of firing another /nav-preferences fetch.
const NAV_PREFS_QUERY_KEY = ["user", "me", "nav-preferences"] as const;

// [Wave 7b · OP-080] This provider carried TWO occurrences of
// `react-hooks/set-state-in-effect` — and Wave 7a listed them as "read browser
// storage on mount". Re-measured, that is not true: nothing is read from
// browser storage here. Both occurrences are MIRRORED STATE, the same class
// as `org-switcher` in Wave 7a §4.5:
//
//   1. `useEffect(() => { if (serverData) setLocalPrefs(serverData) }, [...])`
//      mirrored the react-query result into a state field of its own.
//   2. `useEffect(() => { ... setExpandedGroups(new Set(prefs.collapsedGroups))
//      }, [loading, prefs.collapsedGroups])` mirrored part of THAT state into
//      yet another one.
//
// The query cache is now the only place where the preferences live — which
// `persist` already assumed with `queryClient.setQueryData`, just only
// AFTER the server's response.
export function NavPreferencesProvider({
  children,
}: NavPreferencesProviderProps) {
  const queryClient = useQueryClient();

  const { data: serverPrefs, isPending } = useQuery<NavPreferences>({
    queryKey: NAV_PREFS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/v1/users/me/nav-preferences");
      if (!res.ok) return DEFAULT_PREFS;
      const json = await res.json();
      return {
        pinnedRoutes: json.data?.pinnedRoutes ?? [],
        collapsedGroups: json.data?.collapsedGroups ?? [],
        sidebarMode: json.data?.sidebarMode ?? "condensed",
      };
    },
  });

  const prefs = serverPrefs ?? DEFAULT_PREFS;
  const loading = isPending;

  // Visible immediately, then to the server. Previously `persist` updated
  // the cache only AFTER the response and before that updated a second,
  // mirrored state field — hence the extra render passes and the
  // possibility of the two drifting apart.
  const persist = useCallback(
    (updated: NavPreferences) => {
      queryClient.setQueryData(NAV_PREFS_QUERY_KEY, updated);
      void (async () => {
        try {
          await fetch("/api/v1/users/me/nav-preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(updated),
          });
        } catch {
          // Silently fail — preferences are non-critical
        }
      })();
    },
    [queryClient],
  );

  const current = useCallback(
    () =>
      queryClient.getQueryData<NavPreferences>(NAV_PREFS_QUERY_KEY) ??
      DEFAULT_PREFS,
    [queryClient],
  );

  // [Wave 7a · OP-080] This said `const setPrefs = setLocalPrefs;` — a mere
  // rename with no call site outside this file. For the rule it was an
  // ordinary variable rebound on every render, hence a missing dependency in
  // two callbacks; for the reader it hid that this is the stable setter from
  // `useState`.

  const togglePin = useCallback(
    (route: string) => {
      const prev = current();
      const isAlreadyPinned = prev.pinnedRoutes.includes(route);
      let next: string[];
      if (isAlreadyPinned) {
        next = prev.pinnedRoutes.filter((r) => r !== route);
      } else {
        if (prev.pinnedRoutes.length >= MAX_PINS) return;
        next = [...prev.pinnedRoutes, route];
      }
      persist({ ...prev, pinnedRoutes: next });
    },
    [current, persist],
  );

  const isPinned = useCallback(
    (route: string) => prefs.pinnedRoutes.includes(route),
    [prefs.pinnedRoutes],
  );

  // NEW LOGIC: Groups are collapsed by default. collapsedGroups now tracks
  // which groups are EXPANDED (despite the field name, for backward compat).
  // If collapsedGroups is empty (fresh user), all groups start collapsed.
  //
  // [Wave 7b · OP-080] PRODUCT DEFECT: **the group of the visited page
  // collapsed again as soon as the stored preferences arrived.**
  //
  // The sidebar calls `setActiveGroup(<group of the path>)` on the first
  // render — i.e. BEFORE the query has answered. The effect that stood here
  // ran afterwards and set `expandedGroups` to the STORED state. Anyone
  // visiting `/risks` saw the ERM group open and collapse again a moment
  // later, while a different one opened instead.
  //
  // It was a race between two setters for the same field. It is resolved
  // not by a different order but by there being only ONE state: the stored
  // state is the SEED, and whatever was explicitly expanded or collapsed in
  // this session lies on top of it as an overlay. An overlay can no longer
  // lose the seed, and the seed can no longer overwrite the overlay.
  const [expandedOverride, setExpandedOverride] = useState<Set<string> | null>(
    null,
  );

  const expandedGroups = useMemo(
    () => expandedOverride ?? new Set(prefs.collapsedGroups),
    [expandedOverride, prefs.collapsedGroups],
  );

  const toggleGroupCollapse = useCallback(
    (groupKey: string) => {
      const next = new Set(expandedGroups);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      setExpandedOverride(next);
      // Persist (store expanded groups in collapsedGroups field for backward compat)
      persist({ ...current(), collapsedGroups: Array.from(next) });
    },
    [current, expandedGroups, persist],
  );

  const isGroupCollapsed = useCallback(
    (groupKey: string) => !expandedGroups.has(groupKey),
    [expandedGroups],
  );

  const setActiveGroup = useCallback(
    (groupKey: string) => {
      if (expandedGroups.has(groupKey)) return;
      setExpandedOverride(new Set([groupKey]));
    },
    [expandedGroups],
  );

  const toggleSidebarMode = useCallback(() => {
    const prev = current();
    const newMode: SidebarMode =
      prev.sidebarMode === "condensed" ? "full" : "condensed";
    persist({ ...prev, sidebarMode: newMode });
  }, [current, persist]);

  return (
    <NavPreferencesContext.Provider
      value={{
        prefs,
        loading,
        togglePin,
        isPinned,
        toggleGroupCollapse,
        isGroupCollapsed,
        setActiveGroup,
        sidebarMode: prefs.sidebarMode,
        toggleSidebarMode,
      }}
    >
      {children}
    </NavPreferencesContext.Provider>
  );
}

// ──────────────────────────────────────────────────────────────
// Hook
// ──────────────────────────────────────────────────────────────

export function useNavPreferences() {
  return useContext(NavPreferencesContext);
}
