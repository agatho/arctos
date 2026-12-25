// [OP-376] Real route-chain test for the working paper review workflow under
// the non-superuser runtime role grc_app:
//
//   POST  /api/v1/audit-mgmt/working-papers               (folder check)
//   GET   /api/v1/audit-mgmt/working-papers/[id]
//   PATCH /api/v1/audit-mgmt/working-papers/[id]
//   POST  /api/v1/audit-mgmt/working-papers/[id]/transition
//   POST  /api/v1/audit-mgmt/working-papers/[id]/review-notes
//   PATCH /api/v1/audit-mgmt/wp-review-notes/[id]
//   POST  /api/v1/audit-mgmt/wp-review-notes/[id]/replies
//
// THE DEFECT. Working papers could be created and never reviewed: no route
// changed their status or wrote a review note, so every paper stayed a
// draft. The create route accepted a folder of another audit.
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

const users: Record<"preparer" | "reviewer" | "approver", string> = {
  preparer: "",
  reviewer: "",
  approver: "",
};
let auditId = "";
let otherAuditId = "";
let folderId = "";
let otherFolderId = "";
let paperId = "";
let noteId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  load: () => Promise<unknown>,
  method: string,
  path: string,
  id: string | null,
  body?: unknown,
) {
  const mod = (await load()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/audit-mgmt/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const args = id ? [req, { params: Promise.resolve({ id }) }] : [req];
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(...args),
  )) as Response;
}

const papersRoute = () =>
  import("@/app/api/v1/audit-mgmt/working-papers/route");
const paperRoute = () =>
  import("@/app/api/v1/audit-mgmt/working-papers/[id]/route");
const transitionRoute = () =>
  import("@/app/api/v1/audit-mgmt/working-papers/[id]/transition/route");
const notesRoute = () =>
  import("@/app/api/v1/audit-mgmt/working-papers/[id]/review-notes/route");
const noteRoute = () =>
  import("@/app/api/v1/audit-mgmt/wp-review-notes/[id]/route");
const repliesRoute = () =>
  import("@/app/api/v1/audit-mgmt/wp-review-notes/[id]/replies/route");

function actAs(who: keyof typeof users) {
  h.sessionUserId = users[who];
  h.sessionEmail = `op376-${who}-${suffix}@test.dev`;
  h.sessionName = `OP376 ${who}`;
  h.roles = [{ orgId, role: "auditor" }];
}

const transition = (newStatus: string) =>
  call(
    transitionRoute,
    "POST",
    `working-papers/${paperId}/transition`,
    paperId,
    { newStatus },
  );

async function paper() {
  const [row] = await suClient.unsafe<
    {
      status: string;
      reviewed_by: string | null;
      approved_by: string | null;
      conclusion: string | null;
    }[]
  >(
    `SELECT status, reviewed_by, approved_by, conclusion
       FROM audit_working_paper WHERE id = '${paperId}'`,
  );
  return row!;
}

