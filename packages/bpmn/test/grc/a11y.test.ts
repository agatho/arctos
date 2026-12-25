/// <reference lib="dom" />

import axe from "axe-core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { importXml } from "../../src/model/index";
import { BpmnCanvas } from "../../src/viewer/BpmnCanvas";
import { decorateGrc } from "../../src/grc/decorate";
import { buildOverlayModel, type GrcOverlayModel } from "../../src/grc/engine";
import {
  buildGrcTextAlternative,
  renderGrcTextAlternativeTable,
} from "../../src/grc/text-alternative";
import { announcementFor, diagramAnnouncement } from "../../src/grc/announce";
import { viewById, viewTitle, type GrcViewId } from "../../src/grc/views";
import type { GrcOverlayData } from "../../src/grc/contract";
import { installSvgPolyfills } from "../draw/helpers/jsdom-svg";
import {
  bankPrivacyData,
  bankSodData,
  procurementComplianceData,
  salesRiskControlData,
  tourOutageData,
} from "./fixtures";
import { corpusScene, corpusXml } from "./helpers";

/**
 * Accessibility of the GRC layer (plan §4).
 *
 * The standard from the brief: **every** piece of visually added GRC
 * information shows up in the accessible name, in the text alternative and
 * in the announcement. Exactly that is checked here for all views — not by
 * sampling.
 */

beforeAll(() => {
  installSvgPolyfills();
});

const SCENARIOS: ReadonlyArray<{
  readonly corpus: string;
  readonly view: GrcViewId;
  readonly data: () => GrcOverlayData;
}> = [
  {
    corpus: "repo-prd-sales-with-gateway",
    view: "risk-control",
    data: salesRiskControlData,
  },
  {
    corpus: "repo-prd-procurement",
    view: "compliance",
    data: procurementComplianceData,
  },
  {
    corpus: "synth-collaboration-pools-lanes",
    view: "privacy",
    data: bankPrivacyData,
  },
  {
    corpus: "synth-collaboration-pools-lanes",
    view: "organization",
    data: bankSodData,
  },
  {
    corpus: "repo-seed-tour-planning",
    view: "continuity",
    data: tourOutageData,
  },
];

let container: HTMLElement;

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);
});

async function mountWithGrc(
  corpus: string,
  data: GrcOverlayData,
  view: GrcViewId,
): Promise<{ canvas: BpmnCanvas; model: GrcOverlayModel }> {
  const canvas = new BpmnCanvas({ container, importXml });
  const imported = await canvas.importXml(corpusXml(corpus));
  const model = buildOverlayModel(imported.scene, data, {
    view: viewById(view),
  });
  decorateGrc({ root: container, model, legend: false });
  return { canvas, model };
}

describe("axe-core across the canvas with active GRC layers", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.corpus} in the view "${viewTitle(viewById(scenario.view))}" has no violations`, async () => {
      const { canvas } = await mountWithGrc(
        scenario.corpus,
        scenario.data(),
        scenario.view,
      );
      const report = await axe.run(container, { resultTypes: ["violations"] });
      expect(
        report.violations.map(
          (violation) => `${violation.id}: ${violation.help}`,
        ),
      ).toEqual([]);
      canvas.destroy();
    }, 180_000);
  }

  it("the text alternative with GRC columns is free of violations", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const table = renderGrcTextAlternativeTable(
      buildGrcTextAlternative(scene, model),
    );
    const region = document.createElement("main");
    region.appendChild(table);
    document.body.appendChild(region);

    const report = await axe.run(region, { resultTypes: ["violations"] });
    expect(report.violations.map((violation) => violation.id)).toEqual([]);
  }, 180_000);
});

describe("Every visible GRC note has a text form", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.corpus} / ${scenario.view}: name, table and announcement carry the same statement`, async () => {
      const scene = await corpusScene(scenario.corpus);
      const model = buildOverlayModel(scene, scenario.data(), {
        view: viewById(scenario.view),
      });
      const alternative = buildGrcTextAlternative(scene, model);

      expect(model.elements.size).toBeGreaterThan(0);

      for (const decoration of model.elements.values()) {
        // 1. Announcement
        const announcement = announcementFor(model, decoration.elementId);
        for (const sentence of decoration.descriptions) {
          expect(announcement, decoration.elementId).toContain(sentence);
        }

        // 2. Text alternative — every drawing signal has a column there.
        const row = alternative.rows.find(
          (entry) => entry.id === decoration.elementId,
        );
        if (!row) {
          // Lanes and pools are not in the flow table; their information
          // appears via the elements that lie in them.
          continue;
        }
        const rowText = Object.values(row.grc).join(" ");
        for (const [, owned] of decoration.resolution.badges) {
          expect(rowText, `${decoration.elementId}/${owned.layerId}`).toContain(
            owned.signal.describe,
          );
        }
        const shape = decoration.resolution.shape;
        if (shape) {
          expect(rowText, `${decoration.elementId}/shape`).toContain(
            shape.signal.describe,
          );
        }
      }
    });
  }

  it("names headers, view and data timestamp in the text alternative", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const model = buildOverlayModel(scene, tourOutageData(), {
      view: viewById("continuity"),
    });
    const alternative = buildGrcTextAlternative(scene, model);

    expect(alternative.notes.join(" ")).toMatch(/View: Continuity/);
    expect(alternative.notes.join(" ")).toMatch(/GRC data as of/);
    expect(alternative.notes.join(" ")).toMatch(/Outage/);
  });

  it("creates exactly one column for each active layer with content", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const alternative = buildGrcTextAlternative(scene, model);

    const headers = alternative.columns.map((column) => column.header);
    expect(headers).toContain("Risks");
    expect(headers).toContain("Control coverage");
    expect(headers).toContain("Findings");
    expect(new Set(headers).size).toBe(headers.length);
    // Empty layers get no column.
    expect(headers).not.toContain("Outage simulation");
  });

  it("the announcement on entry names view, findings and data timestamp", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const model = buildOverlayModel(scene, tourOutageData(), {
      view: viewById("continuity"),
    });
    const announcement = diagramAnnouncement(model);
    expect(announcement).toMatch(/View Continuity/);
    expect(announcement).toMatch(/Data as of/);
    expect(announcement).toMatch(/elements carry notes/);
  });

  it("the traffic light carries a shape glyph and a value besides the colour", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const decoration = model.elements.get("Task_offer");
    const risk = decoration?.resolution.badges.get("TR");
    expect(risk?.signal.text).toMatch(/\d/);
    // The shape glyph comes from the tone; the text additionally names the level.
    expect(risk?.signal.describe).toMatch(/high|medium|low/);
  });
});

describe("The overflow badge is never silent", () => {
  it("names in the accessible name and the table what it hides", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
      extraLayers: ["evidence", "control-test", "bcm", "asset", "framework"],
    });
    const withOverflow = [...model.elements.values()].find(
      (decoration) => decoration.resolution.overflow,
    );
    expect(withOverflow).toBeDefined();
    expect(withOverflow?.accessibleSuffix).toMatch(/more notes?/);

    const alternative = buildGrcTextAlternative(scene, model);
    const row = alternative.rows.find(
      (entry) => entry.id === withOverflow?.elementId,
    );
    expect(row?.grc["_overflow"]).toBeTruthy();
  });
});
