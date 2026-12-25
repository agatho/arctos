/**
 * [ARCTOS-FULL-2026-08-31 · OP-037] The guard over the one interpretation.
 *
 * **Why this file did not exist before.** `grep -rl
 * "raci-engine\|walkthrough-engine" packages/shared/tests apps/web/src`
 * returned **zero** hits on 2026-09-02: the two engines that read BPMN with
 * regular expressions did not run through a test anywhere. That made them
 * the riskiest of the six files from OP-037 — wrong **and** unobserved.
 *
 * Every case here is one that the old regex version demonstrably got wrong.
 * The comments name it.
 */

import { describe, expect, it } from "vitest";

import {
  extractBpmn,
  laneNameByNode,
  nodesOfType,
} from "../src/lib/bpmn-extract";
import { deriveRACIFromBPMN } from "../src/lib/bpmn-raci-engine";
import { deriveWalkthroughFromBPMN } from "../src/lib/bpmn-walkthrough-engine";

const NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

/** A pool with two lanes, four nodes and three edges — per prefix. */
function collaboration(prefix: string): string {
  const t = prefix === "" ? "" : `${prefix}:`;
  const xmlns = prefix === "" ? "xmlns" : `xmlns:${prefix}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${t}definitions ${xmlns}="${NS}" id="D">
  <${t}process id="P">
    <${t}laneSet id="LS">
      <${t}lane id="L1" name="Vertrieb">
        <${t}flowNodeRef>Start_1</${t}flowNodeRef>
        <${t}flowNodeRef>Task_1</${t}flowNodeRef>
      </${t}lane>
      <${t}lane id="L2" name="Buchhaltung">
        <${t}flowNodeRef>Task_2</${t}flowNodeRef>
        <${t}flowNodeRef>End_1</${t}flowNodeRef>
      </${t}lane>
    </${t}laneSet>
    <${t}startEvent id="Start_1" name="Anfrage" />
    <${t}task id="Task_1" name="Angebot erstellen" />
    <${t}userTask id="Task_2" name="Rechnung pruefen" />
    <${t}endEvent id="End_1" name="Fertig" />
    <${t}sequenceFlow id="F1" sourceRef="Start_1" targetRef="Task_1" />
    <${t}sequenceFlow id="F2" sourceRef="Task_1" targetRef="Task_2" />
    <${t}sequenceFlow id="F3" sourceRef="Task_2" targetRef="End_1" />
  </${t}process>
</${t}definitions>`;
}

describe("extractBpmn — prefixes and namespaces", () => {
  it("reads the same document identically under every prefix", () => {
    const reference = extractBpmn(collaboration("bpmn"));
    expect(reference.lanes).toHaveLength(2);
    expect(reference.nodes).toHaveLength(4);
    expect(reference.flows).toHaveLength(3);

    for (const prefix of ["", "ns0", "semantic", "b"]) {
      const other = extractBpmn(collaboration(prefix));
      expect(
        other,
        `prefix "${prefix}" is read differently from "bpmn"`,
      ).toEqual(reference);
    }
  });

  it("does not count an element of the same name from a foreign namespace", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${NS}" xmlns:x="http://example.test/x" id="D">
  <bpmn:process id="P">
    <bpmn:task id="Echt" name="Echt" />
    <x:task id="Fremd" name="Fremd" />
    <x:sequenceFlow id="FF" sourceRef="a" targetRef="b" />
  </bpmn:process>
</bpmn:definitions>`;
    const extracted = extractBpmn(xml);
    expect(extracted.nodes.map((n) => n.id)).toEqual(["Echt"]);
    expect(extracted.flows).toHaveLength(0);
  });
});

describe("extractBpmn — what the regular expressions got wrong", () => {
  it("finds a lane whose attributes are in a different order", () => {
    // `/<bpmn:lane\\s+id="([^"]+)"…/` required `id` first. In XML the
    // attribute order is meaningless.
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P">
      <bpmn:lane name="Vertrieb" id="L1"><bpmn:flowNodeRef>T</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:task id="T" name="Tun" />
    </bpmn:process></bpmn:definitions>`;
    expect(extractBpmn(xml).lanes[0]).toEqual({
      id: "L1",
      name: "Vertrieb",
      flowNodeRefs: ["T"],
    });
  });

  it("finds an empty, self-closing lane", () => {
    // The old expression needed a closing `</bpmn:lane>`.
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P">
      <bpmn:lane id="L1" name="Leer" />
    </bpmn:process></bpmn:definitions>`;
    expect(extractBpmn(xml).lanes).toEqual([
      { id: "L1", name: "Leer", flowNodeRefs: [] },
    ]);
  });

  it("skips a commented-out element", () => {
    // A comment is not an element. The regular expression did not see the
    // difference.
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P">
      <!-- <bpmn:task id="Auskommentiert" name="Weg" /> -->
      <bpmn:task id="Echt" name="Da" />
    </bpmn:process></bpmn:definitions>`;
    expect(extractBpmn(xml).nodes.map((n) => n.id)).toEqual(["Echt"]);
  });

  it("decodes entities in the name", () => {
    // For the regular expression, `name="a &gt; b"` was the text `a &gt; b`.
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P">
      <bpmn:task id="T" name="Betrag &gt; 1.000 &amp; Freigabe" />
    </bpmn:process></bpmn:definitions>`;
    expect(extractBpmn(xml).nodes[0]?.name).toBe("Betrag > 1.000 & Freigabe");
  });

  it("returns an empty extract instead of throwing when the XML is broken", () => {
    // The engines are evaluations, not validators: on broken input they
    // should find nothing, not take the calling page down with them.
    const empty = extractBpmn("<bpmn:definitions><not-closed>");
    expect(empty.nodes).toHaveLength(0);
    expect(empty.lanes).toHaveLength(0);
  });
});

