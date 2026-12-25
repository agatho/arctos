// @vitest-environment jsdom
// [OP-518] Sidebar entries of a disabled module are hidden, except for
// admins; nothing is hidden while the module list loads or failed.
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const ctx = vi.hoisted(() => ({
  value: {
    configs: [] as Array<{ moduleKey: string; uiStatus: string }>,
    loading: false,
    error: null as string | null,
  },
}));

vi.mock("@/hooks/use-module-config", () => ({
  useAllModuleConfigs: () => ctx.value,
}));

import {
  isModuleShown,
  useHiddenNavModules,
} from "@/components/layout/nav-module-filter";

describe("useHiddenNavModules", () => {
  const configs = [
    { moduleKey: "isms", uiStatus: "enabled" },
    { moduleKey: "bpm", uiStatus: "disabled" },
    { moduleKey: "esg", uiStatus: "preview" },
  ];

  it("hides disabled modules for non-admins only", () => {
    ctx.value = { configs, loading: false, error: null };
    const owner = renderHook(() => useHiddenNavModules(["process_owner"]));
    expect([...owner.result.current]).toEqual(["bpm"]);
    expect(isModuleShown(owner.result.current, "bpm")).toBe(false);
    expect(isModuleShown(owner.result.current, "isms")).toBe(true);
    expect(isModuleShown(owner.result.current, undefined)).toBe(true);

    const admin = renderHook(() => useHiddenNavModules(["admin"]));
    expect(admin.result.current.size).toBe(0);
  });

  it("hides nothing while loading or after an error", () => {
    ctx.value = { configs, loading: true, error: null };
    expect(
      renderHook(() => useHiddenNavModules(["viewer"])).result.current.size,
    ).toBe(0);
    ctx.value = { configs, loading: false, error: "boom" };
    expect(
      renderHook(() => useHiddenNavModules(["viewer"])).result.current.size,
    ).toBe(0);
  });
});
