// Sprint 56: BPMN RACI Derivation Engine
// Parses BPMN XML and extracts RACI matrix from lanes, tasks, and message flows

import type { RACIEntry, RACIMatrix } from "../schemas/bpm-derived";
// [ARCTOS-FULL-2026-08-31 · OP-037] One interpretation of the format.
import { extractBpmn, nodesOfType } from "./bpmn-extract";

interface BpmnElement {
  id: string;
  name: string;
  type: string;
}

interface BpmnLane {
  id: string;
  name: string;
  flowNodeRefs: string[];
}

interface BpmnMessageFlow {
  sourceRef: string;
  targetRef: string;
}

/**
 * Derive a RACI matrix from BPMN XML.
 *
 * Rules:
 * - Activity in a lane => R (Responsible) for the lane owner
 * - Pool/process owner => A (Accountable) for all activities in their pool
 * - Connected via messageFlow source => C (Consulted)
 * - Connected via messageFlow target => I (Informed)
 */
export function deriveRACIFromBPMN(bpmnXml: string): RACIMatrix {
  const activities: { id: string; name: string }[] = [];
  const participants: { id: string; name: string }[] = [];
  const entries: RACIEntry[] = [];

  // Parse XML using regex-based extraction (lightweight, no DOM dependency)
  const lanes = extractLanes(bpmnXml);
  const tasks = extractTasks(bpmnXml);
  const messageFlows = extractMessageFlows(bpmnXml);

  // Build participant list from lanes
  for (const lane of lanes) {
    participants.push({ id: lane.id, name: lane.name });
  }

  // Build activity list from tasks
  for (const task of tasks) {
    activities.push({ id: task.id, name: task.name });
  }

  // Assign R for task-in-lane
  for (const lane of lanes) {
    for (const task of tasks) {
      if (lane.flowNodeRefs.includes(task.id)) {
        entries.push({
          activityId: task.id,
          activityName: task.name,
          participantId: lane.id,
          participantName: lane.name,
          role: "R",
          isOverride: false,
          documents: extractDocumentRefs(bpmnXml, task.id),
          applications: extractApplicationRefs(bpmnXml, task.id),
          risks: extractRiskRefs(bpmnXml, task.id),
        });
      }
    }
  }

  // Assign C/I for message flows
  for (const flow of messageFlows) {
    const sourceLane = findLaneForNode(lanes, flow.sourceRef);
    const targetLane = findLaneForNode(lanes, flow.targetRef);
    const sourceTask = tasks.find((t) => t.id === flow.sourceRef);
    const targetTask = tasks.find((t) => t.id === flow.targetRef);

    if (targetLane && sourceTask) {
      entries.push({
        activityId: sourceTask.id,
        activityName: sourceTask.name,
        participantId: targetLane.id,
        participantName: targetLane.name,
        role: "I",
        isOverride: false,
        documents: [],
        applications: [],
        risks: [],
      });
    }

    if (sourceLane && targetTask) {
      entries.push({
        activityId: targetTask.id,
        activityName: targetTask.name,
        participantId: sourceLane.id,
        participantName: sourceLane.name,
        role: "C",
        isOverride: false,
        documents: [],
        applications: [],
        risks: [],
      });
    }
  }

  return { activities, participants, entries };
}

/**
 * Apply manual overrides to a derived RACI matrix.
 */
export function applyRACIOverrides(
  matrix: RACIMatrix,
  overrides: {
    activityBpmnId: string;
    participantBpmnId: string;
    raciRole: string;
  }[],
): RACIMatrix {
  const updatedEntries = [...matrix.entries];

  for (const override of overrides) {
    const existingIdx = updatedEntries.findIndex(
      (e) =>
        e.activityId === override.activityBpmnId &&
        e.participantId === override.participantBpmnId,
    );
    // [OP-065] `updatedEntries[existingIdx]` appeared three times behind the
    // same condition `existingIdx >= 0`. Taking it out once instead of
    // indexing three times turns condition and access into one statement;
    // `?.`/`?? []` yield the same fallback value as the former `: []`
    // branches.
    const existing = existingIdx >= 0 ? updatedEntries[existingIdx] : undefined;

    const entry: RACIEntry = {
      activityId: override.activityBpmnId,
      activityName:
        matrix.activities.find((a) => a.id === override.activityBpmnId)?.name ??
        "",
      participantId: override.participantBpmnId,
      participantName:
        matrix.participants.find((p) => p.id === override.participantBpmnId)
          ?.name ?? "",
      role: override.raciRole as "R" | "A" | "C" | "I",
      isOverride: true,
      documents: existing?.documents ?? [],
      applications: existing?.applications ?? [],
      risks: existing?.risks ?? [],
    };

    if (existingIdx >= 0) {
      updatedEntries[existingIdx] = entry;
    } else {
      updatedEntries.push(entry);
    }
  }

  return { ...matrix, entries: updatedEntries };
}

// ─── XML parsing helpers ──────────────────────────────────────
//
// [ARCTOS-FULL-2026-08-31 · OP-037] This used to be five regular expressions
// over the raw XML. They have been replaced by `extractBpmn` — the same
// interpretation of the format that `@grc/bpmn` uses. What the expressions
// got wrong (prefixes, attribute order, empty lanes, comments, entities,
// foreign namespaces) is set out in the header of `bpmn-extract.ts`.

/** The task types that this evaluation counts as a "task". */
const RACI_TASK_LOCAL_NAMES: ReadonlySet<string> = new Set([
  "task",
  "userTask",
  "serviceTask",
  "sendTask",
  "receiveTask",
  "manualTask",
]);

function extractLanes(xml: string): BpmnLane[] {
  return extractBpmn(xml).lanes.map((lane) => ({
    id: lane.id,
    name: lane.name,
    flowNodeRefs: [...lane.flowNodeRefs],
  }));
}

function extractTasks(xml: string): BpmnElement[] {
  return nodesOfType(extractBpmn(xml), RACI_TASK_LOCAL_NAMES).map((node) => ({
    id: node.id,
    // As before: without a name the identifier is shown. In the matrix it is
    // the only way to recognise the row.
    name: node.name || node.id,
    type: node.localName,
  }));
}

function extractMessageFlows(xml: string): BpmnMessageFlow[] {
  return extractBpmn(xml).messageFlows.map((flow) => ({
    sourceRef: flow.sourceRef,
    targetRef: flow.targetRef,
  }));
}

function extractDocumentRefs(xml: string, taskId: string): string[] {
  return [...(extractBpmn(xml).dataInputsByNode.get(taskId) ?? [])];
}

function extractApplicationRefs(_xml: string, _taskId: string): string[] {
  // Application references would be a namespace extension of their own;
  // they do not exist today (unchanged from the regex version).
  return [];
}

function extractRiskRefs(_xml: string, _taskId: string): string[] {
  // Risk overlays hang off the database, not the BPMN (unchanged).
  return [];
}

function findLaneForNode(
  lanes: BpmnLane[],
  nodeId: string,
): BpmnLane | undefined {
  return lanes.find((l) => l.flowNodeRefs.includes(nodeId));
}
