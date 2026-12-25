// @vitest-environment jsdom
//
// [ARCTOS-FULL-2026-08-31 · OP-157] Nested interactive elements.
//
// ONE site was reported: the budget card renders the whole row as a
// `<button>` and three further buttons inside it (`WP12.md` §3.20). That
// site is fixed. This file is the part that closes the CLASS, and it
// consists of two halves that belong together:
//
//   Part A demonstrates the mechanism instead of asserting it. Anyone who
//   knows the rule only as "invalid HTML" takes it for formalism and builds
//   the pattern in again next time.
//
//   Part B carries the existing stock: a scanner over EVERY `.tsx` below
//   `apps/web/src` and a baseline per file. New occurrences turn red,
//   vanished ones require the baseline to go down.
//
// ── Why a static scanner and not just an axe run ──────────────────────
//
// axe knows the rule (`nested-interactive`, severity `serious`) and Part A
// calls it explicitly — but axe needs a RENDERED tree. The defect sat in a
// component that is not exported and whose rendering needs `useRouter`,
// `next-intl` and two `fetch` responses. Finding it via axe would have
// meant first making the page mountable — and repeating that for around
// 200 further pages, of which audit experience says that exactly this does
// not happen (S14-12: the existing smoke suite renders nothing).
//
// `nested-interactive` is a purely STRUCTURAL rule: it asks whether a
// focusable element contains a focusable element. The source text answers
// this question just as completely as the DOM, as long as you know what the
// components render (`Button` → `<button>`, except with `asChild`; `Link` →
// `<a href>`). That is why the static route here is not the weaker
// approximation but the only one with 100 % coverage. Part A holds the two
// routes against each other: the same shape the scanner counts as a
// violation must be reported by axe as `nested-interactive` — otherwise the
// scanner measures something other than the rule it claims to represent.

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import axe from "axe-core";

// Under the jsdom environment `import.meta.url` is not a `file:` URL, hence
// via the Vitest root directory (`apps/web`) instead of the module URL.
const WEB = process.cwd();
const SRC = join(WEB, "src");
const BASELINE = join(
  SRC,
  "__tests__",
  "a11y",
  "nested-interactive.baseline.json",
);

// ────────────────────────────────────────────────────────────────────
// Part A — the mechanism
// ────────────────────────────────────────────────────────────────────

