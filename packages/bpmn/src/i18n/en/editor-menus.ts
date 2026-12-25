/**
 * [OP-546] English text of the editor's menus and direct-manipulation
 * features (context pad, replace menu, creation, connect, bendpoints,
 * copy/paste, containers, resize). Keys start with `editor.`; the rest of
 * `src/editor` is in `./editor.ts`. See `../text.ts`.
 */
export const EDITOR_MENUS_TEXT = {
  // -- context pad (ContextPadProvider, ContextPadChrome) -------------------
  "editor.contextPad.boundaryItem.title": "Boundary event",
  "editor.contextPad.boundaryItem.description":
    "Disruption or deadline on the boundary of the activity",
  "editor.contextPad.annotationItem.title": "Annotation",
  "editor.contextPad.annotationItem.description":
    "Note, connected to the element",
  "editor.contextPad.editLabel": "Edit label (F2)",
  "editor.contextPad.connect": "Connect (key C)",
  "editor.contextPad.append": "Append {title}",
  "editor.contextPad.appendAnnotation": "Add annotation",
  "editor.contextPad.attachToActivity": "Attach to an activity (key M)",
  "editor.contextPad.attachBoundary": "Attach boundary event",
  "editor.contextPad.drillDown": "Open level (key O)",
  "editor.contextPad.replace": "Change type (key R)",
  "editor.contextPad.addLaneBelow": "Insert lane below",
  "editor.contextPad.laneAddedBelow": "Lane inserted below {element}.",
  "editor.contextPad.removeLane": "Remove lane",
  "editor.contextPad.laneRemoved": "Lane removed.",
  "editor.contextPad.addBendpoint": "Add bendpoint (key B)",
  "editor.contextPad.reconnectStart": "Reconnect the start of the edge",
  "editor.contextPad.reconnectEnd": "Reconnect the end of the edge",
  "editor.contextPad.delete": "Delete (Del)",
  "editor.contextPad.alignLeft": "Align left",
  "editor.contextPad.alignCenter": "Align horizontally centred",
  "editor.contextPad.alignRight": "Align right",
  "editor.contextPad.alignTop": "Align top",
  "editor.contextPad.alignMiddle": "Align vertically centred",
  "editor.contextPad.alignBottom": "Align bottom",
  "editor.contextPad.distributeHorizontal": "Distribute horizontally evenly",
  "editor.contextPad.distributeVertical": "Distribute vertically evenly",
  "editor.contextPad.copy": "Copy (Ctrl+C)",
  "editor.contextPad.deleteSelection": "Delete selection (Del)",
  "editor.contextPad.nothingToDelete": "There is nothing that can be deleted.",
  "editor.contextPad.deleted": "{names} deleted. Undo with Ctrl and Z.",
  "editor.contextPad.closed": "Context menu closed.",
  "editor.contextPad.group.edit": "Edit",
  "editor.contextPad.group.append": "Append",
  "editor.contextPad.group.connect": "Connect",
  "editor.contextPad.group.structure": "Structure",
  "editor.contextPad.group.align": "Align and distribute",
  "editor.contextPad.group.remove": "Remove",
  "editor.contextPad.group.navigate": "Navigate",
  "editor.contextPad.toolbarLabel.multiple":
    "Actions for {n} selected elements",
  "editor.contextPad.toolbarLabel.fallback": "Actions for the element",
  "editor.contextPad.toolbarLabel.single": "Actions for {element}",

  // -- replace menu (ReplaceMenu) -------------------------------------------
  "editor.replace.noOptions":
    "There is no permitted type change for {element}.",
  "editor.replace.menuLabel": "Change type for {element}",
  "editor.replace.opened":
    "Change type for {element}. {n} options. Arrow keys choose, Escape closes.",
  "editor.replace.notAllowed":
    "Changing to {option} is not permitted for {element}.",
  "editor.replace.done":
    "Type changed to {option}. The identifier {id} is kept.",
  "editor.replace.cancelled": "Type change cancelled.",

  // -- element creation (ElementCreation) -----------------------------------
  "editor.create.noContainer":
    "{title} cannot be placed here: there is no permitted container.",
  "editor.create.notAllowedHere":
    "{title} is not permitted at this point under the BPMN rules.",
  "editor.create.created": "{title} created. Label with F2.",
  "editor.create.createdIn": "{title} created in {container}. Label with F2.",
  "editor.create.sourceWithoutContainer":
    "The source element does not belong to any container.",
  "editor.create.notAllowedInContainer":
    "{title} is not permitted in this container.",
  "editor.create.noConnection":
    "No connection from {source} to {title} is permitted.",
  "editor.create.appended":
    "{title} appended to {source} and connected. Label with F2.",
  "editor.create.notAttachable":
    "{title} cannot be attached: the boundary of an activity takes an event.",
  "editor.create.noBoundaryOn": "No boundary event can be attached to {host}.",
  "editor.create.hostWithoutContainer":
    "The host does not belong to any container.",
  "editor.create.attachedConverted":
    "{title} attached to {host} and converted into a boundary event. Label with F2.",
  "editor.create.attached": "{title} attached to {host}. Label with F2.",
  "editor.create.cannotAttach": "{element} cannot be attached to {host}.",
  "editor.create.existingAttached": "{element} attached to {host}.",
  "editor.create.existingAttachedConverted":
    "{type} attached to {host} and converted into a boundary event. The identifier {id} is kept.",
  "editor.create.asBoundary": "{title} as boundary event",
  "editor.create.describe.fallback": "the element",
  "editor.create.describe.named": '{type} "{name}"',

  // -- connect mode (ConnectMode) -------------------------------------------
  "editor.connect.started":
    "Connecting from {source}. {count}. Arrow keys choose, Enter connects, Escape cancels.",
  "editor.connect.reconnectSourceStarted":
    "Reconnect the start of {connection}. {count}. Arrow keys choose, Enter applies, Escape cancels.",
  "editor.connect.reconnectTargetStarted":
    "Reconnect the end of {connection}. {count}. Arrow keys choose, Enter applies, Escape cancels.",
  "editor.connect.noTargets":
    "Under the BPMN rules nothing can be connected from {source}.",
  "editor.connect.noReconnectTargets":
    "There is no permitted target for this end of the edge.",
  "editor.connect.connected": "{source} connected to {target}: {connection}.",
  "editor.connect.reconnectedSource":
    "Start of {connection} reconnected to {target}.",
  "editor.connect.reconnectedTarget":
    "End of {connection} reconnected to {target}.",
  "editor.connect.cancelled": "Cancelled.",
  "editor.connect.current": "Target {index} of {total}: {target}.",
  "editor.connect.targets.one": "one permitted target",
  "editor.connect.targets.other": "{n} permitted targets",

  // -- bendpoints (BendpointEditing) ----------------------------------------
  "editor.bendpoints.noGeometry": "This edge has no geometry.",
  "editor.bendpoints.noSegment": "This edge has no such segment.",
  "editor.bendpoints.added":
    "Bendpoint {index} of {total} added to {connection}.",
  "editor.bendpoints.noBendpoint": "This edge has no such bendpoint.",
  "editor.bendpoints.moved": "Bendpoint {index} moved to {x}, {y}.",
  "editor.bendpoints.removed": "Bendpoint {index} removed. {remaining}.",
  "editor.bendpoints.notEditable":
    "The geometry of {connection} cannot be changed.",
  "editor.bendpoints.noneRemaining": "No bendpoints left",
  "editor.bendpoints.remaining.one": "One bendpoint left",
  "editor.bendpoints.remaining.other": "{n} bendpoints left",

  // -- copy and paste (CopyPaste) -------------------------------------------
  "editor.copyPaste.nothingSelected": "Nothing is selected.",
  "editor.copyPaste.copied": "{count} copied.",
  "editor.copyPaste.copiedWithGrc":
    "{count} copied, including the GRC details.",
  "editor.copyPaste.cut": "{count} cut.",
  "editor.copyPaste.clipboardEmpty": "The clipboard is empty.",
  "editor.copyPaste.noPasteTarget":
    "The content of the clipboard cannot be pasted at this point.",
  "editor.copyPaste.nothingPasted": "Nothing was pasted.",
  "editor.copyPaste.pasted": "{count} pasted. New identifiers assigned.",
  "editor.copyPaste.pastedWithGrc":
    "{count} pasted, GRC details carried over. New identifiers assigned.",
  "editor.copyPaste.nothingDuplicated": "Nothing was duplicated.",
  "editor.copyPaste.duplicated":
    "{count} duplicated. New identifiers assigned.",
  "editor.copyPaste.elements.one": "One element",
  "editor.copyPaste.elements.other": "{n} elements",

  // -- container mode (ContainerMode) ---------------------------------------
  "editor.container.nothingSelected": "No element is selected.",
  "editor.container.noTargets":
    "Under the BPMN rules {element} cannot be put into any other container.",
  "editor.container.started":
    "Change container for {element}. {count}. Arrow keys choose, Enter puts it in, Escape cancels.",
  "editor.container.moved": "{element} is now in {target}.",
  "editor.container.cancelled": "Cancelled.",
  "editor.container.currentAttach": "Attach to {index} of {total}: {target}.",
  "editor.container.currentContainer":
    "Container {index} of {total}: {target}.",
  "editor.container.targets.one": "one permitted container",
  "editor.container.targets.other": "{n} permitted containers",

  // -- resize (ResizeBehavior) ----------------------------------------------
  "editor.resize.notResizable": "{element} cannot be resized.",
  "editor.resize.minimumReached": "Minimum size reached: {width} by {height}.",
  "editor.resize.notAllowed": "This size is not permitted under the rules.",
  "editor.resize.resized": "{element} is now {width} by {height}.",
} as const satisfies Record<`editor.${string}`, string>;
