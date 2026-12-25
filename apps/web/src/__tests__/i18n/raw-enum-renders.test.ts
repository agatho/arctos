/**
 * [OP-496] Stored enum values must not reach the screen untranslated.
 *
 * Walking the demo tenant in German showed database values on list and
 * detail pages as they are stored: "legitimate_interest", "under review",
 * "closed", "low". The sweep routed them through the catalogue
 * (`enumLabel` / `useEnumLabel` in `src/lib/enum-label.ts`); this gate keeps
 * the common shapes from coming back:
 *
 *   {row.status}                      a field read straight into JSX text
 *   {item.legalBasis?.replace(/_/g, " ") ?? "-"}
 *                                     the same with the underscore hack
 *   {`${a.type} / ${a.category}`}     a template literal as JSX text
 *   {severity}                        a bare variable named like an enum field
 *
 * "Field named like an enum" is decided by the name only: status, severity,
 * priority, category, type, ... and camel/snake compounds ending in one of
 * them (riskCategory, entity_type). That is a heuristic on purpose — it is
 * cheap, it has no false negatives for the shapes above, and the few
 * legitimate renders (free-text fields that happen to be called `source`,
 * numeric levels, MIME types) are named in ALLOWED with the reason.
 *
 * Attribute values (`value={row.status}`, `className={...}`), arguments
 * (`t(row.status)`), destructuring and imports are not JSX text and are not
 * matched.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const SRC = path.join(__dirname, "../..");

// `likelihood`, `impact`, `level` and `rating` (and compounds such as
// `inherentLikelihood`, `maturityLevel`, `avgRating`) are left out: in this
// schema they are 1-5 scores and depths, printed as numbers next to their
// label. The two string-valued ones are named explicitly.
const EXACT =
  "status|severity|priority|category|type|kind|state|stage|phase|tier|role|channel|source|method|frequency|result|outcome|conclusion|decision|classification|criticality|legalBasis|lawfulBasis|riskLevel|risk_level|riskRating|risk_rating";
const SUFFIX =
  "Status|Type|Severity|Priority|Category|Basis|Frequency|Method|Result|Outcome|Conclusion|Decision|Classification|Criticality|Tier|Role|Phase|Stage|Channel";
const SNAKE =
  "status|type|severity|priority|category|basis|frequency|method|result|tier|role|phase|stage|channel";
const FIELD = `(?:${EXACT}|[a-z][A-Za-z0-9]*(?:${SUFFIX})|[a-z][a-z0-9]*(?:_[a-z0-9]+)*_(?:${SNAKE}))`;
const ID = "[A-Za-z_$][\\w$]*";
// `a.b?.c[0].status` — a property path whose last segment is enum-like.
const PATH = `(?:${ID}(?:\\??\\.${ID}|\\[\\d+\\])*\\??\\.)?${FIELD}`;
// `.replace(/_/g, " ")`, `.toUpperCase()` and friends: cosmetics on a raw value.
const CHAIN = `(?:\\s*\\??\\.(?:replace(?:All)?\\([^()]*\\)|to(?:Upper|Lower)Case\\(\\)|trim\\(\\)))*`;
const FALLBACK = `(?:\\s*(?:\\?\\?|\\|\\|)\\s*(?:"[^"]*"|'[^']*'))?`;

// `g` regexes are created per call: a shared one keeps `lastIndex` between
// files and silently skips matches.
const childExpr = () =>
  new RegExp(`\\{\\s*(?:${PATH})${CHAIN}${FALLBACK}\\s*\\}`, "g");
const childTemplate = () =>
  new RegExp(
    "\\{\\s*`[^`]*\\$\\{\\s*" + PATH + CHAIN + "\\s*\\}[^`]*`\\s*\\}",
    "g",
  );

/** Is the `{` at `index` in JSX child position (not an attribute, argument, import, ...)? */
function isChildPosition(src: string, index: number): boolean {
  const before = src.slice(0, index).replace(/\s+$/, "");
  const last = before.slice(-1);
  if (last === ":") {
    // `where: { status }` is an object literal; `Status: {x.status}` and
    // `{t("status")}: {x.status}` are JSX text. Text labels start upper case
    // or follow a closing brace/paren or a tag on the same line.
    const head = before.slice(0, -1);
    const lineHead = head.slice(head.lastIndexOf("\n") + 1);
    return (
      /[})]$/.test(head) ||
      /(?:^|[\s>])[A-ZÄÖÜ][\wäöüß-]*$/.test(head) ||
      /<[^<>]*>[^<>{}]*$/.test(lineHead)
    );
  }
  if ("=(,?[$&|!+".includes(last)) return false;
  if (/(?:\breturn|=>|\bimport|\bexport|\bconst|\blet|\bvar)$/.test(before)) {
    return false;
  }
  return true;
}

interface RawEnumRender {
  line: number;
  text: string;
}

function findRawEnumRenders(src: string): RawEnumRender[] {
  const hits: RawEnumRender[] = [];
  const lineOf = (i: number) => src.slice(0, i).split("\n").length;
  for (const re of [childExpr(), childTemplate()]) {
    for (const m of src.matchAll(re)) {
      if (m.index === undefined || !isChildPosition(src, m.index)) continue;
      hits.push({ line: lineOf(m.index), text: m[0].replace(/\s+/g, " ") });
    }
  }
  return hits;
}

/**
 * Justified raw renders, as `<path under src>: <matched text>`. Each needs a
 * reason: the value is free text, a number, a code or an identifier — not an
 * enum that has a label.
 */
