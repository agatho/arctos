/**
 * [OP-546] English text of `src/editor`. Keys start with `editor.`; see
 * `../text.ts` for placeholders and counts.
 */
export const EDITOR_TEXT = {
  "editor.disabledReason": "Editing requires the process modeller role.",

  // Keyboard.ts
  "editor.keyboard.spaceNeedsOrigin":
    "Making space needs an element to start from.",
  "editor.keyboard.bendpointsEnded": "Bendpoint editing ended.",
  "editor.keyboard.bendpointAt": "Bendpoint {index} of {count} at {x}, {y}.",
  "editor.keyboard.bendpointMode.one":
    "Bendpoint editing on {element}. {n} bendpoint. Arrow keys select, Shift and arrow moves, Del removes, Escape ends.",
  "editor.keyboard.bendpointMode.other":
    "Bendpoint editing on {element}. {n} bendpoints. Arrow keys select, Shift and arrow moves, Del removes, Escape ends.",
  "editor.keyboard.bendpointsOnlyOnEdges": "Only an edge has bendpoints.",
  "editor.keyboard.noElementSelected": "No element is selected.",
  "editor.keyboard.noElementFocused": "No element has the focus.",
  "editor.keyboard.nothingSelected": "Nothing is selected.",
  "editor.keyboard.noShapeSelected": "No shape is selected.",
  "editor.keyboard.nothingToUndo": "There is nothing to undo.",
  "editor.keyboard.undone": "Undone.",
  "editor.keyboard.nothingToRedo": "There is nothing to redo.",
  "editor.keyboard.redone": "Redone.",
  "editor.keyboard.deleted.one": "{n} element deleted.",
  "editor.keyboard.deleted.other": "{n} elements deleted.",
  "editor.keyboard.movedTo": "{element} moved to {x}, {y}.",
  "editor.keyboard.movedBy": "{n} elements moved by {dx}, {dy}.",
  "editor.keyboard.contextPadOpened":
    "Context menu open. Tab and arrow keys select, Escape closes.",
  "editor.keyboard.canvasRegion": "Canvas.",
  "editor.keyboard.selectedAll.one": "{n} element selected.",
  "editor.keyboard.selectedAll.other": "{n} elements selected.",
  "editor.keyboard.removedFromSelection":
    "{element} removed from the selection. {n} selected.",
  "editor.keyboard.addedToSelection":
    "{element} added to the selection. {n} selected.",

  // KeyboardHelp.ts
  "editor.help.title": "Keyboard operation",
  "editor.help.opened": "Keyboard help open, {n} shortcuts. Escape closes.",
  "editor.help.closed": "Keyboard help closed.",
  "editor.help.group.edit": "Edit",
  "editor.help.group.modes": "Modes",
  "editor.help.group.tools": "Tools",
  "editor.help.group.navigate": "Find and move",
  "editor.help.keys.delete": "Del / Backspace",
  "editor.help.keys.moveGrid": "Shift + Arrow",
  "editor.help.keys.moveFine": "Shift + Alt + Arrow",
  "editor.help.keys.resize": "Ctrl + Shift + Arrow",
  "editor.help.keys.undo": "Ctrl + Z",
  "editor.help.keys.redo": "Ctrl + Y, Ctrl + Shift + Z",
  "editor.help.keys.clipboard": "Ctrl + C / X / V / D",
  "editor.help.keys.selectAll": "Ctrl + A",
  "editor.help.keys.addToSelection": "Ctrl + Space",
  "editor.help.keys.selectContainer": "Ctrl + Shift + A",
  "editor.help.keys.selectRange": "Shift + Space",
  "editor.help.keys.reconnectEnd": "Shift + R",
  "editor.help.keys.levelUp": "Shift + O",
  "editor.help.keys.region": "F6 / Shift + F6",
  "editor.help.keys.contextMenu": "Shift + F10, Context menu",
  "editor.help.row.label": "Edit the label",
  "editor.help.row.delete": "Delete the selection",
  "editor.help.row.moveGrid": "Move the selection on the grid",
  "editor.help.row.moveFine": "Move the selection finely",
  "editor.help.row.resize": "Make the selection larger/smaller",
  "editor.help.row.undo": "Undo",
  "editor.help.row.redo": "Redo",
  "editor.help.row.clipboard": "Copy / cut / paste / duplicate",
  "editor.help.row.selectAll": "Select all",
  "editor.help.row.addToSelection": "Add the focused element to the selection",
  "editor.help.row.selectContainer":
    "Select everything in the same container (everything in this lane)",
  "editor.help.row.selectRange":
    "Select the range from the anchor to the focused element",
  "editor.help.row.connect": "Connect (cycle through targets, Enter connects)",
  "editor.help.row.container":
    "Place into another container (pool, lane, subprocess)",
  "editor.help.row.replace": "Change type; on an edge: reattach the start",
  "editor.help.row.reconnectEnd": "Reattach the end of an edge",
  "editor.help.row.bendpoints": "Edit the bendpoints of an edge",
  "editor.help.row.cancel": "Cancel a mode or menu",
  "editor.help.row.hand": "Hand tool: drag the view (keyboard: Ctrl + Arrow)",
  "editor.help.row.lasso":
    "Lasso tool: frame selection (keyboard: Ctrl + Shift + A)",
  "editor.help.row.space":
    "Make space: with the arrow keys from the focused element",
  "editor.help.row.find": "Search in the diagram",
  "editor.help.row.levelDown": "Open the level of a subprocess (drill-down)",
  "editor.help.row.levelUp": "One level back",
  "editor.help.row.region": "Switch region: canvas ↔ palette",
  "editor.help.row.contextMenu": "Open the context menu on the element",
  "editor.help.row.grid": "Toggle snapping to the grid",
  "editor.help.row.help": "This help",

  // Tools.ts
  "editor.tools.hand.title": "Hand tool",
  "editor.tools.hand.description":
    "Move the view without selecting anything. With the keyboard: Ctrl and an arrow key.",
  "editor.tools.lasso.title": "Lasso tool",
  "editor.tools.lasso.description":
    "Select several elements with a frame. With the keyboard: Ctrl, Shift and A selects everything in the container.",
  "editor.tools.space.title": "Make space",
  "editor.tools.space.description":
    "Insert or remove space. With the keyboard: arrow keys from the focused element.",
  "editor.tools.switchedOn":
    "{title} on. {description} Escape switches it off.",
  "editor.tools.switchedOff": "{title} off.",
  "editor.tools.spaceUnavailable": "Making space is not available here.",
  "editor.tools.nothingBehind": "Nothing behind {element} needed the space.",
  "editor.tools.spaceInserted":
    "{amount} pixels of space inserted behind {element}. {moved} elements moved, {resized} enlarged.",
  "editor.tools.spaceRemoved":
    "{amount} pixels of space removed behind {element}. {moved} elements moved.",

  // RangeSelection.ts
  "editor.selection.noElementFocused": "No element has the focus.",
  "editor.selection.noContainer": "This element has no container.",
  "editor.selection.nothingSelectable":
    "Nothing in this container can be selected.",
  "editor.selection.containerSelected.one":
    "{n} element in {container} selected.",
  "editor.selection.containerSelected.other":
    "{n} elements in {container} selected.",
  "editor.selection.anchorSet":
    "{element} set as the start. Move to the end element and press Shift and Space.",
  "editor.selection.outsideLevel": "The start or the end is not on this level.",
  "editor.selection.rangeSelected":
    "{n} elements from {from} to {to} selected.",
  "editor.selection.containerName": "“{name}”",
  "editor.selection.thisDiagram": "this diagram",

  // Find.ts
  "editor.find.label": "Search in the diagram",
  "editor.find.opened":
    "Search open. Enter jumps to the next match, Shift+Enter to the previous one, Escape closes.",
  "editor.find.closed": "Search closed.",
  "editor.find.noMatches": "no match",
  "editor.find.matches.one": "{n} match",
  "editor.find.matches.other": "{n} matches",
  "editor.find.match": "Match {index} of {count}: {element}.",

  // LabelEditing.ts
  "editor.label.notLabellable": "{element} cannot be labelled.",
  "editor.label.inputLabel":
    "Label of {element}. Enter applies, Escape discards.",
  "editor.label.editing": "Editing the label of {element}. Escape discards.",
  "editor.label.removed": "Label of {element} removed.",
  "editor.label.labelled": "{element} labelled “{value}”.",
  "editor.label.unchanged": "Label unchanged.",
  "editor.label.discarded": "Label discarded.",

  // AlignDistribute.ts
  "editor.align.needTwo": "Aligning needs at least two selected elements.",
  "editor.align.needThree":
    "Distributing needs at least three selected elements.",
  "editor.align.aligned.left": "{n} elements aligned left.",
  "editor.align.aligned.center": "{n} elements centred horizontally.",
  "editor.align.aligned.right": "{n} elements aligned right.",
  "editor.align.aligned.top": "{n} elements aligned to the top.",
  "editor.align.aligned.middle": "{n} elements centred vertically.",
  "editor.align.aligned.bottom": "{n} elements aligned to the bottom.",
  "editor.align.distributed.horizontal":
    "{n} elements distributed evenly horizontally.",
  "editor.align.distributed.vertical":
    "{n} elements distributed evenly vertically.",
  "editor.align.gridOn": "Snapping to the grid on.",
  "editor.align.gridOff": "Snapping to the grid off.",

  // PaletteChrome.ts, PaletteProvider.ts
  "editor.palette.label": "Element palette. Arrow keys select, Enter creates.",
  "editor.palette.labelReadOnly": "Element palette (view only). {reason}",
  "editor.palette.left": "Left the palette.",
  "editor.palette.toolTitle": "{title} (key {key}) — {description}",
  "editor.palette.toolLabel": "{title}. {description}",
  "editor.palette.itemTitle": "{title} — {description}",
  "editor.palette.disabledTitle": "{title} ({reason})",

  // catalog.ts
  "editor.catalog.group.tools": "Tools",
  "editor.catalog.group.events": "Events",
  "editor.catalog.group.tasks": "Tasks",
  "editor.catalog.group.gateways": "Gateways",
  "editor.catalog.group.structure": "Structure",
  "editor.catalog.group.data": "Data",
  "editor.catalog.group.artifacts": "Artifacts",
  "editor.catalog.item.startEvent.title": "Start event",
  "editor.catalog.item.startEvent.description": "start of the process",
  "editor.catalog.item.intermediateEvent.title":
    "Intermediate event (catching)",
  "editor.catalog.item.intermediateEvent.description":
    "waits for an event in the flow",
  "editor.catalog.item.timerEvent.title": "Timer event",
  "editor.catalog.item.timerEvent.description":
    "deadline or waiting time in the flow",
  "editor.catalog.item.endEvent.title": "End event",
  "editor.catalog.item.endEvent.description": "end of the process",
  "editor.catalog.item.task.title": "Task",
  "editor.catalog.item.task.description": "unspecified process step",
  "editor.catalog.item.userTask.title": "User task",
  "editor.catalog.item.userTask.description": "a person performs the step",
  "editor.catalog.item.serviceTask.title": "Service task",
  "editor.catalog.item.serviceTask.description": "a system performs the step",
  "editor.catalog.item.businessRuleTask.title": "Business rule task",
  "editor.catalog.item.businessRuleTask.description":
    "attachment point of a DMN decision",
  "editor.catalog.item.exclusiveGateway.title": "Exclusive gateway",
  "editor.catalog.item.exclusiveGateway.description":
    "exactly one path is taken",
  "editor.catalog.item.parallelGateway.title": "Parallel gateway",
  "editor.catalog.item.parallelGateway.description":
    "all paths run at the same time",
  "editor.catalog.item.subProcess.title": "Subprocess",
  "editor.catalog.item.subProcess.description": "expanded subprocess",
  "editor.catalog.item.callActivity.title": "Call of a subprocess",
  "editor.catalog.item.callActivity.description":
    "refers to a separate process",
  "editor.catalog.item.participant.title": "Pool",
  "editor.catalog.item.participant.description":
    "separate participant with its own flow",
  "editor.catalog.item.dataObject.title": "Data object",
  "editor.catalog.item.dataObject.description":
    "carrier of data categories and retention periods",
  "editor.catalog.item.dataStore.title": "Data store",
  "editor.catalog.item.dataStore.description": "persistent storage",
  "editor.catalog.item.textAnnotation.title": "Text annotation",
  "editor.catalog.item.textAnnotation.description": "note on the element",
  "editor.catalog.item.group.title": "Group",
  "editor.catalog.item.group.description":
    "domain bracket around several steps",
  "editor.catalog.definition.message": "Message",
  "editor.catalog.definition.timer": "Timer",
  "editor.catalog.definition.error": "Error",
  "editor.catalog.definition.escalation": "Escalation",
  "editor.catalog.definition.conditional": "Condition",
  "editor.catalog.definition.signal": "Signal",
  "editor.catalog.definition.terminate": "Termination",
  "editor.catalog.withDefinition": "{type}: {definition}",
  "editor.catalog.noTrigger": "{type} without trigger",
} as const satisfies Record<`editor.${string}`, string>;
