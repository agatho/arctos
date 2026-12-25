// Server-side helper for impressum / privacy data.
//
// Reads from IMPRINT_* environment variables. The intent is that on a
// production deploy you set these in /opt/arctos/.env (or whatever env
// source) and the legal pages render the operator's data without code
// changes. For local dev / private deploys an "[not configured]"
// placeholder is rendered so it's obvious the operator still has work
// to do before going public.
//
// Required by § 5 DDG (formerly TMG, Telemediengesetz). Violations risk
// cease-and-desist warnings + fines of up to 50 000 EUR.

export interface ImprintData {
  /** Service provider — name or company */
  companyName: string;
  /** Legal form (e.g. "GmbH", "Einzelunternehmen", "e.K.") */
  legalForm?: string;
  /** Address — street + house number */
  street: string;
  /** Postcode + town */
  city: string;
  /** Country (default: Deutschland) */
  country: string;
  /** Email for prompt contact — mandatory */
  email: string;
  /** Telephone number — recommended, often interpreted as mandatory */
  phone?: string;
  /** Authorised representatives (managing directors etc.) */
  managingDirectors?: string;
  /** Commercial register (e.g. "Amtsgericht München") */
  registerCourt?: string;
  /** Commercial register number (e.g. "HRB 123456") */
  registerNumber?: string;
  /** VAT identification number (§ 27a UStG) */
  vatId?: string;
  /** Business identification number (Wirtschafts-IdNr., § 139c AO) — optional */
  businessId?: string;
  /** Supervisory authority (for regulated professions) */
  supervisoryAuthority?: string;
  /** Professional title + state that conferred it */
  professionalTitle?: string;
  /** Responsible within the meaning of § 18(2) MStV (for editorial content) */
  responsibleForContent?: string;
  /** EU dispute resolution notice (online platform obligation) */
  showEuDisputeResolutionNotice: boolean;
  /** Free additional text (HTML is escaped) */
  additionalText?: string;
}

/**
 * [OP-532] Marker for an imprint field the operator has not configured. The
 * legal pages replace it with `legalPages.imprint.notConfigured` in the
 * reader's language (`withPlaceholderText`); the code holds no German text.
 */
const PLACEHOLDER = "[not configured]";

/** `data` with every unconfigured marker replaced by `text`. */
export function withPlaceholderText<T extends object>(
  data: T,
  text: string,
): T {
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      typeof v === "string" ? v.split(PLACEHOLDER).join(text) : v,
    ]),
  ) as T;
}

function env(key: string, fallback?: string): string | undefined {
  const v = process.env[key];
  if (v && v.trim().length > 0) return v.trim();
  return fallback;
}

export function getImprintData(): ImprintData {
  return {
    companyName: env("IMPRINT_COMPANY_NAME") ?? PLACEHOLDER,
    legalForm: env("IMPRINT_LEGAL_FORM"),
    street: env("IMPRINT_STREET") ?? PLACEHOLDER,
    city: env("IMPRINT_CITY") ?? PLACEHOLDER,
    country: env("IMPRINT_COUNTRY", "Deutschland")!,
    email: env("IMPRINT_EMAIL") ?? PLACEHOLDER,
    phone: env("IMPRINT_PHONE"),
    managingDirectors: env("IMPRINT_MANAGING_DIRECTORS"),
    registerCourt: env("IMPRINT_REGISTER_COURT"),
    registerNumber: env("IMPRINT_REGISTER_NUMBER"),
    vatId: env("IMPRINT_VAT_ID"),
    businessId: env("IMPRINT_BUSINESS_ID"),
    supervisoryAuthority: env("IMPRINT_SUPERVISORY_AUTHORITY"),
    professionalTitle: env("IMPRINT_PROFESSIONAL_TITLE"),
    responsibleForContent: env("IMPRINT_RESPONSIBLE_FOR_CONTENT"),
    showEuDisputeResolutionNotice:
      env("IMPRINT_SHOW_EU_DISPUTE_NOTICE", "true") === "true",
    additionalText: env("IMPRINT_ADDITIONAL_TEXT"),
  };
}

export interface PrivacyData {
  /** Controller within the meaning of Art. 4(7) GDPR */
  controllerName: string;
  controllerAddress: string;
  /** Data protection officer — name or org */
  dpoName?: string;
  dpoEmail?: string;
  /** Location of the data processing */
  hostingLocation: string;
  /** Data protection supervisory authority */
  supervisoryAuthority: string;
  /** Free additional text */
  additionalText?: string;
}

export function getPrivacyData(): PrivacyData {
  const imprint = getImprintData();
  return {
    controllerName: env("PRIVACY_CONTROLLER_NAME") ?? imprint.companyName,
    controllerAddress:
      env("PRIVACY_CONTROLLER_ADDRESS") ??
      `${imprint.street}, ${imprint.city}, ${imprint.country}`,
    dpoName: env("PRIVACY_DPO_NAME"),
    dpoEmail: env("PRIVACY_DPO_EMAIL"),
    // [OP-532] No default naming a real provider: the operator states the
    // hosting provider and location via PRIVACY_HOSTING_LOCATION.
    hostingLocation: env("PRIVACY_HOSTING_LOCATION") ?? PLACEHOLDER,
    // [OP-539] No default authority: the competent authority depends on the
    // operator's federal state (Art. 77 GDPR), and a fixed one named the
    // wrong authority for every operator outside that state.
    supervisoryAuthority: env("PRIVACY_SUPERVISORY_AUTHORITY") ?? PLACEHOLDER,
    additionalText: env("PRIVACY_ADDITIONAL_TEXT"),
  };
}

export function isImprintConfigured(): boolean {
  const i = getImprintData();
  return (
    i.companyName !== PLACEHOLDER &&
    i.street !== PLACEHOLDER &&
    i.city !== PLACEHOLDER &&
    i.email !== PLACEHOLDER
  );
}
