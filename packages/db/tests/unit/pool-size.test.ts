// [OP-440] Pool sizes come from the environment, with the old values as
// defaults and a fallback for anything that is not a sane integer.
import { afterEach, describe, expect, it, vi } from "vitest";
import { poolSize } from "../../src/pool-size";

describe("poolSize", () => {
  afterEach(() => vi.restoreAllMocks());

  it("uses the fallback when the variable is unset or empty", () => {
    expect(poolSize({}, "DB_POOL_MAX", 10)).toBe(10);
    expect(poolSize({ DB_POOL_MAX: "" }, "DB_POOL_MAX", 10)).toBe(10);
    expect(poolSize({ DB_POOL_MAX: "  " }, "DB_POOL_MAX", 10)).toBe(10);
  });

  it("reads a valid size", () => {
    expect(poolSize({ DB_POOL_MAX: "5" }, "DB_POOL_MAX", 10)).toBe(5);
    expect(poolSize({ DB_POOL_MAX: " 15 " }, "DB_POOL_MAX", 10)).toBe(15);
    expect(poolSize({ DB_POOL_MAX: "200" }, "DB_POOL_MAX", 10)).toBe(200);
  });

  it("falls back, with a warning, on anything else", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bad of ["0", "-3", "2.5", "abc", "201", "1e3"]) {
      expect(poolSize({ DB_POOL_MAX: bad }, "DB_POOL_MAX", 10)).toBe(10);
    }
    expect(warn).toHaveBeenCalledTimes(6);
    expect(warn.mock.calls[0]?.[0]).toContain("DB_POOL_MAX");
  });
});
