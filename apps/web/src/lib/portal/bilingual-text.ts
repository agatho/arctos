// [OP-425] Questionnaire templates carry every text twice (`…De` / `…En`).
// The portal used to pick the variant by the session language while the
// surrounding interface followed the locale switcher, so a supplier who
// switched language saw both languages on one screen. Both now follow the
// active locale; an empty variant falls back to the other one, because
// optional fields such as descriptions are often filled in one language only.

export type PortalLanguage = "de" | "en";

export function portalLanguage(locale: string): PortalLanguage {
  return locale.toLowerCase().startsWith("de") ? "de" : "en";
}

export function pickBilingual(
  lang: PortalLanguage,
  de: string | null | undefined,
  en: string | null | undefined,
): string | undefined {
  const preferred = lang === "de" ? de : en;
  const other = lang === "de" ? en : de;
  if (preferred && preferred.trim() !== "") return preferred;
  if (other && other.trim() !== "") return other;
  return undefined;
}
