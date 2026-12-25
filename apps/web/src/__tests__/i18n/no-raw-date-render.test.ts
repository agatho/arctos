/**
 * [OP-494] No date reaches the screen in its storage format.
 *
 * A SQL `date` arrives in the client as `"2027-02-08"`, a timestamp as
 * `"2027-02-08T09:30:00.000Z"`. Dozens of pages put that string straight into
 * JSX or a template literal, so a German reader saw "2027-02-08" next to
 * German text instead of "08.02.2027", and an English reader did not get
 * "02/08/2027" either. Others called `toLocaleDateString()` without a locale
 * and got whatever the browser happened to be set to.
 *
 * The cure has existed for a long time: `useDateFormat()` from
 * `@/lib/format-date` (`formatDay` for date-only strings, `formatDate`,
 * `formatDateTime`), and the bare functions with an explicit locale on the
 * server. This gate keeps the sweep from rotting: it scans every `.tsx` under
 * `apps/web/src` for the shapes the sweep removed and fails with file:line.
 *
 * What counts as a raw render (the shapes found in the sweep):
 *   jsx       `{row.plannedDate}`, `{row.dueDate ?? "-"}` as JSX text, or in
 *             a display prop (`title`, `label`, `aria-label`, ...)
 *   template  `${row.dueDate}` inside a template literal
 *   slice     `{row.createdAt.slice(0, 10)}`, `{new Date().toISOString()
 *             .slice(0, 10)}` as display text
 *   toLocale  `.toLocaleString()` / `.toLocaleDateString()` without a locale
 *             (also catches numbers formatted in the browser locale)
 *
 * What is deliberately NOT a render:
 *   - form values and data props: `value=`, `defaultValue=`, `min=`, `max=`,
 *     `dateTime=`, `key=`, `href=`, and props handing a date to a component
 *     that formats it itself (`deadline={...}`, `startDate={...}`)
 *   - template literals that build URLs, query keys, file names, SQL or ISO
 *     timestamps (`${d}T23:59:59Z`)
 *   - placeholders shown literally to template authors (`{{report.date}}`)
 *
 * The field-name heuristic (`*Date`, `*At`, `*Deadline`, `*Start`, `*End`,
 * `*Until`, `deadline`, `dueDate`, `date`) is a heuristic; counters such as
 * `daysUntil` are excluded by name.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const SRC = path.join(__dirname, "../..");

const FIELD = String.raw`(?!(?:days|hours|minutes|seconds)[A-Z])(?:[A-Za-z_$][\w$]*(?:Date|At|Deadline|Start|End|Until)|deadline|dueDate|date)`;
const CHAIN = String.raw`[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[[^\]\n]+\])*\??\.${FIELD}`;
const FALLBACK = String.raw`(?:\?\?\s*(?:"[^"]*"|'[^']*'))?`;
const SLICE = String.raw`\.(?:slice|substring)\(\s*0\s*,\s*1[06]\s*\)`;

/** Props whose value is shown to the reader; every other prop carries data. */
const DISPLAY_PROPS = new Set([
  "title",
  "label",
  "subtitle",
  "description",
  "aria-label",
  "alt",
  "placeholder",
  "text",
  "hint",
  "tooltip",
  "caption",
]);

type Rule = { id: string; re: RegExp; prop?: boolean; template?: boolean };
const RULES: Rule[] = [
  {
    id: "jsx",
    re: new RegExp(
      String.raw`(?:([\w-]+)=)?(?<![$\w{])\{\s*${CHAIN}\s*${FALLBACK}\s*\}(?!\})`,
      "g",
    ),
    prop: true,
  },
  {
    id: "template",
    re: new RegExp(String.raw`\$\{\s*${CHAIN}\s*${FALLBACK}\s*\}`, "g"),
    template: true,
  },
  {
    id: "slice",
    re: new RegExp(
      String.raw`(?:([\w-]+)=)?(?<![\w])\$?\{\s*(?:${CHAIN}\??|new Date\([^()]*\)\.toISOString\(\))${SLICE}\s*\}`,
      "g",
    ),
    prop: true,
    template: true,
  },
  {
    id: "toLocale",
    re: /\.toLocale(?:Date|Time)?String\(\s*(?:\)|undefined\b)/g,
  },
];

/**
 * A template literal on such a line builds an identifier, not a text: a URL,
 * a query key, SQL, an ISO timestamp or a download file name.
 */
