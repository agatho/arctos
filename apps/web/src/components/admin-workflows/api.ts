"use client";

// [OP-470] Client helpers shared by the platform administration workflow
// pages (approvals, review cycles, content requests, data links, data
// quality, messaging, reminders).

import { useQuery } from "@tanstack/react-query";
import {
  ApiRequestError,
  apiErrorFromBody,
  fetchAllPages,
} from "@/lib/api-client";

interface ApiResult<T> {
  ok: boolean;
  data: T | null;
  /**
   * [OP-506] The failure, for `useApiErrorMessage()` to put in the reader's
   * language: an `ApiRequestError` with the problem codes, or the network
   * error. Never the server's text.
   */
  error: ApiRequestError | Error | null;
}

/** Send JSON and read `{ data }` or a problem+json body. */
export async function sendJson<T = unknown>(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as {
      data?: T;
    } | null;
    if (res.ok)
      return { ok: true, data: (json?.data ?? null) as T | null, error: null };
    return {
      ok: false,
      data: null,
      error: apiErrorFromBody(res.status, json, url),
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
}

interface WorkflowEntityTypeInfo {
  type: string;
  module: string | null;
  hasOwner: boolean;
  fields: Array<{ name: string; kind: string }>;
}

/** Entity types and fields the workflow routes accept. */
export function useWorkflowEntities() {
  return useQuery<WorkflowEntityTypeInfo[]>({
    queryKey: ["workflow-entities"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch("/api/v1/workflow-entities");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as WorkflowEntityTypeInfo[];
    },
  });
}

export interface OrgUser {
  id: string;
  name: string | null;
  email: string;
}

/** Members of the current organisation (picker projection). */
export function useOrgUsers() {
  return useQuery<OrgUser[]>({
    queryKey: ["admin-workflows", "users"],
    staleTime: 60_000,
    queryFn: () => fetchAllPages<OrgUser>("/api/v1/users"),
  });
}
