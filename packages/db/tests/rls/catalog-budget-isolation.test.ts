import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestDb,
  createAppDb,
  setRlsContext,
  clearRlsContext,
  requireRow,
  requireAt,
} from "../helpers";

/**
 * RLS Cross-Tenant Isolation Tests — Catalog Activation, Budget & Cost Entry
 *
 * Verifies that:
 * - Org B cannot see Org A's active catalog activations
 * - Org B cannot see Org A's budgets or cost entries
 * - Each org sees only its own data when RLS context is set
 *
 * RLS policy status (verified):
 * - org_active_catalog: RLS enabled + forced, policy "org_active_catalog_rls_org"
 * - grc_budget:         RLS enabled, policy "grc_budget_org_isolation"
 * - grc_cost_entry:     RLS enabled, policy "grc_cost_entry_org_isolation"
 */

let adminDb: ReturnType<typeof createTestDb>;
let appDb: ReturnType<typeof createAppDb>;
let orgAId: string;
let orgBId: string;
let userAId: string;
let userBId: string;
let catalogId: string;
let activeCatalogId: string;
let budgetId: string;
let costEntryId: string;
const suffix = Date.now();

describe("RLS Catalog, Budget & Cost Entry Isolation", () => {
  beforeAll(async () => {
    adminDb = createTestDb();

    // Ensure grc_app role exists
    await adminDb.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- [ARCTOS-FULL-2026-08-31 / WP2 · S01-04, S01-08] Der pauschale GRANT
      -- oben erfasst auch die Auth.js-Token-Tabellen (deny-all seit Migration
      -- 0392) und die Materialized Views (kein security_invoker moeglich,
      -- Migration 0393). Ohne diesen REVOKE hebt er genau die Kontrollen
      -- wieder auf, die tenant-isolation-systemtest.test.ts prueft — ein
      -- spaeter laufender Test faende sie dann geoeffnet vor.
      REVOKE ALL ON public.session, public.account, public.verification_token
        FROM grc_app;
      DO $revoke_mv$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind = 'm' LOOP
          EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
        END LOOP;
      END $revoke_mv$;
    `);

    appDb = createAppDb();

    // Create two test organizations
    const orgA = requireRow(
      await adminDb.client`
      INSERT INTO organization (name, type, country)
      VALUES (${"RLS Catalog Org A " + suffix}, 'subsidiary', 'DEU')
      RETURNING id
    `,
      "orgA",
    );
    const orgB = requireRow(
      await adminDb.client`
      INSERT INTO organization (name, type, country)
      VALUES (${"RLS Catalog Org B " + suffix}, 'subsidiary', 'AUT')
      RETURNING id
    `,
      "orgB",
    );
    orgAId = orgA.id;
    orgBId = orgB.id;

    // Create two test users
    const uA = requireRow(
      await adminDb.client`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${"rls-cat-a-" + suffix + "@test.dev"}, 'Cat User A', 'x')
      RETURNING id
    `,
      "uA",
    );
    const uB = requireRow(
      await adminDb.client`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${"rls-cat-b-" + suffix + "@test.dev"}, 'Cat User B', 'x')
      RETURNING id
    `,
      "uB",
    );
    userAId = uA.id;
    userBId = uB.id;

    // Assign roles
    await adminDb.client`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES (${userAId}, ${orgAId}, 'admin'), (${userBId}, ${orgBId}, 'admin')
    `;

    // Get a real catalog ID for FK reference. The Integration Tests CI job
    // doesn't run the seed step (unlike the DB Migration job), so catalog
    // may be empty here — insert a minimal placeholder on demand.
    const existing = await adminDb.client<{ id: string }[]>`
      SELECT id FROM catalog LIMIT 1
    `;
    if (existing.length > 0) {
      catalogId = requireAt(existing, 0, "existing").id;
    } else {
      const cat = requireRow(
        await adminDb.client<{ id: string }[]>`
        INSERT INTO catalog (name, catalog_type, source, scope, version)
        VALUES (${"RLS Test Catalog " + suffix}, 'control', 'rls-test', 'platform', '1.0.0')
        RETURNING id
      `,
        "cat",
      );
      catalogId = cat.id;
    }

    // --- Seed test data for Org A ---

    // Activate a catalog for Org A
    const ac = requireRow(
      await adminDb.client`
      INSERT INTO org_active_catalog (org_id, catalog_type, catalog_id, enforcement_level)
      VALUES (${orgAId}, 'control', ${catalogId}, 'mandatory')
      RETURNING id
    `,
      "ac",
    );
    activeCatalogId = ac.id;

    // Create a budget for Org A
    const b = requireRow(
      await adminDb.client`
      INSERT INTO grc_budget (org_id, year, total_amount, currency, status, name, created_by)
      VALUES (${orgAId}, 2026, 50000.00, 'EUR', 'draft', ${"RLS Test Budget " + suffix}, ${userAId})
      RETURNING id
    `,
      "b",
    );
    budgetId = b.id;

    // Create a cost entry for Org A
    const ce = requireRow(
      await adminDb.client`
      INSERT INTO grc_cost_entry (org_id, entity_type, entity_id, cost_category, cost_type, amount, currency, period_start, period_end, created_by)
      VALUES (${orgAId}, 'budget', ${budgetId}, 'tools', 'actual', 12500.00, 'EUR', '2026-01-01', '2026-12-31', ${userAId})
      RETURNING id
    `,
      "ce",
    );
    costEntryId = ce.id;
  });

  afterAll(async () => {
    // Disable audit triggers for clean teardown
    await adminDb.client.unsafe(`SET session_replication_role = 'replica'`);

    // Generic teardown: drop rows from every tenant-scoped table before
    // removing the organization. Avoids FK-cascade order churn as new
    // tables are added. Explicit user-level cleanup comes after because
    // audit_log has a user_id FK too.
    await adminDb.client.unsafe(
      `DO $$
       DECLARE
         t text;
       BEGIN
         FOR t IN
           SELECT DISTINCT c.table_name FROM information_schema.columns c JOIN information_schema.tables tbl_meta ON tbl_meta.table_schema = c.table_schema AND tbl_meta.table_name = c.table_name AND tbl_meta.table_type = 'BASE TABLE'
           WHERE c.table_schema = 'public' AND c.column_name = 'org_id'
             AND c.table_name NOT IN ('organization')
         LOOP
           EXECUTE format('DELETE FROM %I WHERE org_id IN ($1, $2)', t)
             USING '${orgAId}'::uuid, '${orgBId}'::uuid;
         END LOOP;
       END $$;`,
    );
    await adminDb.client.unsafe(`
      DELETE FROM audit_log WHERE user_id IN ('${userAId}', '${userBId}');
      DELETE FROM "user" WHERE id IN ('${userAId}', '${userBId}');
      DELETE FROM organization WHERE id IN ('${orgAId}', '${orgBId}');
    `);

    // Re-enable triggers and rules
    await adminDb.client.unsafe(`SET session_replication_role = 'origin'`);

    await appDb.client.end();
    await adminDb.client.end();
  });

  // ─── Catalog Activation Isolation ─────────────────────────────────────

  describe("Catalog Activation Isolation", () => {
    it("Org B cannot see Org A's active catalogs", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT id FROM org_active_catalog WHERE id = ${activeCatalogId}
      `;
      expect(result).toHaveLength(0);
      await clearRlsContext(appDb.client);
    });

    it("Org B sees 0 active catalogs (none activated for Org B)", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT count(*)::int AS cnt FROM org_active_catalog
      `;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
      await clearRlsContext(appDb.client);
    });

    it("Org A sees its own active catalog", async () => {
      await setRlsContext(appDb.client, orgAId, userAId);
      const result = await appDb.client`
        SELECT id, catalog_type, enforcement_level FROM org_active_catalog
      `;
      expect(result).toHaveLength(1);
      expect(requireAt(result, 0, "result").id).toBe(activeCatalogId);
      expect(requireAt(result, 0, "result").catalog_type).toBe("control");
      expect(requireAt(result, 0, "result").enforcement_level).toBe(
        "mandatory",
      );
      await clearRlsContext(appDb.client);
    });

    // [ARCTOS-FULL-2026-08-31 / WP2 · S01-18] Diese Erwartung hat sich
    // geaendert. Sie lautete: "RLS policies cast app.current_org_id to UUID;
    // an empty/unset value causes a cast error, which effectively denies
    // access — correct behavior." Eine Exception ist aber KEINE
    // Zugriffskontrolle, sondern ein Verfuegbarkeitsdefekt: 445 Tabellen
    // trugen mindestens eine Policy, die den GUC ohne NULLIF-Guard nach
    // ::uuid castet, und weil alle Policies PERMISSIVE sind und per OR
    // ausgewertet werden, genuegte eine davon, um die ganze Abfrage mit
    // HTTP 500 scheitern zu lassen. Die gesamte Zwei-Pool-Konstruktion in
    // packages/db existierte nur, um das zu umschiffen.
    // Migration 0397 bringt jede Policy auf die NULLIF-Form: der Ausdruck
    // ist bei jedem GUC-Zustand definiert, ein fehlender Kontext liefert
    // NULL und damit ZERO ROWS. Fail-closed bleibt es — jetzt ohne Fehler.
    it("without RLS context, non-superuser sees zero active catalogs (no error)", async () => {
      await clearRlsContext(appDb.client);
      const result =
        await appDb.client`SELECT count(*)::int AS cnt FROM org_active_catalog`;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
    });
  });

  // ─── Budget Isolation ─────────────────────────────────────────────────

  describe("Budget Isolation", () => {
    it("Org B cannot see Org A's budgets", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT id FROM grc_budget WHERE id = ${budgetId}
      `;
      expect(result).toHaveLength(0);
      await clearRlsContext(appDb.client);
    });

    it("Org B sees 0 budgets", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT count(*)::int AS cnt FROM grc_budget
      `;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
      await clearRlsContext(appDb.client);
    });

    it("Org A sees its own budget", async () => {
      await setRlsContext(appDb.client, orgAId, userAId);
      const result = await appDb.client`
        SELECT id, year, total_amount, status, name FROM grc_budget
      `;
      expect(result).toHaveLength(1);
      expect(requireAt(result, 0, "result").id).toBe(budgetId);
      expect(requireAt(result, 0, "result").year).toBe(2026);
      expect(requireAt(result, 0, "result").status).toBe("draft");
      await clearRlsContext(appDb.client);
    });

    // [WP2 · S01-18] siehe die Begruendung bei den Katalogen oben.
    it("without RLS context, non-superuser sees zero budgets (no error)", async () => {
      await clearRlsContext(appDb.client);
      const result =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_budget`;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
    });
  });

  // ─── Cost Entry Isolation ─────────────────────────────────────────────

  describe("Cost Entry Isolation", () => {
    it("Org B cannot see Org A's cost entries", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT id FROM grc_cost_entry WHERE id = ${costEntryId}
      `;
      expect(result).toHaveLength(0);
      await clearRlsContext(appDb.client);
    });

    it("Org B sees 0 cost entries", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);
      const result = await appDb.client`
        SELECT count(*)::int AS cnt FROM grc_cost_entry
      `;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
      await clearRlsContext(appDb.client);
    });

    it("Org A sees its own cost entry", async () => {
      await setRlsContext(appDb.client, orgAId, userAId);
      const result = await appDb.client`
        SELECT id, entity_type, cost_category, cost_type, amount FROM grc_cost_entry
      `;
      expect(result).toHaveLength(1);
      expect(requireAt(result, 0, "result").id).toBe(costEntryId);
      expect(requireAt(result, 0, "result").entity_type).toBe("budget");
      expect(requireAt(result, 0, "result").cost_category).toBe("tools");
      expect(requireAt(result, 0, "result").cost_type).toBe("actual");
      await clearRlsContext(appDb.client);
    });

    // [WP2 · S01-18] siehe die Begruendung bei den Katalogen oben.
    it("without RLS context, non-superuser sees zero cost entries (no error)", async () => {
      await clearRlsContext(appDb.client);
      const result =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_cost_entry`;
      expect(requireAt(result, 0, "result").cnt).toBe(0);
    });
  });

  // ─── Cross-table consistency ──────────────────────────────────────────

  describe("Cross-table consistency", () => {
    it("Org A sees all its data across catalog, budget, and cost tables", async () => {
      await setRlsContext(appDb.client, orgAId, userAId);

      const catalogs =
        await appDb.client`SELECT count(*)::int AS cnt FROM org_active_catalog`;
      const budgets =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_budget`;
      const costs =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_cost_entry`;

      expect(requireAt(catalogs, 0, "catalogs").cnt).toBe(1);
      expect(requireAt(budgets, 0, "budgets").cnt).toBe(1);
      expect(requireAt(costs, 0, "costs").cnt).toBe(1);

      await clearRlsContext(appDb.client);
    });

    it("Org B sees nothing across catalog, budget, and cost tables", async () => {
      await setRlsContext(appDb.client, orgBId, userBId);

      const catalogs =
        await appDb.client`SELECT count(*)::int AS cnt FROM org_active_catalog`;
      const budgets =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_budget`;
      const costs =
        await appDb.client`SELECT count(*)::int AS cnt FROM grc_cost_entry`;

      expect(requireAt(catalogs, 0, "catalogs").cnt).toBe(0);
      expect(requireAt(budgets, 0, "budgets").cnt).toBe(0);
      expect(requireAt(costs, 0, "costs").cnt).toBe(0);

      await clearRlsContext(appDb.client);
    });

    it("superuser (grc) bypasses RLS and sees all test data", async () => {
      const catalogs = await adminDb.client`
        SELECT count(*)::int AS cnt FROM org_active_catalog WHERE id = ${activeCatalogId}
      `;
      const budgets = await adminDb.client`
        SELECT count(*)::int AS cnt FROM grc_budget WHERE id = ${budgetId}
      `;
      const costs = await adminDb.client`
        SELECT count(*)::int AS cnt FROM grc_cost_entry WHERE id = ${costEntryId}
      `;

      expect(requireAt(catalogs, 0, "catalogs").cnt).toBe(1);
      expect(requireAt(budgets, 0, "budgets").cnt).toBe(1);
      expect(requireAt(costs, 0, "costs").cnt).toBe(1);
    });
  });
});
