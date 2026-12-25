// [OP-484] Real route-chain test for POST /api/v1/vendors/:id/dd/invite and
// GET /api/v1/vendors/:id/dd-sessions, under the non-superuser runtime role
// grc_app.
//
// THE DEFECTS. Nothing in the product invited a supplier to a questionnaire:
// the vendor page created a legacy record, the invite route mailed nothing
// and kept the portal token in plaintext, and no route listed a vendor's
// sessions.
//
// WHAT THIS TEST PROVES: under RLS the invitation creates the session and
// queues the supplier's mail on the same transaction, the token is stored
// only as its hash, and the vendor's session list shows the session without
// any token column.
//
// [OP-485] The supplier then answers through the portal routes: evidence is
// demanded for a "yes" that asks for it and not for a "no", and a required
// question hidden by its condition does not block the submission.
//
// [OP-491] The reviewer then sends the submitted questionnaire back with a
// clarification request: the token is rotated (the old link stops working),
// the portal shows the open request, re-submitting resolves it, the results
// list every question, and accepting records the assessment on the vendor.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) like the other files in
// this directory — see vitest.rls.config.ts.

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import postgres from "postgres";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";

import {
  db,
  requestClient,
  requestDbStorage,
  baseDb,
  type RequestDbStore,
} from "@grc/db";

const h = vi.hoisted(() => ({
  sessionUserId: "",
  sessionEmail: "" as string | null,
  sessionName: "" as string | null,
  currentOrgId: "" as string | null,
  roles: [] as Array<{ orgId: string; role: string }>,
  afterCbs: [] as Array<() => unknown | Promise<unknown>>,
}));

