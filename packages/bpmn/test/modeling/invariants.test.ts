import { describe, expect, it } from "vitest";
import { openSession } from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import { importXml } from "../../src/model/io";
import {
  checkInvariants,
  formatViolations,
  walkDocument,
  type InvariantCode,
} from "../../src/modeling/invariants";
import type { ModdleElement } from "../../src/modeling/types";

/**
 * **Checking the checker.**
 *
 * An invariant checker that never fires is worse than none: it creates
 * confidence it does not back. Every check therefore gets a test here that
 * **deliberately produces** the corresponding defect and proves that exactly
 * this code is reported.
 *
 * The damage is done raw to the moddle tree, not via modelling commands —
 * the commands are, after all, supposed to be unable to reach that state.
 */

async function tree(xml = SIMPLE_PROCESS): Promise<ModdleElement> {
  const { definitions } = await importXml(xml);
  // The modelling layer's importer adds `incoming`/`outgoing`; for the pure
  // model checks here the same step is performed after the fact.
  const { normalizeFlowRefs } = await import("../../src/modeling/importer");
  normalizeFlowRefs(definitions, []);
  return definitions;
}

function find(definitions: ModdleElement, id: string): ModdleElement {
  const hit = walkDocument(definitions).find((e) => e.element["id"] === id);
  if (!hit) throw new Error(`Element ${id} not found`);
  return hit.element;
}

function codes(definitions: ModdleElement): InvariantCode[] {
  return checkInvariants({ definitions }).map((v) => v.code);
}

describe("the checker is silent on a healthy diagram", () => {
  it("reports nothing for the simple process", async () => {
    expect(checkInvariants({ definitions: await tree() })).toEqual([]);
  });

  it("reports nothing for the collaboration with pools, lanes and sub-process", async () => {
    expect(checkInvariants({ definitions: await tree(COLLABORATION) })).toEqual(
      [],
    );
  });

  it("reports nothing for the diagram with a boundary event", async () => {
    expect(
      checkInvariants({ definitions: await tree(BOUNDARY_PROCESS) }),
    ).toEqual([]);
  });
});

describe("references between the semantic model and DI", () => {
  it("DI_ORPHANED — DI points to a removed element", async () => {
    const definitions = await tree();
    const process = find(definitions, "Process_1");
    const task = find(definitions, "Task_1");
    (process["flowElements"] as ModdleElement[]).splice(
      (process["flowElements"] as ModdleElement[]).indexOf(task),
      1,
    );
    expect(codes(definitions)).toContain("DI_ORPHANED");
  });

  it("DI_MISSING — node without a DI entry", async () => {
    const definitions = await tree();
    const plane = find(definitions, "Plane_1");
    const list = plane["planeElement"] as ModdleElement[];
    list.splice(
      list.findIndex((di) => di["id"] === "Task_1_di"),
      1,
    );
    expect(codes(definitions)).toContain("DI_MISSING");
  });

  it("DI_DUPLICATE — two DI entries for the same element", async () => {
    const definitions = await tree();
    const plane = find(definitions, "Plane_1");
    const list = plane["planeElement"] as ModdleElement[];
    const first = list[0]!;
    // Deliberately built by hand instead of via spread: `moddle` puts `$type`
    // on the prototype chain, a spread would lose it — and the checker would
    // not consider the copy a model element.
    list.push({
      $type: first.$type,
      id: "Kopie_di",
      bpmnElement: first["bpmnElement"],
      bounds: first["bounds"],
      $parent: plane,
    } as unknown as ModdleElement);
    expect(codes(definitions)).toContain("DI_DUPLICATE");
  });

  it("DI_WITHOUT_BPMN_ELEMENT — DI without a back reference", async () => {
    const definitions = await tree();
    const di = find(definitions, "Task_1_di");
    delete di["bpmnElement"];
    expect(codes(definitions)).toContain("DI_WITHOUT_BPMN_ELEMENT");
  });

  it("DI_BOUNDS_INVALID — shape with zero area", async () => {
    const definitions = await tree();
    const bounds = find(definitions, "Task_1_di")["bounds"] as ModdleElement;
    bounds["width"] = 0;
    expect(codes(definitions)).toContain("DI_BOUNDS_INVALID");
  });

  it("DI_WAYPOINTS_INVALID — edge with one waypoint", async () => {
    const definitions = await tree();
    const edge = find(definitions, "Flow_1_di");
    edge["waypoint"] = [(edge["waypoint"] as ModdleElement[])[0]!];
    expect(codes(definitions)).toContain("DI_WAYPOINTS_INVALID");
  });
});

