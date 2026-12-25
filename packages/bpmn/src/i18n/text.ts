/**
 * [OP-546] The engine's user-facing text.
 *
 * Every sentence the engine shows or announces -- live-region announcements,
 * `aria-label`s, palette and tool names, keyboard help, type labels, legend
 * entries, rule rejections -- goes through {@link BpmnText.t} with a key from
 * the English catalogue in `./en`. Until this point those sentences were
 * hard-coded German, so an English user heard a German screen reader and saw
 * German tool names.
 *
 * The package itself holds English only. A host that wants another language
 * passes {@link BpmnTranslate}: it is asked first and may return `undefined`,
 * in which case the English text is used. The web app answers from its
 * next-intl catalogue (`bpmn.engine.*` in `messages/<locale>/bpmn.json`), so
 * the German text lives where German text belongs.
 *
 * Placeholders are `{name}`. Counts use a `.one` / `.other` key pair and
 * {@link BpmnText.count}, which passes the number as `{n}`; the host side
 * stores the same pair, so no ICU plural syntax is needed on either side.
 *
 * Developer diagnostics (schema and invariant findings, verification
 * reports) are not user-facing and are plain English strings, not keys.
 */
import { EN_TEXT, type BpmnTextKey } from "./en/index";

export type { BpmnTextKey };
export { EN_TEXT };

export type BpmnTextParams = Readonly<Record<string, string | number>>;

/** Host translation hook: `undefined` means "use the English text". */
export type BpmnTranslate = (
  key: BpmnTextKey,
  params?: BpmnTextParams,
) => string | undefined;

/** Keys that exist as a `.one` / `.other` pair, named without the suffix. */
export type BpmnPluralKey = {
  [K in BpmnTextKey]: K extends `${infer Base}.one` ? Base : never;
}[BpmnTextKey];

export interface BpmnText {
  t(key: BpmnTextKey, params?: BpmnTextParams): string;
  /** `{n}` is set to `n`; picks `<key>.one` for 1 and `<key>.other` otherwise. */
  count(key: BpmnPluralKey, n: number, params?: BpmnTextParams): string;
}

export function interpolate(template: string, params?: BpmnTextParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name)
      ? String(params[name])
      : match,
  );
}

export function createBpmnText(translate?: BpmnTranslate): BpmnText {
  const t = (key: BpmnTextKey, params?: BpmnTextParams): string =>
    translate?.(key, params) ?? interpolate(EN_TEXT[key], params);
  return {
    t,
    count(key, n, params) {
      const full = `${key}.${n === 1 ? "one" : "other"}` as BpmnTextKey;
      return t(full, { ...params, n });
    },
  };
}

/** English, for code that runs without a host (tests, server-side SVG). */
export const DEFAULT_BPMN_TEXT: BpmnText = createBpmnText();

/** The `didi` service name under which every canvas registers its text. */
export const BPMN_TEXT_SERVICE = "bpmnText";

export const bpmnTextModule = {
  [BPMN_TEXT_SERVICE]: ["value", DEFAULT_BPMN_TEXT],
};

interface OptionalInjector {
  get<T>(name: string, strict?: boolean): T | null;
}

/**
 * The text service of a `didi` container, or English when none is registered
 * (a test harness that composes its own module list). Services take
 * `injector` and call this, rather than injecting `bpmnText` directly, so
 * that a missing registration degrades to English instead of failing.
 */
export function textFrom(
  injector: OptionalInjector | null | undefined,
): BpmnText {
  return injector?.get<BpmnText>(BPMN_TEXT_SERVICE, false) ?? DEFAULT_BPMN_TEXT;
}