describe("OP-376 working paper review workflow under grc_app", () => {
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
      VALUES ('audit', 'Audit', 'Audit', 3) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP376 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    for (const who of ["preparer", "reviewer", "approver"] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op376-${who}-${suffix}@test.dev', 'OP376 ${who}', 'x') RETURNING id`,
      );
      users[who] = u!.id;
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', 'auditor')`,
      );
    }

    await suClient.unsafe(
      `INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
       VALUES ('${orgId}', 'audit', 'enabled', true)`,
    );
    for (const key of ["main", "other"] as const) {
      const [a] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO audit (org_id, title) VALUES ('${orgId}', 'OP376 ${key}') RETURNING id`,
      );
      const [f] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO audit_wp_folder (org_id, audit_id, code, title)
         VALUES ('${orgId}', '${a!.id}', 'B', 'Access management') RETURNING id`,
      );
      if (key === "main") {
        auditId = a!.id;
        folderId = f!.id;
      } else {
        otherAuditId = a!.id;
        otherFolderId = f!.id;
      }
    }
    void otherAuditId;

    h.currentOrgId = orgId;
    actAs("preparer");
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM audit_wp_review_note_reply WHERE review_note_id IN
           (SELECT n.id FROM audit_wp_review_note n
              JOIN audit_working_paper p ON p.id = n.working_paper_id
             WHERE p.org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM audit_wp_review_note WHERE working_paper_id IN
           (SELECT id FROM audit_working_paper WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "audit_working_paper",
        "audit_wp_folder",
        "audit",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
      );
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    for (const id of Object.values(users)) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses a folder of another audit instead of filing the paper there", async () => {
    const res = await call(
      papersRoute,
      "POST",
      `working-papers?auditId=${auditId}`,
      null,
      { folderId: otherFolderId, title: "Joiner-mover-leaver sample" },
    );
    expect(res.status).toBe(422);
  });

  it("creates a draft and edits it until it is submitted", async () => {
    const res = await call(
      papersRoute,
      "POST",
      `working-papers?auditId=${auditId}`,
      null,
      { folderId, title: "Joiner-mover-leaver sample" },
    );
    expect(res.status, await res.clone().text()).toBe(201);
    paperId = ((await res.json()) as { data: { id: string } }).data.id;

    const edit = await call(
      paperRoute,
      "PATCH",
      `working-papers/${paperId}`,
      paperId,
      {
        conclusion: "25 of 25 leavers removed within 2 days.",
      },
    );
    expect(edit.status, await edit.clone().text()).toBe(200);

    expect((await transition("in_review")).status).toBe(200);
    const late = await call(
      paperRoute,
      "PATCH",
      `working-papers/${paperId}`,
      paperId,
      {
        conclusion: "changed under review",
      },
    );
    expect(late.status).toBe(409);
    expect((await paper()).conclusion).toBe(
      "25 of 25 leavers removed within 2 days.",
    );
  });

  it("does not let the preparer review their own paper", async () => {
    expect((await transition("reviewed")).status).toBe(403);
    const note = await call(
      notesRoute,
      "POST",
      `working-papers/${paperId}/review-notes`,
      paperId,
      { section: "general", noteText: "x", severity: "informational" },
    );
    expect(note.status).toBe(403);
  });

  it("holds the paper back while a blocking review note is open", async () => {
    actAs("reviewer");
    const res = await call(
      notesRoute,
      "POST",
      `working-papers/${paperId}/review-notes`,
      paperId,
      {
        section: "results",
        noteText: "Sample selection method is not documented.",
        severity: "blocking",
      },
    );
    expect(res.status, await res.clone().text()).toBe(201);
    noteId = ((await res.json()) as { data: { id: string } }).data.id;

    const blocked = await transition("reviewed");
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: "open_review_notes" });
  });

  it("lets the preparer answer but only the author close the note", async () => {
    actAs("preparer");
    const reply = await call(
      repliesRoute,
      "POST",
      `wp-review-notes/${noteId}/replies`,
      noteId,
      { replyText: "Random selection with seed 42 added to section 3." },
    );
    expect(reply.status, await reply.clone().text()).toBe(201);
    const addressed = await call(
      noteRoute,
      "PATCH",
      `wp-review-notes/${noteId}`,
      noteId,
      { status: "addressed" },
    );
    expect(addressed.status).toBe(200);
    const close = await call(
      noteRoute,
      "PATCH",
      `wp-review-notes/${noteId}`,
      noteId,
      {
        status: "closed",
      },
    );
    expect(close.status).toBe(403);

    actAs("reviewer");
    const closed = await call(
      noteRoute,
      "PATCH",
      `wp-review-notes/${noteId}`,
      noteId,
      {
        status: "closed",
      },
    );
    expect(closed.status, await closed.clone().text()).toBe(200);
    const again = await call(
      repliesRoute,
      "POST",
      `wp-review-notes/${noteId}/replies`,
      noteId,
      { replyText: "late" },
    );
    expect(again.status).toBe(409);
  });

  it("is reviewed by the reviewer and approved by a third person", async () => {
    actAs("reviewer");
    expect((await transition("reviewed")).status).toBe(200);
    expect((await paper()).reviewed_by).toBe(users.reviewer);
    expect((await transition("approved")).status).toBe(403);

    actAs("approver");
    expect((await transition("approved")).status).toBe(200);
    const row = await paper();
    expect(row.status).toBe("approved");
    expect(row.approved_by).toBe(users.approver);
    expect((await transition("in_review")).status).toBe(409);
  });

  it("returns the paper with its notes and replies", async () => {
    const res = await call(
      paperRoute,
      "GET",
      `working-papers/${paperId}`,
      paperId,
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        folderCode: string;
        reviewNotes: Array<{
          status: string;
          authorName: string;
          replies: Array<{ replyText: string; authorName: string }>;
        }>;
      };
    };
    expect(data.folderCode).toBe("B");
    expect(data.reviewNotes).toHaveLength(1);
    expect(data.reviewNotes[0]).toMatchObject({
      status: "closed",
      authorName: "OP376 reviewer",
    });
    expect(data.reviewNotes[0]!.replies).toEqual([
      expect.objectContaining({ authorName: "OP376 preparer" }),
    ]);
  });
});
