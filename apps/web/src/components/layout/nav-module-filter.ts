"use client";

// [OP-518] Sidebar entries of switched-off modules.
//
// Every nav item names its module (`moduleKey` in nav-config.ts), but the
// sidebars filtered by role only: a process owner in a tenant without BPM saw
// the BPM entries, and each one ended at the module gate. Entries of a module
// whose status is "disabled" are now left out — except for admins, who keep
// them to reach the "activate module" teaser. While the module list is still
// loading or failed to load, nothing is hidden (no empty sidebar flash).
import { useMemo } from "react";

import { useAllModuleConfigs } from "@/hooks/use-module-config";

/** Module keys whose sidebar entries are hidden for these roles. */
export function useHiddenNavModules(
  roles: readonly string[],
): ReadonlySet<string> {
  const { configs, loading, error } = useAllModuleConfigs();
  return useMemo(() => {
    if (loading || error || roles.includes("admin")) return new Set<string>();
    return new Set(
      configs
        .filter((c) => c.uiStatus === "disabled")
        .map((c) => String(c.moduleKey)),
    );
  }, [configs, loading, error, roles]);
}

/** True when the item belongs to no hidden module. */
export function isModuleShown(
  hidden: ReadonlySet<string>,
  moduleKey: string | undefined,
): boolean {
  return !moduleKey || !hidden.has(moduleKey);
}
