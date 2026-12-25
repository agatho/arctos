/// <reference lib="dom" />

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { renderGrcScene, toGrcSvgString } from "../../src/grc/render";
import { shortRetentionFilter } from "../../src/grc/catalog";
import { buildGrcTextAlternative } from "../../src/grc/text-alternative";
import { viewById, type GrcViewId } from "../../src/grc/views";
import type { GrcOverlayData } from "../../src/grc/contract";
import type { GrcFilter } from "../../src/grc/layers";
import { installSvgPolyfills } from "../draw/helpers/jsdom-svg";
import {
  bankPrivacyData,
  bankSodData,
  goodsReceiptRetentionData,
  largeProcessData,
  orderRollupData,
  procurementComplianceData,
  salesRiskControlData,
  tourOutageData,
} from "./fixtures";
import { corpusScene, RENDERED_DIR } from "./helpers";

/**
 * Visible evidence.
 *
 * Every view is drawn with real corpus diagrams and the fixture data into a
 * stand-alone SVG file (`test/grc/rendered/`). These files are meant to be
 * looked at — they are the proof that the layer does not merely set
 * attributes but produces a picture one can present to an auditor.
 *
 * At the same time this run checks the guarantees that are not visible in
 * the picture: no NaN coordinate, no decoration outside the drawing area,
 * every drawn piece of information also as text.
 */

interface Case {
  readonly file: string;
  readonly corpus: string;
  readonly view: GrcViewId;
  readonly data: () => GrcOverlayData;
  readonly title: string;
  readonly shows: string;
  readonly filter?: GrcFilter;
}

const CASES: readonly Case[] = [
  {
    file: "01-risiko-kontrolle-vertrieb",
    corpus: "repo-prd-sales-with-gateway",
    view: "risk-control",
    data: salesRiskControlData,
    title: "Sales — risk & control",
    shows:
      "F1 control coverage heatmap (red, coarse hatch on “Angebot erstellen”), F2 risk traffic light, A3 findings traffic light, A4 LoD stripe, F9 comment pins",
  },
  {
    file: "02-compliance-beschaffung",
    corpus: "repo-prd-procurement",
    view: "compliance",
    data: procurementComplianceData,
    title: "Procurement — compliance & evidence",
    shows:
      "F4 evidence due-date traffic light as shape encoding, F8 framework chips and coverage level in the banner, F13 control test badge",
  },
  {
    file: "03-datenschutz-kreditantrag",
    corpus: "synth-collaboration-pools-lanes",
    view: "privacy",
    data: bankPrivacyData,
    title: "Loan application — data protection",
    shows:
      "F5 double edge with country chip US across the trust boundary, personal data as shape encoding, DPIA finding, F10 retention period in the gutter",
  },
  {
    file: "04-sod-kreditantrag",
    corpus: "synth-collaboration-pools-lanes",
    view: "organization",
    data: bankSodData,
    title: "Loan application — organisation & SoD",
    shows:
      "F3 SoD conflict arc with lock between the lanes, self-control warning, R/A abbreviations",
  },
  {
    file: "05-ausfallsimulation-tourenplanung",
    corpus: "repo-seed-tour-planning",
    view: "continuity",
    data: tourOutageData,
    title: "Tour planning — outage of DispoSuite",
    shows:
      "F6 outage simulation: affected step hatched, fallback procedure marked, MTPD breaking point in the banner, RTO/RPO in the gutter",
  },
  {
    file: "06-rollup-callactivity",
    corpus: "repo-seed-order-callactivity",
    view: "risk-control",
    data: orderRollupData,
    title: "Order processing — roll-up via the call activity",
    shows:
      "F2 risk roll-up: the call activity inherits risk and coverage of the target process (arrow ↗ on the badge)",
  },
  {
    file: "07-conformance-grossprozess",
    corpus: "synth-large-flat-process",
    view: "operations",
    data: largeProcessData,
    title: "Large process — operations & efficiency",
    shows:
      "F7 conformance heatmap with stated coverage ratio, edge width by frequency, red actual path, slot budget with overflow badges",
  },
  {
    file: "08-loeschsicht-wareneingang",
    corpus: "repo-seed-goods-receipt",
    view: "privacy",
    data: goodsReceiptRetentionData,
    title: "Goods receipt — retention and deletion",
    shows:
      "F10 deletion view with the filter “deletion period under 12 months”: non-matching steps are dimmed, never hidden",
    filter: shortRetentionFilter,
  },
];

beforeAll(() => {
  installSvgPolyfills();
  rmSync(RENDERED_DIR, { recursive: true, force: true });
  mkdirSync(RENDERED_DIR, { recursive: true });
});