vi.mock("@/auth", () => ({
  auth: async () =>
    h.sessionUserId
      ? {
          user: {
            id: h.sessionUserId,
            email: h.sessionEmail,
            name: h.sessionName,
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] no fallback: setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let userId = "";
let vendorId = "";
let templateId = "";
let portalToken = "";
let qCert = "";
let qTraining = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  const cbs = h.afterCbs.splice(0);
  for (const cb of cbs) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

describe("OP-484 supplier invitation under grc_app", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- Same restore as the other files in this directory: the blanket GRANT
      -- above would otherwise permanently lift the deny-all on the Auth.js
      -- token tables (0392) and the materialized views (0393).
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

    await suClient.unsafe(`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('tprm', 'TPRM', 'TPRM', 9) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP484 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op484-${suffix}@test.dev', 'OP484 Vendor Lead', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'tprm', 'enabled', true);`);

    const [v] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO vendor (org_id, name) VALUES ('${orgId}', 'Cloud Host') RETURNING id`,
    );
    vendorId = v!.id;
    const [t] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_template (org_id, name, status)
       VALUES ('${orgId}', 'Cloud review', 'published') RETURNING id`,
    );
    templateId = t!.id;
    const [sec] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_section (template_id, title_de, title_en)
       VALUES ('${templateId}', 'Sicherheit', 'Security') RETURNING id`,
    );
    const [cert] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_question
         (section_id, question_type, question_de, question_en,
          is_required, is_evidence_required, sort_order)
       VALUES ('${sec!.id}', 'yes_no', 'Zertifiziert?', 'Certified?',
               true, true, 0) RETURNING id`,
    );
    qCert = cert!.id;
    const [training] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_question
         (section_id, question_type, question_de, question_en,
          is_required, sort_order)
       VALUES ('${sec!.id}', 'yes_no', 'Training mit unseren Daten?',
               'Training on our data?', true, 1) RETURNING id`,
    );
    qTraining = training!.id;
    await suClient.unsafe(
      `INSERT INTO questionnaire_question
         (section_id, question_type, question_de, question_en,
          is_required, conditional_on, sort_order)
       VALUES ('${sec!.id}', 'text', 'Welche Modelle?', 'Which models?', true,
               '{"questionId":"${qTraining}","operator":"eq","value":"true"}'::jsonb,
               2)`,
    );

    h.sessionUserId = userId;
    h.sessionEmail = `op484-${suffix}@test.dev`;
    h.sessionName = "OP484 Vendor Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      // Triggers (and with them FK cascades) are off in replica mode.
      await suClient.unsafe(
        `DELETE FROM dd_response WHERE session_id IN
           (SELECT id FROM dd_session WHERE org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM questionnaire_question WHERE section_id IN
           (SELECT s.id FROM questionnaire_section s
              JOIN questionnaire_template t ON t.id = s.template_id
             WHERE t.org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM questionnaire_section WHERE template_id IN
           (SELECT id FROM questionnaire_template WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "dd_clarification_request",
        "email_delivery",
        "dd_session",
        "vendor_due_diligence",
        "questionnaire_template",
        "vendor",
        "module_config",
        "user_organization_role",
        "role_permission",
        "audit_log",
      ]) {
        if (table === "role_permission") {
          await suClient.unsafe(
            `DELETE FROM role_permission WHERE role_id IN
               (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
          );
          await suClient.unsafe(
            `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
          );
          continue;
        }
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    if (userId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("invites, queues the mail, stores only the hash and lists the session", async () => {
    const { POST } = await import("@/app/api/v1/vendors/[id]/dd/invite/route");
    const req = new Request(
      `http://localhost/api/v1/vendors/${vendorId}/dd/invite`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateId,
          supplierEmail: `security-${suffix}@supplier.test`,
          supplierName: "Supplier Contact",
          language: "de",
          deadline: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        }),
      },
    );
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      POST(req, { params: Promise.resolve({ id: vendorId }) }),
    )) as Response;
    const body = (await res.json()) as {
      data: { id: string };
      portalUrl: string;
      mailStatus: string;
    };
    expect(res.status, JSON.stringify(body)).toBe(201);
    // [OP-507] supplier.test is a reserved domain: the mail is recorded but
    // refused at enqueue time, and the route says so instead of "queued".
    expect(body.mailStatus).toBe("reserved_domain");
    const token = body.portalUrl.split("/dd/")[1]!;
    portalToken = token;

    const [stored] = await suClient.unsafe<
      {
        access_token: string;
        access_token_hash: string;
        legacy: string | null;
      }[]
    >(
      `SELECT s.access_token, s.access_token_hash, d.access_token AS legacy
         FROM dd_session s JOIN vendor_due_diligence d ON d.id = s.due_diligence_id
        WHERE s.id = '${body.data.id}'`,
    );
    expect(stored!.access_token_hash).toBe(hashOpaqueToken(token));
    expect(stored!.access_token).not.toBe(token);
    expect(stored!.legacy).toBeNull();

    const mails = await suClient.unsafe<{ template_key: string }[]>(
      `SELECT template_key FROM email_delivery
        WHERE org_id = '${orgId}' AND to_address = 'security-${suffix}@supplier.test'`,
    );
    expect(mails.map((m) => m.template_key)).toEqual([
      "vendor_dd_questionnaire",
    ]);

    const { GET } = await import("@/app/api/v1/vendors/[id]/dd-sessions/route");
    const listRes = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(
        new Request(`http://localhost/api/v1/vendors/${vendorId}/dd-sessions`),
        { params: Promise.resolve({ id: vendorId }) },
      ),
    )) as Response;
    const list = (await listRes.json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(listRes.status, JSON.stringify(list)).toBe(200);
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({
      id: body.data.id,
      templateName: "Cloud review",
      status: "invited",
      supplierName: "Supplier Contact",
    });
    expect(Object.keys(list.data[0]!)).not.toContain("accessToken");
    expect(Object.keys(list.data[0]!)).not.toContain("accessTokenHash");
  });

  it("asks for evidence only after a yes and ignores hidden questions (OP-485)", async () => {
    expect(portalToken, "the invitation test runs first").not.toBe("");
    const params = { params: Promise.resolve({ token: portalToken }) };
    const { PUT } =
      await import("@/app/api/v1/portal/dd/[token]/responses/route");
    const { POST: SUBMIT } =
      await import("@/app/api/v1/portal/dd/[token]/submit/route");
    const save = async (certified: boolean) => {
      const res = (await requestDbStorage.run(makeBaseStore(), () =>
        PUT(
          new Request(
            `http://localhost/api/v1/portal/dd/${portalToken}/responses`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                responses: [
                  { questionId: qCert, answerBoolean: certified },
                  { questionId: qTraining, answerBoolean: false },
                ],
              }),
            },
          ),
          params,
        ),
      )) as Response;
      expect(res.status, await res.clone().text()).toBe(200);
    };
    const submit = async () => {
      const res = (await requestDbStorage.run(makeBaseStore(), () =>
        SUBMIT(
          new Request(
            `http://localhost/api/v1/portal/dd/${portalToken}/submit`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ confirmComplete: true }),
            },
          ),
          params,
        ),
      )) as Response;
      return {
        status: res.status,
        body: (await res.json()) as {
          status?: string;
          unanswered?: Array<{ id: string }>;
          missing?: Array<{ id: string }>;
        },
      };
    };

    await save(true);
    const refused = await submit();
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(refused.body.unanswered).toBeUndefined();
    expect(refused.body.missing?.map((q) => q.id)).toEqual([qCert]);

    await save(false);
    const accepted = await submit();
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body.status).toBe("submitted");
  });

  it("sends the questionnaire back, rotates the link and accepts it (OP-491)", async () => {
    expect(portalToken, "the submission test runs first").not.toBe("");
    const [row] = await suClient.unsafe<{ id: string }[]>(
      `SELECT id FROM dd_session WHERE org_id = '${orgId}'`,
    );
    const sessionId = row!.id;
    const sessionParams = { params: Promise.resolve({ id: sessionId }) };

    const { POST: CLARIFY } =
      await import("@/app/api/v1/dd-sessions/[id]/request-clarification/route");
    const clarify = () =>
      requestDbStorage.run(makeBaseStore(), () =>
        CLARIFY(
          new Request(
            `http://localhost/api/v1/dd-sessions/${sessionId}/request-clarification`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                message: "Please explain the missing certificate.",
                questionIds: [qCert],
              }),
            },
          ),
          sessionParams,
        ),
      ) as Promise<Response>;

    const res = await clarify();
    const body = (await res.json()) as {
      data: { session: { status: string } };
      portalUrl: string;
      mailStatus: string;
    };
    expect(res.status, JSON.stringify(body)).toBe(201);
    expect(body.data.session.status).toBe("in_progress");
    expect(body.mailStatus).toBe("reserved_domain");
    const newToken = body.portalUrl.split("/dd/")[1]!;
    expect(newToken).not.toBe(portalToken);

    // A second request while the supplier has not answered: 409.
    expect((await clarify()).status).toBe(409);

    const mails = await suClient.unsafe<{ template_key: string }[]>(
      `SELECT template_key FROM email_delivery
        WHERE org_id = '${orgId}' AND to_address = 'security-${suffix}@supplier.test'
        ORDER BY created_at`,
    );
    expect(mails.map((m) => m.template_key)).toEqual([
      "vendor_dd_questionnaire",
      "vendor_dd_clarification",
    ]);

    const { GET: PORTAL } =
      await import("@/app/api/v1/portal/dd/[token]/route");
    const portal = (token: string) =>
      requestDbStorage.run(makeBaseStore(), () =>
        PORTAL(new Request(`http://localhost/api/v1/portal/dd/${token}`), {
          params: Promise.resolve({ token }),
        }),
      ) as Promise<Response>;
    expect((await portal(portalToken)).status).toBe(401);
    const reopened = await portal(newToken);
    const reopenedBody = (await reopened.json()) as {
      session: { status: string };
      clarifications: Array<{ message: string; questionIds: string[] }>;
    };
    expect(reopened.status, JSON.stringify(reopenedBody)).toBe(200);
    expect(reopenedBody.session.status).toBe("in_progress");
    expect(reopenedBody.clarifications).toEqual([
      expect.objectContaining({
        message: "Please explain the missing certificate.",
        questionIds: [qCert],
      }),
    ]);

    // [OP-507] The clarification mail to supplier.test was refused, so the
    // reviewer issues a new link: the previous one stops working, the
    // answers and the open clarification stay.
    const { POST: REISSUE } =
      await import("@/app/api/v1/dd-sessions/[id]/reissue-link/route");
    const reissue = () =>
      requestDbStorage.run(makeBaseStore(), () =>
        REISSUE(
          new Request(
            `http://localhost/api/v1/dd-sessions/${sessionId}/reissue-link`,
            { method: "POST" },
          ),
          sessionParams,
        ),
      ) as Promise<Response>;
    const reissued = await reissue();
    const reissuedBody = (await reissued.json()) as {
      portalUrl: string;
      mailStatus: string;
      data: Record<string, unknown>;
    };
    expect(reissued.status, JSON.stringify(reissuedBody)).toBe(201);
    expect(reissuedBody.mailStatus).toBe("reserved_domain");
    expect(reissuedBody.data).not.toHaveProperty("accessToken");
    expect(reissuedBody.data).not.toHaveProperty("accessTokenHash");
    const linkToken = reissuedBody.portalUrl.split("/dd/")[1]!;
    expect(linkToken).not.toBe(newToken);
    expect((await portal(newToken)).status).toBe(401);
    const viaNewLink = await portal(linkToken);
    const viaNewLinkBody = (await viaNewLink.json()) as {
      clarifications: unknown[];
    };
    expect(viaNewLink.status).toBe(200);
    expect(viaNewLinkBody.clarifications).toHaveLength(1);

    const { POST: SUBMIT } =
      await import("@/app/api/v1/portal/dd/[token]/submit/route");
    const resubmitted = (await requestDbStorage.run(makeBaseStore(), () =>
      SUBMIT(
        new Request(`http://localhost/api/v1/portal/dd/${linkToken}/submit`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ confirmComplete: true }),
        }),
        { params: Promise.resolve({ token: linkToken }) },
      ),
    )) as Response;
    expect(resubmitted.status, await resubmitted.clone().text()).toBe(200);
    // A submitted questionnaire gets no new link.
    expect((await reissue()).status).toBe(409);
    const [request] = await suClient.unsafe<{ resolved_at: Date | null }[]>(
      `SELECT resolved_at FROM dd_clarification_request
        WHERE session_id = '${sessionId}'`,
    );
    expect(request!.resolved_at).not.toBeNull();

    const { GET: RESULTS } =
      await import("@/app/api/v1/dd-sessions/[id]/results/route");
    const results = (await requestDbStorage.run(makeBaseStore(), () =>
      RESULTS(
        new Request(`http://localhost/api/v1/dd-sessions/${sessionId}/results`),
        sessionParams,
      ),
    )) as Response;
    const resultsBody = (await results.json()) as {
      data: {
        sections: Array<{ questions: Array<{ id: string }> }>;
        clarifications: Array<{ resolvedAt: string | null }>;
        assessment: { rating: string };
      };
    };
    expect(results.status, JSON.stringify(resultsBody)).toBe(200);
    // Every question, not only the gaps (none of them carries points here).
    expect(resultsBody.data.sections[0]!.questions).toHaveLength(3);
    expect(resultsBody.data.clarifications).toHaveLength(1);
    expect(resultsBody.data.clarifications[0]!.resolvedAt).not.toBeNull();
    expect(resultsBody.data.assessment.rating).toBe("not_scored");

    const { POST: ACCEPT } =
      await import("@/app/api/v1/dd-sessions/[id]/accept/route");
    const accepted = (await requestDbStorage.run(makeBaseStore(), () =>
      ACCEPT(
        new Request(`http://localhost/api/v1/dd-sessions/${sessionId}/accept`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ comment: "Clarified." }),
        }),
        sessionParams,
      ),
    )) as Response;
    expect(accepted.status, await accepted.clone().text()).toBe(200);
    const [v] = await suClient.unsafe<
      { last: string | null; next: string | null }[]
    >(
      `SELECT last_assessment_date::text AS last, next_assessment_date::text AS next
         FROM vendor WHERE id = '${vendorId}'`,
    );
    const today = new Date().toISOString().slice(0, 10);
    expect(v!.last).toBe(today);
    // A vendor without an explicit tier is 'standard': 24 months.
    expect(Number(v!.next!.slice(0, 4)) - Number(today.slice(0, 4))).toBe(2);
  });
});
