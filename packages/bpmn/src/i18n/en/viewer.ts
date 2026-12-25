/**
 * [OP-546] English text of `src/viewer`. Keys start with `viewer.`; see
 * `../text.ts` for placeholders and counts.
 */
export const VIEWER_TEXT = {
  "viewer.quoted": '"{text}"',

  "viewer.a11y.roleDescription": "BPMN process diagram",
  "viewer.a11y.label":
    "Process diagram. The arrow keys move the focus between the elements.",
  "viewer.a11y.step": "Step {index} of {total}",
  "viewer.a11y.lane": "Lane {name}",
  "viewer.a11y.unnamedBranch": "unnamed",
  "viewer.a11y.branches": "{n} outgoing paths: {branches}",
  "viewer.a11y.noOutgoing": "no outgoing path",
  "viewer.a11y.fitted": "View fitted.",
  "viewer.a11y.selected": "{element} selected.",
  "viewer.a11y.left": "Left the diagram.",
  "viewer.a11y.noFocus": "No element has the focus.",
  "viewer.a11y.noPlanes": "This surface has no levels.",
  "viewer.a11y.noOwnPlane": "{element} has no level of its own.",
  "viewer.a11y.topPlane": "This is already the top level.",

  "viewer.canvas.noDiagram": "No diagram is loaded.",
  "viewer.canvas.planeChanged.one":
    "Level {plane}. {n} element. Shift and O go back.",
  "viewer.canvas.planeChanged.other":
    "Level {plane}. {n} elements. Shift and O go back.",

  "viewer.textAlternative.empty": "The diagram contains no elements.",
  "viewer.textAlternative.startsWith": 'The process starts with "{name}".',
  "viewer.textAlternative.starts": "The process has {n} start events: {names}.",
  "viewer.textAlternative.noStart": "The diagram contains no start event.",
  "viewer.textAlternative.stepEnds": 'Step {index}: "{name}"{where} ends here.',
  "viewer.textAlternative.stepLeadsTo":
    'Step {index}: "{name}"{where} leads to "{target}".',
  "viewer.textAlternative.unknownTarget": "an unknown element",
  "viewer.textAlternative.unknown": "unknown",
  "viewer.textAlternative.branchLabelled": 'on "{label}" to "{target}"',
  "viewer.textAlternative.branch": 'to "{target}"',
  "viewer.textAlternative.stepBranches":
    'Step {index}: "{name}"{where} branches into {n} paths: {branches}.',
  "viewer.textAlternative.caption":
    "Text alternative: all elements of the diagram in flow order",
  "viewer.textAlternative.column.index": "No.",
  "viewer.textAlternative.column.name": "Name",
  "viewer.textAlternative.column.type": "Type",
  "viewer.textAlternative.column.container": "Lane / role",
  "viewer.textAlternative.column.predecessors": "Predecessors",
  "viewer.textAlternative.column.successors": "Successors",
  "viewer.textAlternative.unnamed": "(no name)",
} as const satisfies Record<`viewer.${string}`, string>;