describe("both-sidedness of flow references", () => {
  it("OUTGOING_MISSING — sourceRef set, outgoing not", async () => {
    const definitions = await tree();
    find(definitions, "StartEvent_1")["outgoing"] = [];
    expect(codes(definitions)).toContain("OUTGOING_MISSING");
  });

  it("INCOMING_MISSING — targetRef set, incoming not", async () => {
    const definitions = await tree();
    find(definitions, "Task_1")["incoming"] = [];
    expect(codes(definitions)).toContain("INCOMING_MISSING");
  });

  it("OUTGOING_STALE — outgoing refers to a removed flow", async () => {
    const definitions = await tree();
    const process = find(definitions, "Process_1");
    const flow = find(definitions, "Flow_1");
    const list = process["flowElements"] as ModdleElement[];
    list.splice(list.indexOf(flow), 1);
    expect(codes(definitions)).toContain("OUTGOING_STALE");
  });

  it("FLOW_WITHOUT_SOURCE — flow without sourceRef", async () => {
    const definitions = await tree();
    delete find(definitions, "Flow_1")["sourceRef"];
    expect(codes(definitions)).toContain("FLOW_WITHOUT_SOURCE");
  });

  it("DEFAULT_FLOW_DANGLING — default points to a foreign flow", async () => {
    const definitions = await tree();
    find(definitions, "Gateway_1")["default"] = find(definitions, "Flow_1");
    expect(codes(definitions)).toContain("DEFAULT_FLOW_DANGLING");
  });
});

describe("containment and IDs", () => {
  it("NODE_IN_TWO_CONTAINERS — node in two flowElements lists", async () => {
    const definitions = await tree(COLLABORATION);
    const processB = find(definitions, "Process_B");
    const task = find(definitions, "Task_A1");
    (processB["flowElements"] as ModdleElement[]).push(task);
    expect(codes(definitions)).toContain("NODE_IN_TWO_CONTAINERS");
  });

  it("DUPLICATE_ID — two elements with the same id", async () => {
    const definitions = await tree();
    find(definitions, "Task_1")["id"] = "Gateway_1";
    expect(codes(definitions)).toContain("DUPLICATE_ID");
  });

  it("CONTAINER_MISMATCH — flow node in a collaboration", async () => {
    // `bpmn:Collaboration` has no `flowElements`. `moddle` accepts the
    // property in memory and does not write it on export — the node would be
    // there in the editor and gone from the file.
    const definitions = await tree(COLLABORATION);
    const collaboration = find(definitions, "Collaboration_1");
    const task = find(definitions, "Task_A1");
    collaboration["flowElements"] = [task];
    task["$parent"] = collaboration;
    expect(codes(definitions)).toContain("CONTAINER_MISMATCH");
  });

  it("PARENT_LINK_BROKEN — $parent points elsewhere", async () => {
    const definitions = await tree();
    find(definitions, "Task_1")["$parent"] = find(definitions, "Gateway_1");
    expect(codes(definitions)).toContain("PARENT_LINK_BROKEN");
  });
});

