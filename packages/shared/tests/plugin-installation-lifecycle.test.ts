// [OP-522] Activation and deactivation of plugin installations, and the
// retention period of the plugin execution log.

import { describe, it, expect } from "vitest";
import {
  PLUGIN_LOG_RETENTION_DEFAULT_DAYS,
  canTransitionPluginInstallation,
  pluginInstallationRunsHooks,
  pluginLogRetentionDays,
  updatePluginInstallationSchema,
  updatePluginLogRetentionSchema,
} from "../src/schemas/extension";

describe("plugin installation status", () => {
  it("switches an installation off and on again", () => {
    expect(canTransitionPluginInstallation("active", "disabled")).toBe(true);
    expect(canTransitionPluginInstallation("disabled", "active")).toBe(true);
  });

  it("lets an administrator recover or switch off a failing installation", () => {
    expect(canTransitionPluginInstallation("error", "active")).toBe(true);
    expect(canTransitionPluginInstallation("error", "disabled")).toBe(true);
  });

  it("refuses everything else, including unknown source states", () => {
    expect(canTransitionPluginInstallation("active", "active")).toBe(false);
    expect(canTransitionPluginInstallation("disabled", "disabled")).toBe(false);
    expect(canTransitionPluginInstallation("uninstalled", "active")).toBe(
      false,
    );
    for (const from of ["active", "disabled", "error"]) {
      expect(canTransitionPluginInstallation(from, "error" as never)).toBe(
        false,
      );
    }
  });

  it("runs hooks only for an active installation", () => {
    expect(pluginInstallationRunsHooks("active")).toBe(true);
    expect(pluginInstallationRunsHooks("disabled")).toBe(false);
    expect(pluginInstallationRunsHooks("error")).toBe(false);
  });

  it("accepts only the administrator's targets in a PATCH", () => {
    expect(
      updatePluginInstallationSchema.safeParse({ status: "disabled" }).success,
    ).toBe(true);
    expect(
      updatePluginInstallationSchema.safeParse({ status: "error" }).success,
    ).toBe(false);
  });
});

describe("plugin execution log retention", () => {
  it("reads the organisation's period", () => {
    expect(
      pluginLogRetentionDays({ pluginExecutionLogRetentionDays: 90 }),
    ).toBe(90);
  });

  it("uses the default when unset or damaged", () => {
    expect(PLUGIN_LOG_RETENTION_DEFAULT_DAYS).toBe(365);
    for (const settings of [
      null,
      undefined,
      {},
      { pluginExecutionLogRetentionDays: 7 },
      { pluginExecutionLogRetentionDays: 5000 },
      { pluginExecutionLogRetentionDays: 45.5 },
      { pluginExecutionLogRetentionDays: "90" },
    ]) {
      expect(pluginLogRetentionDays(settings)).toBe(365);
    }
  });

  it("validates the range 30 to 3650 days", () => {
    expect(
      updatePluginLogRetentionSchema.safeParse({ retentionDays: 30 }).success,
    ).toBe(true);
    expect(
      updatePluginLogRetentionSchema.safeParse({ retentionDays: 3650 }).success,
    ).toBe(true);
    expect(
      updatePluginLogRetentionSchema.safeParse({ retentionDays: 29 }).success,
    ).toBe(false);
    expect(
      updatePluginLogRetentionSchema.safeParse({ retentionDays: 3651 }).success,
    ).toBe(false);
  });
});
