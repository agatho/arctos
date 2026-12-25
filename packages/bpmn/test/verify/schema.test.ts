import { describe, expect, it } from "vitest";
import { loadCorpus } from "../model/corpus";
import {
  checkSchema,
  formatSchemaFindings,
  type SchemaFinding,
} from "../../src/verify/schema";
import { arctosModdle } from "../../src/model/moddle";

/**
 * Guards of the schema check — Wave 2a, OP-043.
 *
 * Two statements, and the first is the more important one:
 *
 *  1. **The checker finds what `bpmn-moddle` swallows.** The evidence for this
 *     sits next to it as a test: the same document once through the checker
 *     and once through `moddle.fromXML`, and the comparison shows that moddle
 *     not only fails to report the defect but *reinterprets* the value.
 *  2. **The whole corpus is clean.** 53 files, no finding — otherwise the
 *     checker would be checking against a schema that its own test material
 *     violates.
 */

function first(findings: readonly SchemaFinding[]): SchemaFinding {
  const finding = findings[0];
  if (!finding) throw new Error("at least one finding was expected");
  return finding;
}

const HEADER = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:camunda="http://camunda.org/schema/1.0/bpmn"
                  id="Definitions_S" targetNamespace="http://arctos.dev/bpmn">`;

function document(body: string): string {
  return `${HEADER}\n  <bpmn:process id="Process_S" isExecutable="false">\n${body}\n  </bpmn:process>\n</bpmn:definitions>`;
}

describe("OP-043 — lexical schema check", () => {
  it('finds `cancelActivity="ja"`, which `bpmn-moddle` silently turns into `false`', async () => {
    const xml = document(
      `    <bpmn:task id="T"/>\n` +
        `    <bpmn:boundaryEvent id="B" attachedToRef="T" cancelActivity="ja"/>`,
    );

    // (a) The checker reports it.
    const findings = checkSchema(xml);
    expect(findings).toHaveLength(1);
    expect(first(findings)).toMatchObject({
      kind: "attribute-type",
      element: "bpmn:boundaryEvent",
      elementId: "B",
      attribute: "cancelActivity",
      value: "ja",
      expected: "Boolean",
    });

    // (b) And that is the reason it works on the text: the parser reports
    //     **nothing** and reinterprets the value. `cancelActivity=false`
    //     means "non-interrupting"; the schema default is `true`. A typo thus
    //     becomes a different process.
    const parsed = await arctosModdle.fromXML(xml);
    expect(parsed.warnings).toHaveLength(0);
    const process = (
      parsed.rootElement["rootElements"] as { flowElements: unknown[] }[]
    )[0];
    const boundary = (
      process?.flowElements as { id?: string; cancelActivity?: unknown }[]
    ).find((element) => element.id === "B");
    expect(boundary?.cancelActivity).toBe(false);
  });

  it("accepts all four spellings of `xsd:boolean` and no fifth", () => {
    for (const value of ["true", "false", "1", "0"]) {
      expect(
        checkSchema(
          document(
            `    <bpmn:task id="T"/>\n    <bpmn:boundaryEvent id="B" attachedToRef="T" cancelActivity="${value}"/>`,
          ),
        ),
        `"${value}" is a valid xsd:boolean`,
      ).toHaveLength(0);
    }
    for (const value of ["TRUE", "yes", "", " true"]) {
      expect(
        checkSchema(
          document(
            `    <bpmn:task id="T"/>\n    <bpmn:boundaryEvent id="B" attachedToRef="T" cancelActivity="${value}"/>`,
          ),
        ),
        `"${value}" is not a valid xsd:boolean`,
      ).toHaveLength(1);
    }
  });

  it("reports an unknown attribute on a known type", () => {
    const findings = checkSchema(
      document(`    <bpmn:task id="T" laufzeit="12"/>`),
    );
    expect(first(findings)).toMatchObject({
      kind: "unknown-attribute",
      attribute: "laufzeit",
    });
  });

  it("leaves foreign namespaces alone", () => {
    // Preserving foreign extensions is a promise of this layer; the checker
    // must not turn them into a complaint.
    expect(
      checkSchema(
        document(
          `    <bpmn:userTask id="T" camunda:assignee="demo" camunda:async="vielleicht"/>`,
        ),
      ),
    ).toHaveLength(0);
  });

  it("reports an element that is not declared in the BPMN namespace", () => {
    const findings = checkSchema(
      document(`    <bpmn:zwischenschritt id="Z"/>`),
    );
    expect(first(findings)).toMatchObject({
      kind: "unknown-element",
      element: "bpmn:zwischenschritt",
    });
  });

  it("checks the DI too: `dc:Bounds/@width` must be a number", () => {
    const xml = `${HEADER}
  <bpmn:process id="Process_S"/>
  <bpmndi:BPMNDiagram id="D">
    <bpmndi:BPMNPlane id="P" bpmnElement="Process_S">
      <bpmndi:BPMNShape id="S_di" bpmnElement="Process_S">
        <dc:Bounds x="10" y="10" width="breit" height="80"/>
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
    const findings = checkSchema(xml);
    expect(first(findings)).toMatchObject({
      kind: "attribute-type",
      element: "dc:Bounds",
      attribute: "width",
      expected: "Real",
    });
    expect(first(findings).line).toBe(11);
  });

  it("reads nothing from a comment", () => {
    // The line numbers must stay put in the process — otherwise every finding
    // in a commented file points to the wrong line.
    const xml = document(
      `    <!-- <bpmn:boundaryEvent id="X" cancelActivity="ja"/> -->\n    <bpmn:task id="T" laufzeit="1"/>`,
    );
    const findings = checkSchema(xml);
    expect(findings).toHaveLength(1);
    expect(first(findings).attribute).toBe("laufzeit");
    // Line 9: six lines of header, `<bpmn:process>`, the comment, then the
    // task. The comment is replaced by spaces of the same length so that
    // exactly this count holds.
    expect(first(findings).line).toBe(9);
  });

  it("considers the whole corpus schema-conformant", () => {
    // The actual everyday benefit: 53 files that all test tools of this
    // package use as input. If one of them were not conformant, every tool
    // over it would be checking against invalid BPMN.
    const dirty: string[] = [];
    for (const entry of loadCorpus()) {
      const findings = checkSchema(entry.xml);
      if (findings.length > 0) {
        dirty.push(`${entry.name}:\n${formatSchemaFindings(findings)}`);
      }
    }
    expect(dirty, dirty.join("\n\n")).toEqual([]);
  });
});