const ALLOWED = new Map<string, string>([
  // Numbers.
  [
    "app/(dashboard)/admin/abac/page.tsx: {policy.priority}",
    "integer evaluation order",
  ],
  [
    "app/(dashboard)/settings/notifications/delivery/page.tsx: {row.original.priority}",
    "integer delivery priority",
  ],
  [
    "app/(dashboard)/admin/webhooks/[id]/page.tsx: {d.responseStatus}",
    "HTTP status code",
  ],
  // Codes and identifiers shown as such.
  [
    "components/data-sovereignty/tenant-config-form.tsx: {config.dataClassification}",
    "free-text classification label the organisation types itself (z.string)",
  ],
  [
    "app/(dashboard)/admin/connectors/sync-log/page.tsx: {log.connectorType}",
    "connector product code, shown next to its display name",
  ],
  [
    "app/(dashboard)/documents/[id]/page.tsx: {f.mimeType}",
    "MIME type of an uploaded file",
  ],
  [
    'app/(dashboard)/financial-reporting/xbrl/page.tsx: {tag.dataType ?? "-"}',
    "XBRL taxonomy data type (monetaryItemType, ...)",
  ],
  [
    "app/(dashboard)/processes/[id]/step-raci/page.tsx: {e.raciRole}",
    "RACI letter (R/A/C/I), explained in the page legend",
  ],
  [
    "components/bpmn/bpmn-a11y.tsx: {labels.colType}",
    "a translated column heading passed in as a prop",
  ],
  // Free text typed by users or delivered by a feed.
  [
    'app/(dashboard)/admin/messaging/page.tsx: {integration.channel || "—"}',
    "Slack/Teams channel name",
  ],
  [
    "app/(dashboard)/bcms/plans/[id]/page.tsx: {proc.responsibleRole}",
    "free-text role name (varchar)",
  ],
  [
    "app/(dashboard)/compliance/regulatory/page.tsx: {item.source}",
    "publisher name of a regulatory feed item (BSI, EUR-Lex)",
  ],
  [
    "app/(dashboard)/controls/[id]/page.tsx: {test.conclusion}",
    "free-text test conclusion",
  ],
  [
    "app/(dashboard)/dpms/ropa/[id]/page.tsx: {cat.category}",
    "free-text data category",
  ],
  [
    "app/(dashboard)/dpms/ropa/[id]/page.tsx: {sub.subjectCategory}",
    "free-text data-subject category",
  ],
  [
    "app/(dashboard)/esg/emissions/page.tsx: {entry.category}",
    "emission source name",
  ],
  [
    'app/(dashboard)/esg/emissions/page.tsx: {entry.source ?? "-"}',
    "evidence reference or facility name",
  ],
  [
    'app/(dashboard)/esg/metrics/[id]/page.tsx: {m.source ?? "-"}',
    "free-text data source",
  ],
  ["components/ui/tag-input.tsx: {s.category}", "user-defined tag category"],
  [
    'app/(dashboard)/isms/reviews/[id]/page.tsx: {decision || "—"}',
    "free-text decision in the review protocol",
  ],
  // A sentence from the catalogue, not a stored value.
  ["app/(dashboard)/tprm/page.tsx: {syncResult}", "translated sync message"],
  [
    "app/(portal)/trust/[orgCode]/page.tsx: {fw.source}",
    "publisher of a framework catalogue (ISO, BSI)",
  ],
]);

function listTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      out.push(...listTsx(p));
    } else if (
      entry.name.endsWith(".tsx") &&
      !entry.name.endsWith(".test.tsx")
    ) {
      out.push(p);
    }
  }
  return out;
}

describe("OP-496 raw enum renders", () => {
  it("matches the shapes the sweep removed", () => {
    const fixtures = [
      `<td>{item.status}</td>`,
      `<Badge>{row.severity}</Badge>`,
      `<span>\n  {item.legalBasis?.replace(/_/g, " ") ?? "-"}\n</span>`,
      `<td>{r.requestType.replace("_", " ")}</td>`,
      `<p>{\`\${a.entityType} · \${a.title}\`}</p>`,
      `<li>Status: {incident.status}</li>`,
      `<span>{severity}</span>`,
      `<Badge>{d.riskCategory || "—"}</Badge>`,
      `<div>{x.data?.items[0].risk_level}</div>`,
      `<td>{t("status")}: {row.status}</td>`,
    ];
    for (const f of fixtures) {
      expect(findRawEnumRenders(f), f).toHaveLength(1);
    }
  });

  it("leaves translated values, attributes and non-JSX braces alone", () => {
    const fixtures = [
      `<td>{t(\`status.\${item.status}\`)}</td>`,
      `<td>{label("severity", row.severity)}</td>`,
      `<Badge className={STATUS_COLORS[item.status]} variant={item.status}>x</Badge>`,
      `<option value={item.status}>{t(item.status)}</option>`,
      `const { status } = item;`,
      `import { useWbRole } from "./x";`,
      `items.map(({ status }) => status)`,
      `const x = { type };`,
      `<td>{item.title}</td>`,
      `<td>{item.statusCount}</td>`,
      `db.select().where({ status: { status } })`,
      `<td>{r.inherentLikelihood}</td>`,
    ];
    for (const f of fixtures) {
      expect(findRawEnumRenders(f), f).toEqual([]);
    }
  });

  it("no page or component renders a raw enum value", () => {
    const offenders: string[] = [];
    const usedAllowances = new Set<string>();
    for (const file of listTsx(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      for (const hit of findRawEnumRenders(readFileSync(file, "utf8"))) {
        const key = `${rel}: ${hit.text}`;
        if (ALLOWED.has(key)) {
          usedAllowances.add(key);
          continue;
        }
        offenders.push(`${rel}:${hit.line}  ${hit.text}`);
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
    // A stale allowance hides nothing but invites the next raw render.
    const stale = [...ALLOWED.keys()].filter((k) => !usedAllowances.has(k));
    expect(stale, stale.join("\n")).toEqual([]);
  });
});
