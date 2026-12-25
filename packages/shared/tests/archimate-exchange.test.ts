import { describe, expect, it } from "vitest";

import {
  buildArchimateExchange,
  parseArchimateExchange,
} from "../src/archimate-exchange";

const ARCHI_EXPORT = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"
       xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
       identifier="id-model">
  <name xml:lang="en">Sample landscape</name>
  <elements>
    <element identifier="id-crm" xsi:type="ApplicationComponent">
      <name xml:lang="en">CRM</name>
      <documentation xml:lang="en">Customer relationship management</documentation>
    </element>
    <element identifier="id-host" xsi:type="Node">
      <name xml:lang="en">Host 1</name>
    </element>
    <element identifier="id-rack" xsi:type="Node">
      <name xml:lang="en">Rack A</name>
    </element>
    <element identifier="id-sales" xsi:type="Capability">
      <name xml:lang="en">Sales</name>
    </element>
    <element identifier="id-goal" xsi:type="Goal">
      <name xml:lang="en">Grow</name>
    </element>
  </elements>
  <relationships>
    <relationship identifier="r1" source="id-crm" target="id-sales" xsi:type="Realization" />
    <relationship identifier="r2" source="id-host" target="id-crm" xsi:type="Assignment" />
    <relationship identifier="r3" source="id-rack" target="id-host" xsi:type="Composition" />
    <relationship identifier="r4" source="id-goal" target="id-sales" xsi:type="Influence" />
  </relationships>
</model>`;

describe("parseArchimateExchange", () => {
  it("maps element types and reports the ones without a counterpart", () => {
    const model = parseArchimateExchange(ARCHI_EXPORT);
    expect(model.elements.map((e) => [e.name, e.type, e.layer])).toEqual([
      ["CRM", "application", "application"],
      ["Host 1", "server", "technology"],
      ["Rack A", "server", "technology"],
      ["Sales", "business_capability", "business"],
    ]);
    expect(model.elements[0]!.description).toBe(
      "Customer relationship management",
    );
    expect(model.skippedElementTypes).toEqual({ Goal: 1 });
  });

  it("turns Assignment and Composition round to the platform direction", () => {
    const model = parseArchimateExchange(ARCHI_EXPORT);
    expect(
      model.relationships.map((r) => [
        r.sourceIdentifier,
        r.type,
        r.targetIdentifier,
      ]),
    ).toEqual([
      ["id-crm", "realizes", "id-sales"],
      ["id-crm", "runs_on", "id-host"],
      ["id-host", "composes", "id-rack"],
    ]);
    // Influence has no counterpart, and it touches the skipped goal.
    expect(model.skippedRelationships).toBe(1);
  });

  it("refuses what is not an exchange file", () => {
    expect(() => parseArchimateExchange("<bpmn:definitions/>")).toThrow(
      /no <model> root element/,
    );
    expect(() => parseArchimateExchange("<model><elements>")).toThrow(
      /not readable as XML/,
    );
  });

  it("does not expand entities", () => {
    const xml = `<?xml version="1.0"?>
<!DOCTYPE model [<!ENTITY x "expanded">]>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <elements><element identifier="a" xsi:type="Node"><name>&x;</name></element></elements>
</model>`;
    expect(parseArchimateExchange(xml).elements[0]!.name).toBe("&x;");
  });
});

describe("buildArchimateExchange", () => {
  it("writes a model that reads back to the same elements and relationships", () => {
    const { xml, skippedElements, skippedRelationships } =
      buildArchimateExchange({
        modelName: "Landscape & more",
        elements: [
          { id: "1", name: "Billing <core>", type: "application" },
          { id: "2", name: "Host", type: "server" },
          { id: "3", name: "Rack", type: "server" },
        ],
        relationships: [
          { id: "r1", sourceId: "1", targetId: "2", type: "runs_on" },
          { id: "r2", sourceId: "2", targetId: "3", type: "composes" },
          { id: "r3", sourceId: "1", targetId: "9", type: "depends_on" },
        ],
      });
    expect(xml).toContain("Landscape &amp; more");
    expect(xml).toContain("Billing &lt;core&gt;");
    expect(skippedElements).toBe(0);
    // r3 points at an element that was not exported.
    expect(skippedRelationships).toBe(1);

    const back = parseArchimateExchange(xml);
    expect(back.elements.map((e) => [e.identifier, e.name, e.type])).toEqual([
      ["id-1", "Billing <core>", "application"],
      ["id-2", "Host", "server"],
      ["id-3", "Rack", "server"],
    ]);
    expect(
      back.relationships.map((r) => [
        r.sourceIdentifier,
        r.type,
        r.targetIdentifier,
      ]),
    ).toEqual([
      ["id-1", "runs_on", "id-2"],
      ["id-2", "composes", "id-3"],
    ]);
  });
});
