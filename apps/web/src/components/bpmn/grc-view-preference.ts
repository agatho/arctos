"use client";

/**
 * The memory of the GRC view selection.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-003] `user_diagram_preference` has existed since
 * migration 0452 — and was written by nobody. Re-measured: outside
 * `packages/db/src/schema/process-diagram-grc.ts` there was no reference to
 * the table anywhere in the repository. `GrcViewSelect` kept its choice in a
 * React `useState`, and that is gone on navigation. Whoever selects the
 * "Data protection" view, jumps to another process and comes back starts at
 * "off" again.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-016] Since migration 0475 the same row also
 * carries the selected framework of view F8.
 *
 * **Three decisions that are not obvious.**
 *
 * - **A failure has no consequences.** A display preference is not evidence
 *   (header of 0452: "Audit trigger: NO, and without weighing it up").
 *   If loading or saving fails, the canvas carries on with the choice held in
 *   state — a diagram canvas that stalls because a preference could not be
 *   saved would be the clearly worse property. Hence no `error` exposed
 *   to the outside.
 * - **Saving happens on change, not on render.** An effect that continuously
 *   writes back the current choice would overwrite a choice just made in
 *   another tab with its own initial state.
 * - **The loaded choice is applied exactly once**, and only if the caller
 *   has none yet. Otherwise the preference would overwrite an explicit
 *   choice the user made in the same session — that would be an interface
 *   that takes back the user's own input.
 */

import { useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { GrcViewId } from "@grc/bpmn/grc";

export interface GrcDiagramPreference {
  readonly activeView: GrcViewId | null;
  readonly frameworkCode: string | null;
}

export interface UseGrcDiagramPreferenceResult {
  /** The loaded preference, as soon as it is there. */
  readonly preference: GrcDiagramPreference | undefined;
  /** Whether the load attempt has completed — even if it failed. */
  readonly settled: boolean;
  /** Saves; errors are deliberately silent (see header). */
  readonly save: (next: GrcDiagramPreference) => void;
}

/** The path is part of the overlay endpoint, not a resource of its own. */
export function preferenceUrl(processId: string): string {
  return `/api/v1/processes/${encodeURIComponent(processId)}/diagram-overlay/preference`;
}

/** The cache key of the preference; `save` writes under the same one. */
function preferenceKey(processId: string | undefined) {
  return ["processes", processId, "diagram-overlay", "preference"] as const;
}

export function useGrcDiagramPreference(
  processId: string | undefined,
): UseGrcDiagramPreferenceResult {
  const queryClient = useQueryClient();

  // [OP-245 · Shape A] The load attempt runs through `@tanstack/react-query`
  // instead of an effect that mirrored the preference into state (pattern
  // from Wave 7b). Without a process reference there is no endpoint one
  // could ask — then the query is disabled, and `settled` stays false:
  // "not asked" is not "nothing found".
  // A failure stays silent (see header): the query's error state is not
  // passed to the outside, `isFetched` still becomes true.
  const { data, isFetched } = useQuery<GrcDiagramPreference | null>({
    queryKey: preferenceKey(processId),
    enabled: Boolean(processId),
    queryFn: async ({ signal }) => {
      // `enabled` switches it off; the check here only narrows the type.
      if (!processId) return null;
      const res = await fetch(preferenceUrl(processId), { signal });
      if (!res.ok) throw new Error(`preference ${String(res.status)}`);
      const json: unknown = await res.json();
      const body = (json as { data?: Partial<GrcDiagramPreference> }).data;
      if (!body) return null;
      return {
        activeView: (body.activeView ?? null) as GrcViewId | null,
        frameworkCode: body.frameworkCode ?? null,
      };
    },
  });

  // The state last sent, so that a repeated change to the same value (view
  // selection in two tabs of the same page) does not write twice.
  const lastSent = useRef<string | undefined>(undefined);

  const save = useCallback(
    (next: GrcDiagramPreference) => {
      if (!processId) return;
      const body = JSON.stringify({
        activeView: next.activeView,
        frameworkCode: next.frameworkCode,
      });
      if (lastSent.current === body) return;
      lastSent.current = body;
      // Our own choice lands in the cache immediately — under the same key
      // the query above reads — instead of in a mirrored state.
      queryClient.setQueryData<GrcDiagramPreference | null>(
        preferenceKey(processId),
        next,
      );
      void fetch(preferenceUrl(processId), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
      }).catch(() => {
        // Deliberately silent — see header. The next change tries again,
        // because `lastSent` then carries a different value.
      });
    },
    [processId, queryClient],
  );

  return { preference: data ?? undefined, settled: isFetched, save };
}
