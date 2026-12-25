"use client";

/**
 * The data path to the GRC diagram layer.
 *
 * `decorateGrc` has been wired up since `STUFE2-C-ABSCHLUSS.md` §1.3 but
 * never received data: the endpoint from plan §3.3.6 was missing, so no page
 * passed a data set through, and the 23 layers were invisible. This hook
 * fetches it — **one** call, not four, and without any conversion in the
 * browser: the response already is `GrcOverlayData`.
 *
 * Three decisions that are not obvious:
 *
 * - **`enabled` switches off the call, not just the display.** As long as
 *   nobody wants to see a GRC view, the page should not trigger a query
 *   either; the four existing badge routes then run as before.
 * - **A failure is not an empty data set.** `data` stays `undefined`, and
 *   the surface keeps drawing its HTML badges. An empty data set would mean
 *   "no risks, no controls" — that is a statement, and a false one.
 * - **No polling.** `ttlSeconds` is in the response and the legend's header
 *   line names `computedAt`; anyone who wants a fresher state reloads.
 *   A diagram that changes underneath someone while they are reading it is
 *   the worse property in an audit tool.
 */

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import type { GrcOverlayData } from "@grc/bpmn/grc";

export interface UseGrcOverlayResult {
  data: GrcOverlayData | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useGrcOverlay(
  processId: string | undefined,
  options: { enabled?: boolean; versionId?: string | undefined } = {},
): UseGrcOverlayResult {
  const enabled = options.enabled ?? true;
  const versionId = options.versionId;
  const active = Boolean(processId) && enabled;

  // [OP-245 · Shape A] The fetch runs via `@tanstack/react-query` instead of
  // via an effect that mirrored data, loading and error state (pattern from
  // Wave 7b). `enabled` switches off the call as before; process and version
  // are part of the key; the query's abort signal replaces the own
  // `AbortController`. The three decisions in the header apply unchanged:
  // without `active` there is no data, no error and no loading, a failure
  // yields `data === undefined`, and there is no polling.
  const {
    data: loaded,
    error: queryError,
    isFetching,
    refetch,
  } = useQuery<GrcOverlayData>({
    queryKey: ["processes", processId, "diagram-overlay", versionId ?? null],
    enabled: active,
    queryFn: async ({ signal }) => {
      const query = versionId
        ? `?version=${encodeURIComponent(versionId)}`
        : "";
      const res = await fetch(
        `/api/v1/processes/${processId}/diagram-overlay${query}`,
        { signal },
      );
      if (!res.ok) throw new Error(`overlay ${String(res.status)}`);
      const json: unknown = await res.json();
      const payload = (json as { data?: GrcOverlayData }).data;
      // `computedAt` is a mandatory field of the contract. If it is missing,
      // the response is not the data set it claims to be — then better to
      // draw nothing than to claim a state nobody knows.
      if (!payload || typeof payload.computedAt !== "string") {
        throw new Error("overlay payload without computedAt");
      }
      return payload;
    },
  });

  const reload = useCallback(() => {
    // As before: without a process reference or when disabled, `reload`
    // triggers nothing — `refetch` would otherwise load a disabled query
    // anyway.
    if (!active) return;
    void refetch();
  }, [active, refetch]);

  const error =
    active && queryError
      ? queryError instanceof Error
        ? queryError.message
        : "overlay failed"
      : null;

  return {
    data: active && !queryError ? loaded : undefined,
    loading: active && isFetching,
    error,
    reload,
  };
}
