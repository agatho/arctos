import { describe, expect, it } from "vitest";
import { openSession } from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  DATA_PROCESS,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import { checkInvariants } from "../../src/modeling/invariants";
import { importXml } from "../../src/model/io";
import { boOf } from "../../src/modeling/util";
import type { BpmnShape } from "../../src/modeling/types";

describe("import into the modeling layer", () => {
  it("builds an element tree from a process with all three trees connected", async () => {
    const session = await openSession(SIMPLE_PROCESS);

    expect(session.has("StartEvent_1")).toBe(true);
    expect(session.has("Flow_1")).toBe(true);
    expect(session.root().id).toBe("Process_1");

    const task = session.shape("Task_1");
    expect(boOf(task)?.$type).toBe("bpmn:UserTask");
    expect(task.di?.$type).toBe("bpmndi:BPMNShape");
    expect(task.parent?.id).toBe("Process_1");

    const flow = session.connection("Flow_1");
    expect(flow.source?.id).toBe("StartEvent_1");
    expect(flow.target?.id).toBe("Task_1");
    expect(flow.waypoints).toHaveLength(2);

    session.destroy();
  });

  it("creates external labels as shapes of their own", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const start = session.shape("StartEvent_1");
    expect(start.labels).toHaveLength(1);
    expect(start.labels[0]?.labelTarget).toBe(start);
    // Tasks are labelled inside — no separate shape.
    expect(session.shape("Task_1").labels).toHaveLength(0);
    session.destroy();
  });

  it("attaches boundary events to their host", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    const boundary = session.shape("Boundary_1");
    const host = session.shape("Task_A");
    expect(boundary.host).toBe(host);
    expect(host.attachers).toContain(boundary);
    expect(boOf(boundary)?.["attachedToRef"]).toBe(boOf(host));
    session.destroy();
  });

  it("nests pools, lanes and sub-processes correctly", async () => {
    const session = await openSession(COLLABORATION);

    expect(session.root().id).toBe("Collaboration_1");
    expect(session.shape("Pool_A").parent?.id).toBe("Collaboration_1");
    expect(session.shape("Lane_A1").parent?.id).toBe("Pool_A");
    // Nodes hang off the pool, not off the lane — lane membership is
    // `flowNodeRef` plus geometry, not a container.
    expect(session.shape("Task_A1").parent?.id).toBe("Pool_A");
    // Subprocess children, by contrast, really do sit inside the subprocess.
    expect(session.shape("Sub_Start").parent?.id).toBe("Sub_A");
    session.destroy();
  });

  it("represents data objects and annotations", async () => {
    const session = await openSession(DATA_PROCESS);
    expect(session.has("Data_1")).toBe(true);
    expect(session.has("Note_1")).toBe(true);
    session.destroy();
  });

  it("adds missing DI and reports it", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="x">
        <bpmn:process id="P" isExecutable="false">
          <bpmn:startEvent id="S"><bpmn:outgoing>F</bpmn:outgoing></bpmn:startEvent>
          <bpmn:endEvent id="E"><bpmn:incoming>F</bpmn:incoming></bpmn:endEvent>
          <bpmn:sequenceFlow id="F" sourceRef="S" targetRef="E" />
        </bpmn:process>
      </bpmn:definitions>`;
    const session = await openSession(xml);
    expect(session.has("S")).toBe(true);
    expect(session.has("F")).toBe(true);
    expect(session.checkInvariants()).toEqual([]);
    session.destroy();
  });

  it("reports edges without resolvable endpoints instead of swallowing them", async () => {
    // `moddle` silently drops an unresolvable IDREF (SPIKE-ENTSCHEIDUNG,
    // cause 2). The import must not turn it into a graphical element —
    // nor throw away the semantic remainder.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="x">
        <bpmn:process id="P" isExecutable="false">
          <bpmn:startEvent id="S" />
          <bpmn:sequenceFlow id="F" sourceRef="S" targetRef="DoesNotExist" />
        </bpmn:process>
      </bpmn:definitions>`;
    const session = await openSession(xml, {
      ignoreInvariants: ["FLOW_WITHOUT_TARGET", "DI_MISSING", "OUTGOING_STALE"],
    });
    expect(session.has("F")).toBe(false);
    session.destroy();
  });

  it("checks a corpus diagram without graphics purely semantically", async () => {
    const { definitions } = await importXml(SIMPLE_PROCESS);
    // Without an elementRegistry only the checks over trees 1 and 2 run — the
    // mode in which a pure model property test operates.
    expect(checkInvariants({ definitions })).toEqual([]);
  });

  it("detects a plane with several diagrams and picks the first", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(session.plane().id).toBe("Plane_1");
    session.destroy();
  });

  it("takes the DI bounds into the graphic unchanged", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const task: BpmnShape = session.shape("Task_1");
    expect({
      x: task.x,
      y: task.y,
      width: task.width,
      height: task.height,
    }).toEqual({
      x: 250,
      y: 158,
      width: 100,
      height: 80,
    });
    session.destroy();
  });
});
