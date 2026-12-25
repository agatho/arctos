/**
 * [OP-506] No page shows the server's error text.
 *
 * About 970 routes answer a failure with ad-hoc English (some German) prose
 * in `error`, `detail` or `reason`. Pages read that text and put it on the
 * screen: `setError(json.error ?? t("failed"))`, `toast.error(e.detail ??
 * e.message)`, `throw new Error(err.error ?? "Request failed")` and a
 * `catch` that shows `e.message`, `t("x.failed", { error: j.error })`. A
 * German reader saw "Validation failed" next to German text, an English
 * reader saw "Budget ist gesperrt".
 *
 * The cure: `useApiErrorMessage()` from `@/lib/api-error-message` with
 * `apiErrorFromResponse(res)` / `apiErrorFromBody(status, json)` from
 * `@/lib/api-client`. The message comes from the problem codes (`code`,
 * `detailCode`) or the page's own fallback, never from the text.
 *
 * This gate scans every `.ts`/`.tsx` under `app/` (without `app/api/`),
 * `components/` and `hooks/` and fails on any read of `.error`, `.detail`
 * or `.reason` (also `?.error`, `(x as T).error`). Such a read is how server
 * text reaches the screen; the scanner does not try to follow it to a sink,
 * so a read that is not server text is listed in ALLOWLIST with its reason.
 *
 * Not a read in this sense:
 *   - method calls: `toast.error(...)`, `console.error(...)`, `log.error(...)`
 *   - zod results: `parsed.error.issues`, `.error.flatten()`, `.error.format()`
 *   - the argument of the localiser itself: `apiErrorMessage(result.error,
 *     fallback)` / `localiseApiError(x.error, t)` — that is where an error
 *     object is supposed to go
 *   - text in strings and comments: `t("risk.detail.title")`
 *   - the error object of a React Query result (`stepQuery.error`): it is
 *     an `Error`, not text; reading its `.message` is flagged instead.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const SRC = path.join(__dirname, "../..");
const ROOTS = ["app", "components", "hooks"];

/**
 * Blank comments and the text of string and template literals, keeping the
 * `${...}` expressions of templates, every newline and every offset.
 */
function stripNonCode(src: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  let out = "";
  let i = 0;
  const n = src.length;
  // Brace depth at which each open template expression started.
  const templates: number[] = [];
  let depth = 0;
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const j = src.indexOf("\n", i);
      const end = j === -1 ? n : j;
      out += blank(src.slice(i, end));
      i = end;
      continue;
    }
    if (c === "/" && d === "*") {
      const j = src.indexOf("*/", i + 2);
      const end = j === -1 ? n : j + 2;
      out += blank(src.slice(i, end));
      i = end;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") {
        if (src[j] === "\\") j++;
        j++;
      }
      const closed = src[j] === c;
      out += c + blank(src.slice(i + 1, j)) + (closed ? c : "");
      i = closed ? j + 1 : j;
      continue;
    }
    const closesTemplateExpr =
      c === "}" &&
      templates.length > 0 &&
      templates[templates.length - 1] === depth;
    if (c === "`" || closesTemplateExpr) {
      if (closesTemplateExpr) templates.pop();
      out += c;
      let j = i + 1;
      let text = "";
      while (
        j < n &&
        src[j] !== "`" &&
        !(src[j] === "$" && src[j + 1] === "{")
      ) {
        if (src[j] === "\\") {
          text += src[j];
          j++;
        }
        text += src[j] ?? "";
        j++;
      }
      out += blank(text);
      if (src[j] === "`") {
        out += "`";
        i = j + 1;
      } else if (j < n) {
        out += "${";
        templates.push(depth);
        i = j + 2;
      } else {
        i = j;
      }
      continue;
    }
    if (c === "{") depth++;
    if (c === "}") depth--;
    out += c;
    i++;
  }
  return out;
}

/**
 * `x.error`, `x?.detail`, `(x as T).reason`, `a[0].error` — not a call.
 * `serverMessage` is what `mapAcceptanceApiError` (lib/risk-acceptance-ui)
 * calls the route's text.
 */