describe("Lanes", () => {
  it("LANE_REF_NOT_IN_DOCUMENT — flowNodeRef to a removed element", async () => {
    const definitions = await tree(COLLABORATION);
    const process = find(definitions, "Process_A");
    const task = find(definitions, "Task_A1");
    const list = process["flowElements"] as ModdleElement[];
    list.splice(list.indexOf(task), 1);
    expect(codes(definitions)).toContain("LANE_REF_NOT_IN_DOCUMENT");
  });

  it("LANE_REF_DUPLICATE — node in two lanes of the same level", async () => {
    const definitions = await tree(COLLABORATION);
    const lane2 = find(definitions, "Lane_A2");
    (lane2["flowNodeRef"] as ModdleElement[]).push(
      find(definitions, "Task_A1"),
    );
    expect(codes(definitions)).toContain("LANE_REF_DUPLICATE");
  });

  it("LANE_REF_FOREIGN_PROCESS — flowNodeRef to a node of another process", async () => {
    const definitions = await tree(COLLABORATION);
    const lane = find(definitions, "Lane_A1");
    (lane["flowNodeRef"] as ModdleElement[]).push(find(definitions, "Task_B1"));
    expect(codes(definitions)).toContain("LANE_REF_FOREIGN_PROCESS");
  });
});

describe("boundary events", () => {
  it("BOUNDARY_WITHOUT_HOST — attachedToRef missing", async () => {
    const definitions = await tree(BOUNDARY_PROCESS);
    delete find(definitions, "Boundary_1")["attachedToRef"];
    expect(codes(definitions)).toContain("BOUNDARY_WITHOUT_HOST");
  });

  it("BOUNDARY_HOST_NOT_ACTIVITY — attachedToRef points to an event", async () => {
    const definitions = await tree(BOUNDARY_PROCESS);
    find(definitions, "Boundary_1")["attachedToRef"] = find(
      definitions,
      "End_A",
    );
    expect(codes(definitions)).toContain("BOUNDARY_HOST_NOT_ACTIVITY");
  });
});

describe("graphical tree", () => {
  it("GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT — businessObject removed from the tree", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const process = boFor(session.definitions(), "Process_1");
    const list = process["flowElements"] as ModdleElement[];
    const task = boFor(session.definitions(), "Task_1");
    list.splice(list.indexOf(task), 1);

    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT",
    );
    session.destroy();
  });

  it("DI_BOUNDS_MISMATCH — graphic and DI diverge", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    // Tinker with the graphic directly, without a command — exactly what the
    // updater is meant to prevent.
    session.shape("Task_1").x = 999;
    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "DI_BOUNDS_MISMATCH",
    );
    session.destroy();
  });

  it("BOUNDARY_HOST_MISMATCH — graphical host and attachedToRef differ", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    const boundary = session.shape("Boundary_1");
    boundary.businessObject["attachedToRef"] = boFor(
      session.definitions(),
      "End_A",
    );
    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "BOUNDARY_HOST_MISMATCH",
    );
    session.destroy();
  });

  it("SEMANTIC_WITHOUT_GRAPHIC — element in the plane but without a graphic", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    session.elementRegistry.remove("Task_1");
    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "SEMANTIC_WITHOUT_GRAPHIC",
    );
    session.destroy();
  });
});

describe("using the checker", () => {
  it("formats findings readably", async () => {
    const definitions = await tree();
    delete find(definitions, "Flow_1")["sourceRef"];
    const text = formatViolations(checkInvariants({ definitions }), "Testlauf");
    expect(text).toContain("Testlauf");
    expect(text).toContain("FLOW_WITHOUT_SOURCE");
  });

  it("respects the ignore list", async () => {
    const definitions = await tree();
    delete find(definitions, "Flow_1")["sourceRef"];
    expect(
      checkInvariants({ definitions, ignore: ["FLOW_WITHOUT_SOURCE"] }).map(
        (v) => v.code,
      ),
    ).not.toContain("FLOW_WITHOUT_SOURCE");
  });

  it("never throws, not even on a completely broken tree", () => {
    const broken = { $type: "bpmn:Definitions" } as ModdleElement;
    expect(() => checkInvariants({ definitions: broken })).not.toThrow();
  });
});

function boFor(definitions: ModdleElement, id: string): ModdleElement {
  return find(definitions, id);
}
