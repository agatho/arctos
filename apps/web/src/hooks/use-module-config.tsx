"use client";

import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { ModuleConfig, ModuleKey } from "@grc/shared";

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface ModuleConfigContextValue {
  configs: ModuleConfig[];
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

const ModuleConfigContext = createContext<ModuleConfigContextValue>({
  configs: [],
  loading: true,
  error: null,
  refetch: () => {},
});

// ---------------------------------------------------------------------------
// Provider — fetches module configs for the current org
// ---------------------------------------------------------------------------

interface ModuleConfigProviderProps {
  orgId: string | null;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-218, Wave 8b] True while the session is
   * still loading.
   *
   * `orgId` comes from `useSession()` and is `null` in TWO entirely
   * different situations: "the session is not there yet" and "the session
   * is there and has no organisation". The provider treated both the same
   * and reported `loading: false` with an empty list — for every
   * `ModuleGate` that is `status: "disabled"`, i.e. the teaser. On EVERY
   * module page the teaser therefore flashed briefly with the RAW module key
   * (`definition?.displayNameDe ?? moduleKey`), plus a console warning that
   * reported to the operator a missing `module_definition` row that did not
   * exist at all.
   *
   * The default is `false`: a caller that does not set the flag behaves as
   * before.
   */
  sessionLoading?: boolean;
  children: ReactNode;
}

export function ModuleConfigProvider({
  orgId,
  sessionLoading = false,
  children,
}: ModuleConfigProviderProps) {
  // [OP-245 · Shape A] The fetch runs via `@tanstack/react-query`; effect
  // and mirrored state are gone. The OP-218 semantics are preserved line by
  // line:
  //   * without `orgId` nothing is fetched (`enabled`), the list is empty,
  //     there is no error, and `loading` is exactly `sessionLoading` —
  //     while the session is loading, "no organisation" is not a result but
  //     an intermediate state, and it must not pass as "module disabled";
  //     if the session is ready and still has no organisation, the flag
  //     drops and the teaser appears as before (no endless spinner);
  //   * with `orgId`, `loading` is true until the response arrives
  //     (`isPending` in react-query also holds for a disabled query, hence
  //     the `orgId` guard in front of it);
  //   * an error yields an empty list and the message, as before; no
  //     automatic retry, because there was none before.
  const {
    data,
    error: queryError,
    isPending,
    refetch: refetchQuery,
  } = useQuery<ModuleConfig[]>({
    queryKey: ["organizations", orgId, "modules"],
    enabled: Boolean(orgId),
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/v1/organizations/${orgId}/modules`);
      if (!res.ok) {
        throw new Error(`Failed to load module configs (${res.status})`);
      }
      const json = await res.json();
      return (Array.isArray(json) ? json : (json.data ?? [])) as ModuleConfig[];
    },
  });

  const error =
    queryError === null
      ? null
      : queryError instanceof Error
        ? queryError.message
        : String(queryError);

  useEffect(() => {
    if (error) console.error("[ModuleConfig] fetch error:", error);
  }, [error]);

  const refetch = useCallback(() => {
    if (orgId) void refetchQuery();
  }, [orgId, refetchQuery]);

  return (
    <ModuleConfigContext.Provider
      value={{
        configs: error ? [] : (data ?? []),
        loading: sessionLoading || (orgId ? isPending : false),
        error,
        refetch,
      }}
    >
      {children}
    </ModuleConfigContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook: get all module configs + metadata
// ---------------------------------------------------------------------------

export function useAllModuleConfigs() {
  return useContext(ModuleConfigContext);
}

// ---------------------------------------------------------------------------
// Hook: get single module config by key
// ---------------------------------------------------------------------------

// #IMPL-GAP-HIGH-3: when a ModuleGate references a moduleKey that has
// NO row in module_definition, the hook silently treats it as
// "disabled" — that's the root cause behind the 4 ghost modules
// (community/marketplace/portals/simulations) we just seeded in 0351.
// To make the same class of bug self-announcing next time, log a
// one-shot console.warn per missing key. Once-per-key prevents log
// spam when ModuleGate re-renders. Dev console + production browser
// console will surface the moduleKey clearly so operators can spot
// the next provisioning gap before customers do.
const warnedMissingKeys = new Set<string>();

export function useModuleConfig(moduleKey: ModuleKey) {
  const { configs, loading, error, refetch } = useAllModuleConfigs();
  const { data: session } = useSession();

  const config = configs.find((m) => m.moduleKey === moduleKey);

  // Determine if the current user is an admin in the current org
  const isAdmin =
    session?.user?.roles?.some((r) => r.role === "admin") ?? false;

  // Surface the missing-definition footgun. `loading` guards against
  // the initial render before the configs fetch resolves.
  //
  // [ARCTOS-FULL-2026-08-31 · OP-218, Wave 8b] `configs.length > 0` is new
  // and carries half of the warning's meaning: if the list is EMPTY, we know
  // nothing at all about `module_definition` — then "no row found" is a
  // claim the provider cannot back up, and it sent the operator in exactly
  // the wrong direction (the row existed). The warning now fires only when
  // configurations were loaded and this one key is not among them.
  if (
    !loading &&
    configs.length > 0 &&
    !config &&
    !warnedMissingKeys.has(moduleKey)
  ) {
    warnedMissingKeys.add(moduleKey);
    // Intentional console.warn: surfaces a provisioning gap that would
    // otherwise silently default-disable the page. (`no-console` is not
    // enabled in apps/web/eslint.config.mjs, so no disable directive is
    // needed — one was here and ESLint reported it as unused.)
    console.warn(
      `[useModuleConfig] No module_definition row found for moduleKey="${moduleKey}". ` +
        `Defaulting to status="disabled". Add a row via migration or seed_platform_baseline.sql.`,
    );
  }

  return {
    /** Current UI status: enabled | preview | disabled | maintenance */
    status: config?.uiStatus ?? ("disabled" as const),
    /** Per-org config JSON */
    config: config?.config ?? {},
    /** True when the module is fully enabled */
    isEnabled: config?.uiStatus === "enabled",
    /** True when the module is in preview mode */
    isPreview: config?.uiStatus === "preview",
    /** True when the module should be accessible (enabled or preview) */
    isAccessible:
      config?.uiStatus === "enabled" || config?.uiStatus === "preview",
    /** Whether the current user is an admin */
    isAdmin,
    /** Full module config + definition data */
    definition: config ?? null,
    /**
     * Message when the configuration could NOT be loaded.
     *
     * [ARCTOS-FULL-2026-08-31 · OP-256] Without this field, the error could
     * not be told apart from "module disabled" by any caller from outside:
     * on an error the provider returns an EMPTY list, and `status` then
     * falls back to `"disabled"`. `ModuleGate` reads it and shows a state of
     * its own that can be retried.
     */
    error,
    /** Re-fetch of the configurations (checks `orgId` itself). */
    refetch,
    /** Loading state */
    loading,
  };
}