describe("OP-157 · why the rule is not a formality", () => {
  it("the HTML parser does not nest <button> — it closes the outer one", () => {
    // This is the core of the finding. Next.js pre-renders even a
    // `"use client"` page on the server; the browser therefore receives
    // HTML TEXT and sends it through the parser. The parser knows the
    // content model of <button> and ends it at the next <button>.
    // Deliberately `DOMParser` and not `host.innerHTML = …`: the repo-wide
    // invariant in `src/__tests__/security/frontend-invariants.test.ts`
    // forbids any assignment to `innerHTML` — in tests too, and rightly so,
    // because a pattern that is allowed in one place gets copied to the
    // next. `parseFromString` does more here anyway: it says explicitly
    // what is meant to be shown — that **the parser** reads this text this
    // way and no other.
    const host = new DOMParser().parseFromString(
      '<div id="root"><button id="outer" type="button">Budget 2026' +
        '<button id="inner" type="button">Aufklappen</button>' +
        "12.000,00 EUR</button></div>",
      "text/html",
    ).body.firstElementChild!;

    const outerEl = host.querySelector("#outer")!;
    const innerEl = host.querySelector("#inner")!;

    // After parsing they are SIBLINGS, not parent and child …
    expect(outerEl.contains(innerEl)).toBe(false);
    expect(innerEl.parentElement).toBe(host);
    // … and the text after the inner button is no longer in the tile at
    // all, but loose next to it.
    expect(outerEl.textContent).toBe("Budget 2026");
    expect(host.lastChild!.textContent).toBe("12.000,00 EUR");

    // React builds the tree on the client via createElement/appendChild and
    // bypasses the parser — so there the nesting does come into being.
    // That is exactly where the defect comes from: the same row has a
    // different structure before and after hydration.
    const outer = document.createElement("button");
    const inner = document.createElement("button");
    outer.appendChild(inner);
    expect(outer.contains(inner)).toBe(true);
  });

  it("axe reports the shape the scanner counts as `nested-interactive` (serious)", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const outer = document.createElement("button");
    outer.type = "button";
    outer.textContent = "Budget 2026 ";
    const inner = document.createElement("button");
    inner.type = "button";
    inner.setAttribute("aria-label", "Unterbudgets einblenden");
    inner.textContent = "▸";
    outer.appendChild(inner);
    host.appendChild(outer);

    const res = await axe.run(host, {
      rules: {
        "color-contrast": { enabled: false },
        region: { enabled: false },
      },
    });
    const nested = res.violations.find((v) => v.id === "nested-interactive");
    expect(nested).toBeDefined();
    // `serious` is the threshold from which `components-axe.test.tsx`
    // fails — so the two guards measure the same severity.
    expect(nested!.impact).toBe("serious");

    host.remove();
  });

  it("the same tile as a tile with a named link is clean", async () => {
    // As above: no `innerHTML`. `axe.run` needs a node in the document,
    // which is why the parsed fragment is adopted.
    const parsed = new DOMParser().parseFromString(
      '<div class="card">' +
        '<button type="button" aria-label="Unterbudgets einblenden">▸</button>' +
        '<a href="/budget/2026">Budget 2026</a>' +
        '<a href="/budget/2026/dashboard">Budget vs. Ist</a>' +
        "</div>",
      "text/html",
    ).body.firstElementChild!;
    const host = document.importNode(parsed, true) as HTMLElement;
    document.body.appendChild(host);
    const res = await axe.run(host, {
      rules: {
        "color-contrast": { enabled: false },
        region: { enabled: false },
      },
    });
    expect(res.violations.map((v) => v.id)).not.toContain("nested-interactive");
    host.remove();
  });
});

// ────────────────────────────────────────────────────────────────────
// Part B — the existing stock
// ────────────────────────────────────────────────────────────────────

/**
 * What becomes focusable in the DOM. Deliberately NOT included: `<label>`,
 * `<option>`, `<details>` and the Radix roots (`<Select>`, `<Tooltip>`).
 * In the source text they look like nesting but are not —
 * `<label><input></label>` is the recommended form, `<option>` is not
 * focusable, and a Radix root renders no element at all. A guard that
 * counts these four as well reports 726 instead of 120 findings and gets
 * switched off at first glance.
 */
const FOCUSABLE_INTRINSIC = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "embed",
  "summary",
]);

/** Components of this tree that render exactly one focusable element. */
const FOCUSABLE_COMPONENT = new Set([
  "Button",
  "Link",
  "Checkbox",
  "Switch",
  "Input",
  "Textarea",
  "Slider",
  "SelectTrigger",
  "DropdownMenuTrigger",
  "PopoverTrigger",
  "TabsTrigger",
  "AccordionTrigger",
  "RadioGroupItem",
  "Toggle",
  "ToggleGroupItem",
]);

const FOCUSABLE_ROLE = new Set([
  "button",
  "link",
  "checkbox",
  "radio",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "switch",
  "textbox",
  "combobox",
  "slider",
  "spinbutton",
  "searchbox",
]);

interface Finding {
  file: string;
  line: number;
  outer: string;
  outerLine: number;
  inner: string;
}

function tsxFiles(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      // The test bench itself deliberately reproduces the forbidden shape.
      if (e.name === "__tests__") continue;
      tsxFiles(full, acc);
    } else if (e.name.endsWith(".tsx")) {
      acc.push(full);
    }
  }
  return acc;
}

function opening(node: ts.JsxElement | ts.JsxSelfClosingElement) {
  return ts.isJsxElement(node) ? node.openingElement : node;
}

