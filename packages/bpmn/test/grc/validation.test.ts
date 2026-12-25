/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-011] The validation marker of the "Modelling"
 * view.
 *
 * The view had been set up since `STUFE2-A2-GRC.md` §6 and left the slot
 * free. What is checked here above all is the one property this layer was
 * built for in the first place: **it gives no all-clear.** Without an
 * attached findings list it says nothing — not "all right".
 */

import { describe, expect, it } from "vitest";

import { buildOverlayModel } from "../../src/grc/engine";
import { defaultRegistry, GRC_VIEWS, viewById } from "../../src/grc/views";
import type { GrcValidationFinding } from "../../src/grc/contract";
import { EMPTY_OVERLAY_DATA } from "../../src/grc/contract";
import {
  INVARIANT_SEVERITY,
  fromInvariantViolations,
  fromSchemaFindings,
  fromVerifyViolations,
} from "../../src/verify/markers";
import { corpusScene } from "./helpers";

async function buildModel(validation?: readonly GrcValidationFinding[]) {
  const scene = await corpusScene("repo-prd-sales-with-gateway");
  return buildOverlayModel(scene, EMPTY_OVERLAY_DATA, {
    view: viewById("modeling"),
    ...(validation ? { validation } : {}),
  });
}

describe("Modelling view — validation markers", () => {
  it("is registered and active in the view", () => {
    expect(defaultRegistry().get("validation")).toBeDefined();
    expect(GRC_VIEWS.modeling.layers).toContain("validation");
  });

  it("stays silent without a findings list and does NOT claim freedom from errors", async () => {
    // The core of the layer. A green tick without a check having run would be
    // an all-clear that no tool backed up.
    const model = await buildModel();
    expect(model.elements.size).toBe(0);
    expect(model.legend.some((group) => group.layerId === "validation")).toBe(
      false,
    );
  });

  it("places a critical marker on the affected element", async () => {
    const model = await buildModel([
      {
        rule: "FLOW_WITHOUT_TARGET",
        severity: "error",
        elementId: "Task_offer",
        message: "SequenceFlow ohne targetRef",
      },
    ]);
    const badge = model.elements.get("Task_offer")?.resolution.badges.get("BR");
    expect(badge?.layerId).toBe("validation");
    expect(badge?.signal.text).toBe("!1");
    expect(badge?.signal.tone).toBe("critical");
    expect(badge?.signal.describe).toContain("SequenceFlow ohne targetRef");
  });

  it("distinguishes error and warning in tone and text", async () => {
    const model = await buildModel([
      {
        rule: "DI_MISSING",
        severity: "warning",
        elementId: "Task_offer",
        message: "Kein DI-Element",
      },
    ]);
    const badge = model.elements.get("Task_offer")?.resolution.badges.get("BR");
    expect(badge?.signal.tone).toBe("warn");
    expect(badge?.signal.text).toBe("?1");
    expect(badge?.signal.describe).toContain("1 warning");
  });

  it("draws nothing on an element without a finding", async () => {
    const model = await buildModel([
      {
        rule: "DUPLICATE_ID",
        severity: "error",
        elementId: "Task_offer",
        message: "ID doppelt",
      },
    ]);
    expect(model.elements.get("Task_qualify")).toBeUndefined();
  });

  it("makes a finding without an element appear on no shape", async () => {
    // Hanging it somewhere would be an invented assignment; it belongs in a
    // list, not on a shape.
    const model = await buildModel([
      {
        rule: "unknown-element",
        severity: "warning",
        message: "Unbekanntes Element in Zeile 12",
      },
    ]);
    expect(model.elements.size).toBe(0);
  });

  it("orders errors before warnings and is order-stable", async () => {
    const findings: GrcValidationFinding[] = [
      {
        rule: "DI_MISSING",
        severity: "warning",
        elementId: "Task_offer",
        message: "B",
      },
      {
        rule: "DUPLICATE_ID",
        severity: "error",
        elementId: "Task_offer",
        message: "A",
      },
    ];
    const a = await buildModel(findings);
    const b = await buildModel([...findings].reverse());
    const textOf = (model: Awaited<ReturnType<typeof buildModel>>) =>
      model.elements.get("Task_offer")?.resolution.badges.get("BR")?.signal
        .describe;
    expect(textOf(a)).toBe(textOf(b));
    // Errors first, warnings after — not in the order in which a checking
    // tool walks the tree.
    const text = textOf(a) ?? "";
    expect(text.indexOf("model error")).toBeLessThan(text.indexOf("warning"));
    expect(text.startsWith("1 model error")).toBe(true);
  });

  it("shows the legend only when there are findings", async () => {
    const model = await buildModel([
      {
        rule: "DUPLICATE_ID",
        severity: "error",
        elementId: "Task_offer",
        message: "ID doppelt",
      },
    ]);
    expect(
      model.legend.find((group) => group.layerId === "validation")?.entries,
    ).toHaveLength(2);
  });
});

describe("verify/markers — the translation", () => {
  it("classifies every invariant explicitly", () => {
    // The guard against the silent gap: a new InvariantCode without a
    // classification stands out here and not only in the diagram.
    for (const [code, severity] of Object.entries(INVARIANT_SEVERITY)) {
      expect(["error", "warning"], code).toContain(severity);
    }
    expect(Object.keys(INVARIANT_SEVERITY).length).toBeGreaterThanOrEqual(35);
  });

  it("turns an unknown code into an error, not a warning", () => {
    // Displaying a rule nobody has classified as harmless would be exactly
    // the all-clear this layer must not give.
    const [finding] = fromInvariantViolations([
      { code: "GANZ_NEU", message: "?", elementId: "Task_1" },
    ]);
    expect(finding?.severity).toBe("error");
  });

  it("adopts the document checker's classification unchanged", () => {
    // Two classifications of the same rule in two places would be a second
    // truth.
    const out = fromVerifyViolations([
      { id: "ref/flow-source", severity: "error", message: "x" },
      { id: "di/missing", severity: "warning", message: "y" },
    ]);
    expect(out.map((finding) => finding.severity)).toEqual([
      "error",
      "warning",
    ]);
  });

  it("names the line for a schema finding and invents no element", () => {
    const [finding] = fromSchemaFindings([
      {
        kind: "unknown-attribute",
        element: "bpmn:task",
        line: 12,
        detail: "Unbekanntes Attribut foo",
      },
    ]);
    expect(finding?.severity).toBe("warning");
    expect(finding?.message).toContain("line 12");
    expect(finding).not.toHaveProperty("elementId");
  });
});
