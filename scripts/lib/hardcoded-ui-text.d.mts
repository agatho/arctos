export interface HardcodedTextFinding {
  file: string;
  line: number;
  kind: string;
  text: string;
}
export function isUiText(raw: string): boolean;
export function isInScope(rel: string): boolean;
export function scanSource(
  file: string,
  source: string,
): HardcodedTextFinding[];
