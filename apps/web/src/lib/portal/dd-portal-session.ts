// [OP-475] Adapter between the supplier DD portal page and its API.
//
// The page and the routes had drifted apart completely:
//   * GET /portal/dd/:token answers `{ session, vendor, organization,
//     template, sections, responses: [...], evidence: [...] }`; the page read
//     `json.data` (never present) and expected responses keyed by question.
//   * PUT …/responses validates `{ responses: [{ questionId, … }] }` (an
//     array, answerNumber a number); the page sent its keyed record.
//   * POST …/submit requires `{ confirmComplete: true }`; the page sent no
//     body.
//   * Uploaded evidence was never loaded back, so a reload lost it.
// These pure functions do the mapping, so the page and the API keep their
// shapes and the conversion is tested in one place.

import {
  toDdAnswer,
  toDdCondition,
  type DdCondition,
} from "./dd-submission-gaps";

interface PortalApiOption {
  value: string;
  labelDe: string;
  labelEn: string;
}

interface PortalApiQuestion {
  id: string;
  questionType: string;
  questionDe: string;
  questionEn: string;
  helpTextDe: string | null;
  helpTextEn: string | null;
  options: PortalApiOption[] | null | undefined;
  isRequired: boolean;
  isEvidenceRequired: boolean;
  conditionalOn: unknown;
  sortOrder: number;
}

interface PortalApiSection {
  id: string;
  titleDe: string;
  titleEn: string;
  descriptionDe: string | null;
  descriptionEn: string | null;
  sortOrder: number;
  questions: PortalApiQuestion[];
}

interface PortalApiResponse {
  questionId: string;
  answerText: string | null;
  answerChoice: string[] | null;
  answerNumber: string | null;
  answerDate: string | null;
  answerBoolean: boolean | null;
}

interface PortalApiEvidence {
  id: string;
  questionId: string | null;
  fileName: string;
  fileSize: number;
}

/** [OP-491] An open request of the reviewer to clarify answers. */
interface PortalClarification {
  id: string;
  message: string;
  questionIds: string[];
  requestedAt: string;
}

export interface PortalApiPayload {
  session: {
    id: string;
    status: string;
    language: string;
    progressPercent: number;
    deadline: string;
  };
  vendor?: { name?: string | null };
  organization?: { name?: string | null };
  template?: { name?: string | null; estimatedMinutes?: number | null };
  sections: PortalApiSection[];
  responses: PortalApiResponse[];
  evidence: PortalApiEvidence[];
  clarifications?: PortalClarification[];
}

interface PortalResponseValue {
  answerText?: string;
  answerChoice?: string[];
  answerNumber?: string;
  answerDate?: string;
  answerBoolean?: boolean;
}

interface PortalQuestion {
  id: string;
  sectionId: string;
  questionType: string;
  questionDe: string;
  questionEn: string;
  helpTextDe?: string;
  helpTextEn?: string;
  options: Array<PortalApiOption & { score: number }>;
  isRequired: boolean;
  isEvidenceRequired: boolean;
  conditionalOn?: DdCondition;
  sortOrder: number;
}

interface PortalSection {
  id: string;
  titleDe: string;
  titleEn: string;
  descriptionDe?: string;
  descriptionEn?: string;
  sortOrder: number;
  questions: PortalQuestion[];
}

interface PortalSessionData {
  id: string;
  vendorName: string;
  orgName: string;
  templateName: string;
  language: string;
  deadline: string;
  estimatedMinutes: number;
  status: string;
  progressPercent: number;
  contactEmail: string;
  sections: PortalSection[];
  responses: Record<string, PortalResponseValue>;
}

interface PortalEvidenceFile {
  id: string;
  questionId: string | null;
  fileName: string;
  fileSize: number;
}

/** GET /portal/dd/:token → the page's session and evidence state. */
export function toPortalSession(api: PortalApiPayload): {
  session: PortalSessionData;
  evidence: PortalEvidenceFile[];
  clarifications: PortalClarification[];
} {
  const responses: Record<string, PortalResponseValue> = {};
  for (const r of api.responses ?? []) {
    responses[r.questionId] = toDdAnswer(r);
  }
  return {
    session: {
      id: api.session.id,
      vendorName: api.vendor?.name ?? "",
      orgName: api.organization?.name ?? "",
      templateName: api.template?.name ?? "",
      language: api.session.language,
      deadline: api.session.deadline,
      estimatedMinutes: api.template?.estimatedMinutes ?? 0,
      status: api.session.status,
      progressPercent: api.session.progressPercent,
      contactEmail: "",
      sections: (api.sections ?? []).map((s) => ({
        id: s.id,
        titleDe: s.titleDe,
        titleEn: s.titleEn,
        descriptionDe: s.descriptionDe ?? undefined,
        descriptionEn: s.descriptionEn ?? undefined,
        sortOrder: s.sortOrder,
        questions: s.questions.map((q) => ({
          id: q.id,
          sectionId: s.id,
          questionType: q.questionType,
          questionDe: q.questionDe,
          questionEn: q.questionEn,
          helpTextDe: q.helpTextDe ?? undefined,
          helpTextEn: q.helpTextEn ?? undefined,
          // The portal never receives option scores (internal scoring).
          options: (q.options ?? []).map((o) => ({ ...o, score: 0 })),
          isRequired: q.isRequired,
          isEvidenceRequired: q.isEvidenceRequired,
          conditionalOn: toDdCondition(q.conditionalOn),
          sortOrder: q.sortOrder,
        })),
      })),
      responses,
    },
    evidence: (api.evidence ?? []).map((e) => ({
      id: e.id,
      questionId: e.questionId,
      fileName: e.fileName,
      fileSize: e.fileSize,
    })),
    clarifications: (api.clarifications ?? []).map((c) => ({
      id: c.id,
      message: c.message,
      questionIds: c.questionIds ?? [],
      requestedAt: c.requestedAt,
    })),
  };
}

interface PortalSaveItem {
  questionId: string;
  answerText?: string;
  answerChoice?: string[];
  answerNumber?: number;
  answerDate?: string;
  answerBoolean?: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BATCH = 200;

/**
 * The page's keyed answers → the body of PUT /portal/dd/:token/responses.
 * Empty answers are left out (the API requires at least one field to mean
 * something); numbers are sent as numbers; malformed dates are dropped.
 * Returns null when nothing is left to save.
 */
export function toSavePayload(
  responses: Record<string, PortalResponseValue>,
): { responses: PortalSaveItem[] } | null {
  const items: PortalSaveItem[] = [];
  for (const [questionId, r] of Object.entries(responses)) {
    const item: PortalSaveItem = { questionId };
    if (r.answerText !== undefined && r.answerText.trim().length > 0) {
      item.answerText = r.answerText.slice(0, 5000);
    }
    if (r.answerChoice && r.answerChoice.length > 0) {
      item.answerChoice = r.answerChoice;
    }
    if (r.answerNumber !== undefined && r.answerNumber !== "") {
      const n = Number(r.answerNumber);
      if (Number.isFinite(n)) item.answerNumber = n;
    }
    if (r.answerDate && DATE_RE.test(r.answerDate)) {
      item.answerDate = r.answerDate;
    }
    if (r.answerBoolean !== undefined && r.answerBoolean !== null) {
      item.answerBoolean = r.answerBoolean;
    }
    if (Object.keys(item).length > 1) items.push(item);
  }
  if (items.length === 0) return null;
  return { responses: items.slice(0, MAX_BATCH) };
}

/** Body of POST /portal/dd/:token/submit (the page's confirm checkbox). */
export const SUBMIT_BODY = { confirmComplete: true } as const;
