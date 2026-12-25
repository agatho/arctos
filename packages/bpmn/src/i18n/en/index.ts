/**
 * [OP-546] The engine's English catalogue: one file per source area, so that
 * a change in one area never touches another area's file.
 */
import { DRAW_TEXT } from "./draw";
import { EDITOR_TEXT } from "./editor";
import { EDITOR_MENUS_TEXT } from "./editor-menus";
import { GRC_TEXT } from "./grc";
import { MODELING_TEXT } from "./modeling";
import { VIEWER_TEXT } from "./viewer";

export const EN_TEXT = {
  ...DRAW_TEXT,
  ...EDITOR_TEXT,
  ...EDITOR_MENUS_TEXT,
  ...GRC_TEXT,
  ...MODELING_TEXT,
  ...VIEWER_TEXT,
} as const;

export type BpmnTextKey = keyof typeof EN_TEXT;
