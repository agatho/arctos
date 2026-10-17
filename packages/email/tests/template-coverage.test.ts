// [ARCTOS-FULL-2026-08-31 / WP9 · S10-03]
// [OP-282] Delivery accounting (formerly S10-04, tested here against
// EmailService.send) moved to packages/email/tests/providers/contract.test.ts
// and packages/mail/tests/db/dispatch.test.ts, which exercise the actual
// provider seam and dispatcher retry/settle logic that replaced it.
// EmailService itself is gone (OP-282); only template coverage remains here.
//
// Template coverage. The `EmailTemplateKey` union had 27 members; the
// platform wrote 70 distinct keys into `notification.template_key`, and
// the intersection with the crons' 38 was TWO. Everything else hit
// `default: throw`, burned three retries and was then excluded forever
// by `retry_count < 3` — the GDPR Art. 33 warning, the HinSchG
// acknowledgement reminder, the DORA escalation, all of them.
//
// The first test below scans the source tree for every `templateKey:
// "…"` literal and asserts the registry knows it. It fails on the
// pre-fix tree with 36 unknown keys, and it fails again the moment
// someone introduces a 71st key without registering it.

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  allEmailTemplateKeys,
  isEmailTemplateKey,
  DEDICATED_TEMPLATE_KEYS,
  GENERIC_TEMPLATES,
} from "../src/template-registry";
// Imported at module level on purpose: loading this pulls in every
// React-Email template. As a dynamic `import()` inside a test, that load
// counted against the 5-s per-test timeout — 6,1 s on the CI runner, where
// this file's import phase takes ~23 s cold — and the test failed before a
// single template had rendered. Up here it is paid once, in the import
// phase, which vitest does not time.
import { renderTemplate } from "../src/render";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SCAN_DIRS = [
  join(REPO_ROOT, "apps/worker/src"),
  join(REPO_ROOT, "apps/web/src/app/api"),
  join(REPO_ROOT, "packages"),
];

function* walk(dir: string): Generator<string> {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry === "coverage" || entry === "dist")
      continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry)) {
      yield full;
    }
  }
}

/**
 * Every string literal that can end up in `templateKey`.
 *
 * Not just `templateKey: "literal"`: `signature-due-reminder.ts` writes
 * `templateKey: isOverdue ? "document_signature_overdue" :
 * "document_signature_due_reminder"`, and a scan for the literal form alone
 * misses BOTH — which is exactly how two keys slipped past the first pass of
 * this fix. The whole assignment expression is captured, up to the next
 * property of the object literal, and every quoted literal inside it is
 * treated as a key.
 */
function usedTemplateKeys(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  // `templateKey:` … up to the next `\n  <identifier>:` (next property) or
  // the closing brace of the object.
  const assignment =
    /templateKey\s*[:=]\s*([\s\S]{0,200}?)(?=\n\s*[A-Za-z_$][\w$]*\s*[:,]|\n\s*\}|\n\s*\))/g;
  const literal = /["']([a-z][a-z0-9_]{3,})["']/g;
  for (const dir of SCAN_DIRS) {
    for (const file of walk(dir)) {
      const src = readFileSync(file, "utf8");
      let m: RegExpExecArray | null;
      while ((m = assignment.exec(src))) {
        // [OP-065] Die Fanggruppen sind bei einem Treffer vorhanden;
        // `?? ""` schreibt das auf, statt es mit `!` zu behaupten. Ein
        // leerer Ausdruck fällt danach ohnehin durch alle Filter.
        let span = m[1] ?? "";
        // A Drizzle column definition (`templateKey: varchar("template_key",
        // …)`) is not a value assignment — skip it.
        if (/^[A-Za-z_$][\w$]*\s*\(/.test(span.trim())) continue;
        // In a ternary the condition can contain unrelated literals
        // (`targetStatus === "approved" ? "process_approved" : …`); only the
        // branches are template keys.
        const q = span.indexOf("?");
        if (q >= 0) span = span.slice(q + 1);
        let l: RegExpExecArray | null;
        literal.lastIndex = 0;
        while ((l = literal.exec(span))) {
          const key = l[1] ?? "";
          const list = found.get(key) ?? [];
          list.push(file.slice(REPO_ROOT.length + 1));
          found.set(key, list);
        }
      }
    }
  }
  return found;
}

describe("e-mail template coverage (S10-03)", () => {
  it("knows every templateKey the platform writes", () => {
    const used = usedTemplateKeys();
    expect(
      used.size,
      "no templateKey literals found — scanner broken?",
    ).toBeGreaterThan(30);

    const unknown = [...used.entries()]
      .filter(([key]) => !isEmailTemplateKey(key))
      .map(([key, files]) => `${key} (${files[0]})`);

    expect(
      unknown,
      "template keys with no renderer — these mails die after three retries",
    ).toEqual([]);
  });

  it("knows the three account keys Project C writes", () => {
    for (const key of [
      "account_verify_email",
      "account_pending_approval",
      "account_registration_approved",
    ] as const) {
      expect(
        Object.keys(GENERIC_TEMPLATES).includes(key),
        `${key} has no registry entry`,
      ).toBe(true);
    }
  });

  it("keeps the dedicated and generic key sets disjoint", () => {
    const overlap = DEDICATED_TEMPLATE_KEYS.filter(
      (k) => (k as string) in GENERIC_TEMPLATES,
    );
    expect(overlap).toEqual([]);
  });

  it("gives every generic key a subject in both languages", () => {
    for (const [key, spec] of Object.entries(GENERIC_TEMPLATES)) {
      expect(spec.subject.de.length, `${key} de`).toBeGreaterThan(3);
      expect(spec.subject.en.length, `${key} en`).toBeGreaterThan(3);
    }
  });

  it("marks the statutory-deadline keys as critical", () => {
    // These carry regulatory reporting windows; the severity drives the
    // visual treatment of the mail.
    for (const key of [
      "breach_72h_warning",
      "dsr_sla_warning",
      "wb_acknowledge_reminder",
      "wb_response_reminder",
      "dora_report_overdue",
      "ai_act_incident_deadline",
    ] as const) {
      expect(GENERIC_TEMPLATES[key].severity, key).toBe("critical");
    }
  });

  it("renders every registered key without throwing", () => {
    for (const key of allEmailTemplateKeys()) {
      const rendered = renderTemplate(
        key as never,
        {
          notificationTitle: "Probe",
          notificationMessage: "Probe body",
          recipientName: "Probe",
          taskTitle: "Probe",
          dueDate: "2026-09-01",
          orgName: "Probe GmbH",
        },
        "de",
      );
      expect(rendered.subject.length, key).toBeGreaterThan(0);
      expect(rendered.component, key).toBeTruthy();
    }
  });
});