// ────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 · Acceptance Wave 2] The formatter that nothing had
// executed until now.
//
// `formatSchemaFindings` is called in the corpus test above — but only in the
// branch `findings.length > 0`, and the corpus is clean. So the function ran
// in not a single green run. That is exactly the class this audit has found
// repeatedly: code that runs exclusively in the failure case is code that
// nobody has ever seen run. If it throws, the error message that was meant to
// explain the failure is lost — and the test then fails on its own diagnosis
// instead of on the matter itself.
// ────────────────────────────────────────────────────────────────────

describe("formatSchemaFindings", () => {
  const makeFinding = (over: Partial<SchemaFinding> = {}): SchemaFinding => ({
    kind: "unknown-attribute",
    element: "bpmn:task",
    line: 42,
    detail: "Explanation.",
    ...over,
  });

  it("names line, kind, element and explanation", () => {
    const text = formatSchemaFindings([makeFinding()]);
    expect(text).toContain("line 42");
    expect(text).toContain("[unknown-attribute]");
    expect(text).toContain("bpmn:task");
    expect(text).toContain("Explanation.");
  });

  it("appends id and attribute when they are present", () => {
    const text = formatSchemaFindings([
      makeFinding({ elementId: "Task_1", attribute: "cancelActivity" }),
    ]);
    expect(text).toContain("bpmn:task#Task_1/@cancelActivity");
  });

  it("leaves id and attribute out when they are missing — no `#undefined`", () => {
    const text = formatSchemaFindings([makeFinding()]);
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("#");
    expect(text).not.toContain("/@");
  });

  it("returns the empty string for no finding", () => {
    // The caller inserts the result into a message; `""` is right there,
    // `"undefined"` would not be.
    expect(formatSchemaFindings([])).toBe("");
  });

  it("separates several findings by line and keeps their order", () => {
    const lines = formatSchemaFindings([
      makeFinding({ line: 7, detail: "first" }),
      makeFinding({ line: 9, detail: "second" }),
    ]).split("\n");
    expect(lines).toHaveLength(4); // two lines per finding
    expect(lines[0]).toContain("line 7");
    expect(lines[2]).toContain("line 9");
  });
});