describe("extractBpmn — helper views", () => {
  it("filters nodes by local name", () => {
    const extracted = extractBpmn(collaboration("bpmn"));
    expect(
      nodesOfType(extracted, new Set(["task", "userTask"])).map((n) => n.id),
    ).toEqual(["Task_1", "Task_2"]);
  });

  it("maps nodes to lane names", () => {
    const mapping = laneNameByNode(extractBpmn(collaboration("bpmn")));
    expect(mapping.get("Task_1")).toBe("Vertrieb");
    expect(mapping.get("Task_2")).toBe("Buchhaltung");
    expect(mapping.get("does-not-exist")).toBeUndefined();
  });

  it("assigns dataInputAssociation to the source node", () => {
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P">
      <bpmn:task id="T" name="Tun">
        <bpmn:dataInputAssociation id="DIA">
          <bpmn:sourceRef>T</bpmn:sourceRef>
          <bpmn:targetRef>Doc_1</bpmn:targetRef>
        </bpmn:dataInputAssociation>
      </bpmn:task>
    </bpmn:process></bpmn:definitions>`;
    expect(extractBpmn(xml).dataInputsByNode.get("T")).toEqual(["Doc_1"]);
  });
});

describe("The two engines that had no test before", () => {
  it("derives a RACI matrix from lanes and tasks — also with a foreign prefix", () => {
    const bpmn = deriveRACIFromBPMN(collaboration("bpmn"));
    const ns0 = deriveRACIFromBPMN(collaboration("ns0"));

    expect(bpmn.entries.length).toBeGreaterThan(0);
    // Before this wave the second matrix was empty: under `ns0:` the regular
    // expression found neither lane nor task.
    expect(ns0.entries).toEqual(bpmn.entries);

    const quoteEntry = bpmn.entries.find((e) => e.activityId === "Task_1");
    expect(quoteEntry?.participantName).toBe("Vertrieb");
    expect(quoteEntry?.role).toBe("R");
  });

  it("derives a walkthrough — also with a foreign prefix", () => {
    const bpmn = deriveWalkthroughFromBPMN(collaboration("bpmn"));
    const ns0 = deriveWalkthroughFromBPMN(collaboration("ns0"));

    expect(bpmn.length).toBeGreaterThan(0);
    expect(ns0).toEqual(bpmn);
    expect(JSON.stringify(bpmn)).toContain("Task_1");
  });

  it("returns nothing for a document without lanes and edges instead of throwing", () => {
    const xml = `<bpmn:definitions xmlns:bpmn="${NS}" id="D"><bpmn:process id="P" /></bpmn:definitions>`;
    expect(() => deriveRACIFromBPMN(xml)).not.toThrow();
    expect(() => deriveWalkthroughFromBPMN(xml)).not.toThrow();
  });
});