const index: Array<{
  file: string;
  title: string;
  shows: string;
  notes: string;
}> = [];

// [OP-246, timeout under load] The same class and the same corpus as the
// three tests in `decorate.test.ts`: `07-conformance-grossprozess` took
// 7 993 ms in the CI unit job against vitest's 5 s default (run 34395761770),
// 1 524 ms on this machine under full load. It is not the code that has
// become slower, it is the runner. An explicit budget as there, expectations
// unchanged.
const CORPUS_TIMEOUT = 30_000;

describe("Visible evidence", () => {
  for (const entry of CASES) {
    it(
      `${entry.file}: ${entry.title}`,
      async () => {
        const scene = await corpusScene(entry.corpus);
        const result = renderGrcScene(scene, entry.data(), {
          view: viewById(entry.view),
          title: entry.title,
          legend: true,
          ...(entry.filter ? { filter: entry.filter } : {}),
        });

        const svg = toGrcSvgString(result);
        writeFileSync(join(RENDERED_DIR, `${entry.file}.svg`), svg, "utf8");

        const alternative = buildGrcTextAlternative(scene, result.model);
        writeFileSync(
          join(RENDERED_DIR, `${entry.file}.txt`),
          [
            entry.title,
            "",
            ...alternative.notes,
            "",
            alternative.prose,
            "",
            ...alternative.rows.map((row) =>
              [
                `${String(row.index)}. ${row.name || row.id} (${row.typeLabel})`,
                ...alternative.columns.map((column) =>
                  row.grc[column.layerId]
                    ? `    ${column.header}: ${row.grc[column.layerId] ?? ""}`
                    : "",
                ),
              ]
                .filter((line) => line !== "")
                .join("\n"),
            ),
          ].join("\n"),
          "utf8",
        );

        index.push({
          file: entry.file,
          title: entry.title,
          shows: entry.shows,
          notes: alternative.notes.join(" "),
        });

        // Guarantees that cannot be seen in the picture:
        expect(svg).not.toContain("NaN");
        expect(svg).not.toContain("undefined");
        expect(result.decoration.decoratedElements).toBeGreaterThan(0);
        expect(svg.length).toBeGreaterThan(2000);

        // The decoration lies entirely within the visible area.
        const viewBox =
          result.svg.getAttribute("viewBox")?.split(/\s+/).map(Number) ?? [];
        const [vx, vy, vw, vh] = viewBox;
        expect(vw).toBeGreaterThan(0);
        for (const node of Array.from(
          result.svg.querySelectorAll(
            '[data-grc="badge"] rect, [data-grc="banner"] rect',
          ),
        )) {
          const x = Number(node.getAttribute("x"));
          const y = Number(node.getAttribute("y"));
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x, `${entry.file} x`).toBeGreaterThanOrEqual((vx ?? 0) - 1);
          expect(y, `${entry.file} y`).toBeGreaterThanOrEqual((vy ?? 0) - 1);
          expect(x, `${entry.file} x max`).toBeLessThanOrEqual(
            (vx ?? 0) + (vw ?? 0),
          );
          expect(y, `${entry.file} y max`).toBeLessThanOrEqual(
            (vy ?? 0) + (vh ?? 0),
          );
        }
      },
      CORPUS_TIMEOUT,
    );
  }

  it("writes an overview page", () => {
    expect(index.length).toBe(CASES.length);
    const html = [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8">',
      "<title>GRC diagram layer — visible evidence</title>",
      "<style>body{font:14px/1.5 system-ui,sans-serif;margin:2rem;max-width:70rem}" +
        "figure{margin:0 0 3rem}img{max-width:100%;border:1px solid #ccd}" +
        "figcaption{margin-top:.5rem}code{background:#f2f4f7;padding:.1em .3em}</style>",
      "</head><body>",
      "<h1>GRC diagram layer — visible evidence</h1>",
      "<p>Real corpus diagrams from <code>test/corpus/</code>, invented but plausible GRC data from <code>test/grc/fixtures.ts</code>. Generated by <code>test/grc/render.test.ts</code>.</p>",
      ...index.map(
        (entry) =>
          `<figure><img src="${entry.file}.svg" alt="${entry.title}">` +
          `<figcaption><strong>${entry.title}</strong><br>${entry.shows}<br>` +
          `<small>${entry.notes}</small><br>` +
          `<a href="${entry.file}.txt">Text alternative</a></figcaption></figure>`,
      ),
      "</body></html>",
    ].join("\n");
    writeFileSync(join(RENDERED_DIR, "_index.html"), html, "utf8");
  });
});