const READ =
  /([A-Za-z_$][\w$]*|\)|\])\s*(\?\.|\.)\s*(error|detail|reason|serverMessage)\b(?!\s*\()(?!\s*\??\.\s*(?:issues|flatten|format|errors)\b)/g;
/** Logging and toast APIs whose `.error` is a method reached by name. */
const METHOD_RECEIVERS = new Set(["toast", "console", "logger", "log", "z"]);
/** The localiser: an error object passed to it is the intended use. */
const LOCALISER_ARG = /\b(?:apiErrorMessage|localiseApiError)\(\s*$/;
/** A React Query result: `.error` is an Error object, not text. */
const QUERY_RESULT = /^(?:\w*Query|query|\w*Mutation|mutation)$/;
/** ... and its text is read through `.message`. */
const QUERY_ERROR_TEXT =
  /\b(?:\w*Query|query|\w*Mutation|mutation)\??\.error\??\.(?:message|detail)\b/g;

type Hit = { line: number; text: string };

function scanRawApiErrorText(src: string): Hit[] {
  const hits: Hit[] = [];
  stripNonCode(src)
    .split("\n")
    .forEach((line, i) => {
      for (const m of line.matchAll(READ)) {
        const receiver = m[1]!;
        if (METHOD_RECEIVERS.has(receiver)) continue;
        if (LOCALISER_ARG.test(line.slice(0, m.index))) continue;
        if (m[3] === "error" && QUERY_RESULT.test(receiver)) continue;
        hits.push({ line: i + 1, text: `${receiver}${m[2]}${m[3]}` });
      }
      for (const m of line.matchAll(QUERY_ERROR_TEXT)) {
        hits.push({ line: i + 1, text: m[0].replace(/\s+/g, "") });
      }
    });
  return hits;
}

/**
 * Reads that are not server error text, by file and by the exact read the
 * scanner reports. Every entry says why; an entry that no longer matches
 * anything fails the last test, so the list cannot rot.
 */
const ALLOWLIST: Record<string, Record<string, string>> = {
  "app/(auth)/admin-login/page.tsx": {
    "result?.error":
      "next-auth `signIn()` result: an error code that is tested, never shown; the page shows its own sentence",
  },
  "app/(auth)/login/page.tsx": {
    "result?.error":
      "next-auth `signIn()` result: an error code that is tested, never shown; the page shows its own sentence",
  },
  "app/(dashboard)/admin/content-requests/page.tsx": {
    "decline.reason":
      "the decline reason the administrator is typing (form state), not a server answer",
    "decline?.reason":
      "the decline reason the administrator is typing (form state), not a server answer",
  },
  "app/(dashboard)/admin/messaging/page.tsx": {
    "result.error":
      "integration test result: the third-party endpoint's own reply (`HTTP 403: invalid_token`), shown to the administrator as the delivery diagnostic",
  },
  "app/(dashboard)/automation/executions/page.tsx": {
    "a.error":
      "execution log: the stored outcome of an automation action (a log record, like an import row's error), not the answer of the request",
  },
  "app/(portal)/dd/[token]/page.tsx": {
    "body.error":
      'compared with "Already submitted" to choose the redirect target; never shown',
  },
  "components/audit/checklist-import-dialog.tsx": {
    "built.reason":
      "client-side validation code of the selection, used as a message key (`invalid.<reason>`)",
  },
  "components/programme/next-actions-widget.tsx": {
    "a.reason":
      "a reason code, used as a message key (`nextActions.reason.<code>`)",
  },
  "components/risk/ai-control-suggestions-dialog.tsx": {
    "s.reason":
      "the rationale of an AI control suggestion: generated content shown as such, not an error of the request",
  },
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "__tests__" && e.name !== "node_modules")
        sourceFiles(p, out);
    } else if (
      /\.tsx?$/.test(e.name) &&
      !/\.(test|spec)\.tsx?$/.test(e.name) &&
      !e.name.endsWith(".d.ts")
    ) {
      out.push(p);
    }
  }
  return out;
}

function scannedFiles(): string[] {
  return ROOTS.flatMap((r) => sourceFiles(path.join(SRC, r)))
    .map((f) => path.relative(SRC, f).split(path.sep).join("/"))
    .filter((rel) => !rel.startsWith("app/api/"));
}

