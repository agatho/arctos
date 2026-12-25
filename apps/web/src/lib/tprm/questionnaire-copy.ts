// [OP-475] Helpers of the questionnaire-template deep copy
// (POST /api/v1/questionnaire-templates/:id/duplicate).

const NAME_MAX = 500;
const COPY_SUFFIX = " (Copy)";

/** Default name of a copy, kept inside the column limit. */
export function copyName(name: string): string {
  return name.slice(0, NAME_MAX - COPY_SUFFIX.length) + COPY_SUFFIX;
}

/**
 * Rewrite a question's `conditionalOn.questionId` to the id its target got in
 * the copy. A condition pointing outside the template is dropped: it could
 * never be satisfied in the copy.
 */
export function remapCondition(
  condition: unknown,
  idMap: ReadonlyMap<string, string>,
): unknown {
  if (!condition || typeof condition !== "object") return condition ?? null;
  const c = condition as { questionId?: unknown };
  if (typeof c.questionId !== "string") return condition;
  const mapped = idMap.get(c.questionId);
  return mapped ? { ...c, questionId: mapped } : null;
}
