/// <reference lib="dom" />

/**
 * `@grc/bpmn` — our own BPMN engine on `diagram-js` (MIT) and `bpmn-moddle`
 * (MIT).
 *
 * Public surface of the package. The `didi` container stays encapsulated;
 * towards the outside there is exactly one component (`BpmnCanvas`) with a
 * mode switch, the drawing layer for server-side rendering and the
 * accessibility layer.
 *
 * The package **never** imports `bpmn-js` — that is the purpose of the
 * undertaking.
 */

/** GRC diagram layer (Plan §3) — as a namespace, so that nothing collides. */
export * as grc from "./grc/index";

/** Modelling layer (Plan §2.3.1) — as a namespace, so that nothing collides. */
export * as modeling from "./modeling/index";

/** Editor layer (Plan §2.3: palette, ContextPad, labelling, keyboard). */
export * as editor from "./editor/index";

/** [OP-546] User-facing engine text: English catalogue and host hook. */
export {
  createBpmnText,
  EN_TEXT,
  type BpmnText,
  type BpmnTextKey,
  type BpmnTextParams,
  type BpmnTranslate,
} from "./i18n/text";

export { default as drawModule } from "./draw/index";
export {
  BpmnRenderer,
  buildScene,
  describeElement,
  getActivityMarkers,
  getAriaRole,
  getEventDefinitionLabel,
  getEventDefinitionType,
  getLabelText,
  getTypeLabel,
  layoutText,
  measureText,
  renderDefinitions,
  renderScene,
  SUPPORTED_CONNECTION_TYPES,
  SUPPORTED_SHAPE_TYPES,
  toSvgString,
  type Bounds,
  type BpmnConnection,
  type BpmnElement,
  type BpmnRendererConfig,
  type BpmnShape,
  type EventDefinitionType,
  type ModdleElement,
  type Palette,
  type Point,
  type Scene,
  type StaticRenderOptions,
  type StaticRenderResult,
  type TextLayout,
} from "./draw/index";

export {
  BpmnCanvas,
  buildGraphOrder,
  buildTextAlternative,
  findContainerLabel,
  GraphA11y,
  editorModulesFor,
  editorServicesFor,
  isEditable,
  modulesFor,
  renderTextAlternativeTable,
  type A11yHost,
  type BpmnCanvasMode,
  type BpmnCanvasOptions,
  type GraphNode,
  type GraphOrder,
  type EditorModulesOptions,
  type ExportXmlFn,
  type ImportDiagramResult,
  type ImportXmlFn,
  type ImportXmlResult,
  type TextAlternativeModel,
  type TextAlternativeRow,
} from "./viewer/index";
