// [OP-540] A form body without its empty fields.
//
// The AI Act forms sent an unset optional field as `null` ("ai_system_id:
// form.ai_system_id || null") and the detail pages sent the whole stored row
// back, nulls included. Their Zod schemas declare those fields `.optional()`,
// which accepts an absent field but not `null`, so every such submission was
// answered with 422 — creating an incident without a system, a corrective
// action without a due date, a QMS entry without a next audit date, saving an
// incident whose root cause was still empty. Leaving the field out means the
// same thing to these routes (they write `?? null`, and the update routes
// keep the stored value), and it is what the schemas accept.

/**
 * `body` without the keys whose value is null, undefined or — unless
 * `keepEmptyStrings` is set — "". A detail form keeps "" so that clearing a
 * text field is saved; a create form drops it.
 */
export function withoutEmptyValues<T extends Record<string, unknown>>(
  body: T,
  { keepEmptyStrings = false }: { keepEmptyStrings?: boolean } = {},
): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === null || value === undefined) continue;
    if (value === "" && !keepEmptyStrings) continue;
    (out as Record<string, unknown>)[key] = value;
  }
  return out;
}
