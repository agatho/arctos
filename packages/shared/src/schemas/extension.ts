import { z } from "zod";

// ── Sprint 58: Extension und Plugin Architecture ──

// Plugin
export const createPluginSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().min(1).max(255),
  description: z.string().max(5000).optional(),
  version: z.string().min(1).max(50),
  author: z.string().max(255).optional(),
  authorUrl: z.string().url().max(500).optional(),
  repositoryUrl: z.string().url().max(500).optional(),
  category: z
    .enum([
      "general",
      "compliance",
      "risk",
      "reporting",
      "integration",
      "automation",
      "security",
      "analytics",
    ])
    .default("general"),
  tags: z.array(z.string().max(50)).max(20).default([]),
  iconUrl: z.string().url().max(500).optional(),
  entryPoint: z.string().min(1).max(500),
  // F#9 (overnight 2026-05-18): the `native` executionMode would run
  // plugin code directly in the worker process — and no sandbox engine
  // is wired today. Until a real runtime ships (wasmtime / vm2 /
  // isolated-vm), the API refuses `native` here. The DB schema keeps
  // the column wide so existing demo seeds load, but the constraint at
  // the API boundary stops a pilot from installing arbitrary code.
  executionMode: z.enum(["wasm", "isolated"]).default("wasm"),
  permissions: z.array(z.string().max(100)).max(50).default([]),
  configSchema: z.record(z.string(), z.unknown()).default({}),
  minPlatformVersion: z.string().max(20).optional(),
  maxPlatformVersion: z.string().max(20).optional(),
});

export const updatePluginSchema = createPluginSchema
  .partial()
  .omit({ key: true });

// Plugin Installation
export const installPluginSchema = z.object({
  pluginId: z.string().guid(),
  config: z.record(z.string(), z.unknown()).default({}),
  hookBindings: z
    .array(
      z.object({
        hookKey: z.string().max(150),
        priority: z.number().int().min(0).max(1000).default(100),
        enabled: z.boolean().default(true),
      }),
    )
    .max(100)
    .default([]),
});

// [OP-522] Lifecycle of an installation. `error` is set by the worker's
// plugin health check when an installation keeps failing; an administrator
// switches an installation off (`disabled`) and on again (`active`). Only an
// `active` installation runs its hooks. Uninstalling deletes the row and is
// not a status.
type PluginInstallationStatus = "active" | "disabled" | "error";

const PLUGIN_INSTALLATION_TRANSITIONS: Record<
  PluginInstallationStatus,
  readonly PluginInstallationStatus[]
> = {
  active: ["disabled"],
  disabled: ["active"],
  // A failing installation is switched back on once fixed, or off for good.
  error: ["active", "disabled"],
};

/** [OP-522] Whether `from -> to` is an allowed status change. */
export function canTransitionPluginInstallation(
  from: string,
  to: PluginInstallationStatus,
): boolean {
  const allowed =
    PLUGIN_INSTALLATION_TRANSITIONS[from as PluginInstallationStatus];
  return allowed ? allowed.includes(to) : false;
}

/**
 * [OP-522] Whether an installation in this status runs its hooks. Every
 * place that executes plugin hooks must ask this first; a disabled or
 * failing installation runs nothing.
 */
export function pluginInstallationRunsHooks(status: string): boolean {
  return status === "active";
}

export const updatePluginInstallationSchema = z.object({
  // [OP-522] Only an administrator's targets; `error` is the health check's.
  status: z.enum(["active", "disabled"]).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  hookBindings: z
    .array(
      z.object({
        hookKey: z.string().max(150),
        priority: z.number().int().min(0).max(1000).default(100),
        enabled: z.boolean().default(true),
      }),
    )
    .max(100)
    .optional(),
});

// [OP-522] Retention of the plugin execution log. The log outlives an
// uninstalled installation (installation_id becomes NULL) and is removed by
// the nightly cron `plugin-execution-log-retention` once it is older than the
// organisation's period, stored in `organization.settings` under
// PLUGIN_LOG_RETENTION_SETTING_KEY.
export const PLUGIN_LOG_RETENTION_SETTING_KEY =
  "pluginExecutionLogRetentionDays";
export const PLUGIN_LOG_RETENTION_DEFAULT_DAYS = 365;
const PLUGIN_LOG_RETENTION_MIN_DAYS = 30;
const PLUGIN_LOG_RETENTION_MAX_DAYS = 3650;

export const updatePluginLogRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(PLUGIN_LOG_RETENTION_MIN_DAYS)
    .max(PLUGIN_LOG_RETENTION_MAX_DAYS),
});

/**
 * [OP-522] The retention period in days an organisation's settings
 * prescribe; the default when unset or out of range, so a damaged setting
 * can never widen the deletion.
 */
export function pluginLogRetentionDays(settings: unknown): number {
  if (settings && typeof settings === "object") {
    const raw = (settings as Record<string, unknown>)[
      PLUGIN_LOG_RETENTION_SETTING_KEY
    ];
    const parsed = updatePluginLogRetentionSchema.safeParse({
      retentionDays: raw,
    });
    if (parsed.success) return parsed.data.retentionDays;
  }
  return PLUGIN_LOG_RETENTION_DEFAULT_DAYS;
}

// Plugin Setting
export const updatePluginSettingSchema = z.object({
  key: z.string().min(1).max(100),
  value: z.unknown(),
  isSecret: z.boolean().default(false),
});

export const bulkUpdatePluginSettingsSchema = z.object({
  settings: z
    .array(
      z.object({
        key: z.string().min(1).max(100),
        value: z.unknown(),
        isSecret: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(100),
});

// Marketplace
export const createMarketplaceListingSchema = z.object({
  pluginId: z.string().guid(),
  title: z.string().min(1).max(255),
  shortDescription: z.string().max(500).optional(),
  longDescription: z.string().max(10000).optional(),
  screenshots: z.array(z.string().url().max(500)).max(10).default([]),
  pricingModel: z
    .enum(["free", "freemium", "paid", "subscription"])
    .default("free"),
  priceMonthly: z.number().int().min(0).optional(),
  priceYearly: z.number().int().min(0).optional(),
});

export const updateMarketplaceListingSchema = createMarketplaceListingSchema
  .partial()
  .omit({ pluginId: true });

export type CreatePluginInput = z.infer<typeof createPluginSchema>;
export type UpdatePluginInput = z.infer<typeof updatePluginSchema>;
export type InstallPluginInput = z.infer<typeof installPluginSchema>;
export type UpdatePluginInstallationInput = z.infer<
  typeof updatePluginInstallationSchema
>;
export type UpdatePluginSettingInput = z.infer<
  typeof updatePluginSettingSchema
>;
export type CreateMarketplaceListingInput = z.infer<
  typeof createMarketplaceListingSchema
>;
export type UpdateMarketplaceListingInput = z.infer<
  typeof updateMarketplaceListingSchema
>;