const NON_DISPLAY_TEMPLATE =
  /href=|key=|fetch\(|queryKey|\/api\/|T\d\d:\d\d|sql`|download\s*=|\.download|encodeURIComponent|\}\.(?:\$\{\w+\}|json|csv|xlsx|pdf|zip|txt)`/;

/** Blank out comments but keep every newline, so line numbers stay true. */
function stripComments(src: string): string {
  return src.replace(
    /\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/gm,
    (m: string, pre: string | undefined) => {
      if (m.startsWith("/*")) return m.replace(/[^\n]/g, " ");
      const p = pre ?? "";
      return p + m.slice(p.length).replace(/[^\n]/g, " ");
    },
  );
}

type Hit = { line: number; rule: string; text: string };

function scanRawDateRenders(src: string): Hit[] {
  const hits: Hit[] = [];
  stripComments(src)
    .split("\n")
    .forEach((line, i) => {
      for (const rule of RULES) {
        for (const m of line.matchAll(rule.re)) {
          const isTemplate = m[0].startsWith("$");
          if (rule.prop && !isTemplate && m[1] && !DISPLAY_PROPS.has(m[1]))
            continue;
          if (
            (rule.id === "template" || (rule.template && isTemplate)) &&
            NON_DISPLAY_TEMPLATE.test(line)
          )
            continue;
          hits.push({ line: i + 1, rule: rule.id, text: m[0].trim() });
        }
      }
    });
  return hits;
}

/**
 * Justified exceptions, by file. Keep this near-empty; every entry says why.
 */
const ALLOWLIST: Record<string, string> = {
  // Empty on purpose. An entry is `"<path under apps/web/src>": "<why>"`.
};

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "__tests__" && e.name !== "node_modules") tsxFiles(p, out);
    } else if (e.name.endsWith(".tsx") && !/\.(test|spec)\.tsx$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

describe("OP-494: dates are rendered through the locale formatter", () => {
  it("no .tsx under apps/web/src renders a raw date field", () => {
    const offenders: string[] = [];
    for (const file of tsxFiles(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      if (ALLOWLIST[rel]) continue;
      for (const h of scanRawDateRenders(readFileSync(file, "utf8"))) {
        offenders.push(`${rel}:${h.line} [${h.rule}] ${h.text}`);
      }
    }
    expect(
      offenders,
      "Format with useDateFormat() (formatDay / formatDate / formatDateTime) " +
        "from @/lib/format-date, or with the bare functions and a locale on " +
        "the server:\n" +
        offenders.join("\n"),
    ).toEqual([]);
  });

  it("every allowlisted file still exists", () => {
    const all = new Set(
      tsxFiles(SRC).map((f) => path.relative(SRC, f).split(path.sep).join("/")),
    );
    for (const rel of Object.keys(ALLOWLIST))
      expect(all.has(rel), rel).toBe(true);
  });

  describe("the scanner itself", () => {
    const rulesOf = (src: string) => scanRawDateRenders(src).map((h) => h.rule);

    it("catches the shapes the sweep removed", () => {
      // bcms/exercises/page.tsx before the sweep
      expect(rulesOf(`<td className="x">{ex.plannedDate}</td>`)).toEqual([
        "jsx",
      ]);
      // audit/executions/[id]/page.tsx before the sweep
      expect(
        rulesOf(
          "title={`Frist ${finding.remediationDueDate} — bereits überschritten`}",
        ),
      ).toEqual(["template"]);
      // contracts/obligations/page.tsx before the sweep
      expect(rulesOf(`{o.dueDate ?? "\\u2014"}`)).toEqual(["jsx"]);
      // programmes/my-work/page.tsx before the sweep
      expect(rulesOf(': `${t("step.dueDate")}: ${it.dueDate}`}')).toEqual([
        "template",
      ]);
      expect(rulesOf("Stand: {new Date().toISOString().slice(0, 10)}")).toEqual(
        ["slice"],
      );
      expect(rulesOf("{doc.reviewDate.slice(0, 10)}")).toEqual(["slice"]);
      expect(rulesOf("{new Date(row.createdAt).toLocaleDateString()}")).toEqual(
        ["toLocale"],
      );
      expect(
        rulesOf("{new Date(x).toLocaleString(undefined, { day: 1 })}"),
      ).toEqual(["toLocale"]);
    });

    it("leaves formatted output, form values and identifiers alone", () => {
      const clean = [
        "{formatDay(ex.plannedDate)}",
        '`${t("bcp.lastTested")}: ${formatDay(plan.lastTestedDate)}`',
        '<input type="date" value={form.dueDate} />',
        "<Input defaultValue={row.periodStart} min={row.periodStart} />",
        "<time dateTime={e.createdAt}>{formatDate(e.createdAt)}</time>",
        "<BreachCountdown deadline={incident.dataBreachDeadline} />",
        "href={`/calendar?from=${range.startDate}`}",
        "expiresAt: `${form.expiresAt}T23:59:59Z`,",
        "`${type}-export-${new Date().toISOString().slice(0, 10)}.${format}`;",
        '"{{report.date}}",',
        "{event.daysUntil}",
        "// {legacy.createdAt} in a comment",
      ];
      for (const src of clean) expect(scanRawDateRenders(src), src).toEqual([]);
    });
  });
});
