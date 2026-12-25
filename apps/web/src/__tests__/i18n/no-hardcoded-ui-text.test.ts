/**
 * [OP-502] User-visible text comes from the catalogue, never from the code.
 *
 * After OP-494 (dates) and OP-496 (stored enum values) the walk through the
 * demo tenant still found literal text on pages and in components: the
 * "Save" button of the BPMN properties panel, English toasts in the import
 * wizard, a German-only RCSA campaign list, bilingual "High / Hoch" options.
 * The sweep moved all of it into `messages/{de,en}`; this gate keeps it there.
 *
 * The scanner (`scripts/lib/hardcoded-ui-text.mjs`, shared with the
 * `--max-untranslated` ratchet of `scripts/audit-i18n-usage.mjs`) parses every file in scope
 * with the TypeScript compiler and reports literal text in JSX text nodes,
 * string children, text props, chart series names, option/column objects,
 * toasts, confirm/alert/prompt and message setters. What does not count as
 * text (codes, units, URLs, catalogue keys, CSS, brand and language names)
 * is listed there with the reason.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  scanSource,
  isInScope,
  isUiText,
  type HardcodedTextFinding,
} from "../../../../../scripts/lib/hardcoded-ui-text.mjs";

const SRC = path.join(__dirname, "../..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function scanRepo(): HardcodedTextFinding[] {
  const findings: HardcodedTextFinding[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).split(path.sep).join("/");
    if (!isInScope(rel)) continue;
    findings.push(...scanSource(rel, readFileSync(file, "utf8")));
  }
  return findings;
}

const texts = (src: string, file = "fixture.tsx") =>
  scanSource(file, src).map((f) => `${f.kind}: ${f.text}`);

describe("hard-coded UI text scanner — shapes it must catch", () => {
  it("JSX text nodes in German and English", () => {
    expect(texts(`const A = () => <p>Speichern</p>;`)).toEqual([
      "jsx-text: Speichern",
    ]);
    expect(
      texts(`const A = () => <Button><Save className="h-3" />Save</Button>;`),
    ).toEqual(["jsx-text: Save"]);
  });

  it("string children and literal branches of a child expression", () => {
    expect(
      texts(`const A = ({ busy }) => <span>{busy ? "Saving" : "Save"}</span>;`),
    ).toEqual(["jsx-child: Saving", "jsx-child: Save"]);
    expect(texts(`const A = ({ n }) => <i>{n ?? "Unknown"}</i>;`)).toEqual([
      "jsx-child: Unknown",
    ]);
    expect(texts("const A = ({ n }) => <i>{`${n} rows`}</i>;")).toEqual([
      "jsx-child: rows",
    ]);
  });

  it("text-bearing props, including ternaries inside braces", () => {
    expect(
      texts(
        `const A = ({ o }) => <><input placeholder="Suchen..." /><button aria-label={o ? "Collapse" : "Expand"} /><img alt="Logo" /></>;`,
      ),
    ).toEqual([
      "prop:placeholder: Suchen...",
      "prop:aria-label: Collapse",
      "prop:aria-label: Expand",
      "prop:alt: Logo",
    ]);
  });

  it("chart series names and option objects", () => {
    expect(
      texts(`const A = () => <Bar dataKey="p50" name="Median loss" />;`),
    ).toEqual(["prop:name: Median loss"]);
    expect(
      texts(`const OPTS = [{ value: "draft", label: "Entwurf" }];`, "x.ts"),
    ).toEqual(["object:label: Entwurf"]);
  });

  it("toasts, confirm/alert/prompt and message setters", () => {
    expect(
      texts(
        `function f() { toast.error("Upload failed"); window.confirm("Wirklich löschen?"); alert("Done!"); setError("Something went wrong"); setSaveMessage("Gespeichert"); }`,
        "x.ts",
      ),
    ).toEqual([
      "call:toast.error: Upload failed",
      "call:window.confirm: Wirklich löschen?",
      "call:alert: Done!",
      "call:setError: Something went wrong",
      "call:setSaveMessage: Gespeichert",
    ]);
  });
});

describe("hard-coded UI text scanner — what it must leave alone", () => {
  it("catalogue lookups, keys and state codes", () => {
    expect(
      texts(
        `const A = () => { setError("loadFailed"); return <p title={t("x.y")}>{t("save")}</p>; };
         const M = { low: { label: "veryHigh" } };`,
      ),
    ).toEqual([]);
  });

  it("codes, units, URLs, mail addresses, CSS and numbers", () => {
    for (const s of [
      "ISO 27001",
      "PDF",
      "N/A",
      "42 ms",
      "tCO2e",
      "https://example.com/x",
      "user@example.com, admin@example.com",
      "hover:bg-gray-50 dark:bg-slate-900",
      "@media print { body { margin: 0; } }",
      "dd.MM.yyyy",
      "12,5 %",
      "— · →",
      "ARCTOS",
      "Deutsch",
      "Français",
    ]) {
      expect(isUiText(s), s).toBe(false);
    }
  });

  it("className and other non-text props", () => {
    expect(
      texts(
        `const A = () => <div className="text-sm font-medium" data-testid="save button" id="main area" />;`,
      ),
    ).toEqual([]);
  });

  it("only browser-rendered code is in scope", () => {
    expect(isInScope("app/(dashboard)/risks/page.tsx")).toBe(true);
    expect(isInScope("components/ui/button.tsx")).toBe(true);
    expect(isInScope("hooks/use-bpmn-editor.ts")).toBe(true);
    expect(isInScope("app/api/v1/risks/route.ts")).toBe(false);
    expect(isInScope("lib/pdf.ts")).toBe(false);
    expect(isInScope("__tests__/i18n/x.test.ts")).toBe(false);
    expect(isInScope("components/x.test.tsx")).toBe(false);
  });
});

describe("no hard-coded UI text in apps/web/src", () => {
  it("pages, layouts, components and hooks take every visible text from the catalogue", () => {
    const findings = scanRepo();
    const report = findings
      .map((f) => `${f.file}:${f.line} [${f.kind}] ${f.text}`)
      .join("\n");
    expect(findings.length, `hard-coded UI text:\n${report}`).toBe(0);
  });
});