function classify(
  node: ts.JsxElement | ts.JsxSelfClosingElement,
  src: ts.SourceFile,
): string | null {
  const el = opening(node);
  const tag = el.tagName.getText(src);
  const attrs = new Map<string, string | true>();
  for (const a of el.attributes.properties) {
    if (ts.isJsxAttribute(a) && a.name) {
      const init = a.initializer;
      attrs.set(
        a.name.getText(src),
        init && ts.isStringLiteral(init) ? init.text : true,
      );
    }
  }
  // `asChild` passes the props through to the child and renders nothing
  // itself — `<Button asChild><Link/></Button>` is ONE <a>, not nesting.
  // That is exactly the resolution of the `<Link><Button>` pattern.
  if (attrs.has("asChild")) return null;

  const role = attrs.get("role");
  if (typeof role === "string")
    return FOCUSABLE_ROLE.has(role) ? `<${tag} role=${role}>` : null;
  if (tag === "a") return attrs.has("href") ? "<a href>" : null;
  if (FOCUSABLE_INTRINSIC.has(tag)) return `<${tag}>`;
  if (FOCUSABLE_COMPONENT.has(tag)) return `<${tag}>`;
  if (attrs.has("tabIndex")) return `<${tag} tabIndex>`;
  return null;
}

function scan(): Finding[] {
  const findings: Finding[] = [];
  for (const file of tsxFiles(SRC)) {
    const src = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const stack: Array<{ kind: string; line: number }> = [];
    const walk = (node: ts.Node): void => {
      let pushed = false;
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const kind = classify(node, src);
        if (kind) {
          const line =
            src.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          const parent = stack[stack.length - 1];
          if (parent) {
            findings.push({
              file: relative(SRC, file).split(sep).join("/"),
              line,
              outer: parent.kind,
              outerLine: parent.line,
              inner: kind,
            });
          }
          stack.push({ kind, line });
          pushed = true;
        }
      }
      ts.forEachChild(node, walk);
      if (pushed) stack.pop();
    };
    walk(src);
  }
  return findings;
}

describe("OP-157 · no focusable element inside a focusable one", () => {
  const findings = scan();
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.file] = (counts[f.file] ?? 0) + 1;

  if (process.env.NESTED_INTERACTIVE_UPDATE === "1") {
    // Deliberately only via an explicit environment variable, never
    // automatically: a baseline that updates itself on failure is not a
    // baseline.
    const sorted: Record<string, number> = {};
    for (const f of Object.keys(counts).sort()) sorted[f] = counts[f]!;
    writeFileSync(BASELINE, JSON.stringify({ files: sorted }, null, 2) + "\n");
  }

  const baseline: Record<string, number> = JSON.parse(
    readFileSync(BASELINE, "utf8"),
  ).files;

  it("no NEW file with nested interactive elements", () => {
    const added = Object.keys(counts)
      .filter((f) => baseline[f] === undefined)
      .sort();
    expect(
      added,
      `New occurrences:\n${findings
        .filter((f) => baseline[f.file] === undefined)
        .map((f) => `  ${f.file}:${f.line}  ${f.outer} > ${f.inner}`)
        .join("\n")}\n\nResolution: the outer element is not a button ` +
        `but a tile (<div>) with a NAMED link inside it; ` +
        `for <Link><Button> it is <Button asChild><Link/></Button>.`,
    ).toEqual([]);
  });

  it("no file with MORE occurrences than in the baseline", () => {
    const increased = Object.entries(counts)
      .filter(([f, n]) => baseline[f] !== undefined && n > baseline[f]!)
      .map(([f, n]) => `${f}: ${baseline[f]} → ${n}`);
    expect(increased).toEqual([]);
  });

  it("the baseline names no file that is clean (otherwise it never shrinks)", () => {
    const resolved = Object.entries(baseline)
      .filter(([f, n]) => (counts[f] ?? 0) < n)
      .map(([f, n]) => `${f}: ${n} → ${counts[f] ?? 0}`);
    expect(
      resolved,
      "Fixed — please update nested-interactive.baseline.json " +
        "(NESTED_INTERACTIVE_UPDATE=1 npx vitest run src/__tests__/a11y/nested-interactive.test.tsx).",
    ).toEqual([]);
  });

  it("the budget card is clean (OP-157, the reported location)", () => {
    // The individual case the class arose from — named explicitly, so that
    // a regression shows up exactly here and not only in a total.
    expect(counts["app/(dashboard)/budget/page.tsx"]).toBeUndefined();
  });
});