describe("OP-506: pages do not show the server's error text", () => {
  it("no page reads .error / .detail / .reason of a response or error", () => {
    const offenders: string[] = [];
    for (const rel of scannedFiles()) {
      const allowed = ALLOWLIST[rel] ?? {};
      for (const h of scanRawApiErrorText(
        readFileSync(path.join(SRC, rel), "utf8"),
      )) {
        if (allowed[h.text]) continue;
        offenders.push(`${rel}:${h.line} ${h.text}`);
      }
    }
    expect(
      offenders,
      "Show `useApiErrorMessage()(await apiErrorFromResponse(res), " +
        't("<fallback>"))` (or apiErrorFromBody(res.status, json)); throw ' +
        "the ApiRequestError and localise in the catch. If the read is not " +
        "server error text, add it to ALLOWLIST with the reason:\n" +
        offenders.join("\n"),
    ).toEqual([]);
  });

  it("every allowlist entry still matches a read", () => {
    const files = new Set(scannedFiles());
    for (const [rel, reads] of Object.entries(ALLOWLIST)) {
      expect(files.has(rel), rel).toBe(true);
      const found = new Set(
        scanRawApiErrorText(readFileSync(path.join(SRC, rel), "utf8")).map(
          (h) => h.text,
        ),
      );
      for (const read of Object.keys(reads))
        expect(found.has(read), `${rel}: ${read}`).toBe(true);
    }
  });

  describe("the scanner itself", () => {
    const reads = (src: string) => scanRawApiErrorText(src).map((h) => h.text);

    it("catches the shapes the sweep removed", () => {
      expect(reads(`setError(json.error ?? t("x"));`)).toEqual(["json.error"]);
      // processes/sod-rules before the sweep
      expect(
        reads(
          `setError(e instanceof ApiRequestError ? (e.detail ?? e.message) : t("x"));`,
        ),
      ).toEqual(["e.detail"]);
      expect(reads(`const m = json?.error ?? "Unknown error";`)).toEqual([
        "json?.error",
      ]);
      // whistleblowing/intake before the sweep
      expect(
        reads(
          `setMessage(typeof json.error === "string" ? json.error : t("failed"));`,
        ),
      ).toEqual(["json.error", "json.error"]);
      // users/page before the sweep
      expect(reads(`throw new Error(err.error ?? "Unknown error");`)).toEqual([
        "err.error",
      ]);
      // programmes steps before the sweep
      expect(
        reads("throw new Error(j.reason ?? j.error ?? `HTTP ${r.status}`);"),
      ).toEqual(["j.reason", "j.error"]);
      expect(reads(`<span>{result.error}</span>`)).toEqual(["result.error"]);
      // processes/[id] before the sweep
      expect(reads(`(err as Record<string, string>).error ?? t("x")`)).toEqual([
        ").error",
      ]);
      // ccm-connectors-panel before the sweep
      expect(reads("return `${fallback}: ${json.error}`;")).toEqual([
        "json.error",
      ]);
      // esg/report before the sweep
      expect(
        reads(`error = json.reason ?? json.error ?? json.detail;`),
      ).toEqual(["json.reason", "json.error", "json.detail"]);
      // risk-acceptance-panel before the sweep
      expect(reads(`setAcceptError(mapped.serverMessage);`)).toEqual([
        "mapped.serverMessage",
      ]);
      expect(reads(`setError(stepQuery.error.message);`)).toEqual([
        "stepQuery.error.message",
      ]);
    });

    it("leaves calls, zod results, the localiser, strings and comments alone", () => {
      expect(reads(`toast.error(t("failed"));`)).toEqual([]);
      expect(reads(`console.error("load failed", err);`)).toEqual([]);
      expect(reads(`log.error("x", { err });`)).toEqual([]);
      expect(reads(`return parsed.error.issues.map((i) => i.path);`)).toEqual(
        [],
      );
      expect(reads(`details: parsed.error.flatten(),`)).toEqual([]);
      expect(
        reads(`setFormError(apiErrorMessage(result.error, t("saveFailed")));`),
      ).toEqual([]);
      expect(reads(`{t("risk.detail.title")}`)).toEqual([]);
      expect(reads("{t(`modules.detail.module.${key}.label`)}")).toEqual([]);
      expect(reads(`// the old code showed json.error here`)).toEqual([]);
      expect(reads(`/* e.detail ?? e.message */ const x = 1;`)).toEqual([]);
      expect(
        reads(`const failed = catalogsQuery.error ?? entriesQuery.error;`),
      ).toEqual([]);
    });
  });
});
