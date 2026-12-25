// Check filter values against a database enum.
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076]
//
// Reason: in several places under `api/v1/**` a raw query parameter was
// passed into a `pgEnum` column with `as any`:
//
//   const status = searchParams.get("status");
//   if (status) conditions.push(eq(wbCase.status, status as any));
//
// The `as any` was not just a type gap, it had an effect. Postgres rejects
// an unknown enum value — re-measured against the running database:
//
//   SELECT count(*) FROM wb_case WHERE status = 'bogus';
//   ERROR:  invalid input value for enum wb_case_status: "bogus"
//
// A caller sending `?status=bogus` thus got a 500 from the database instead
// of a statement about their input. `isEnumValue` turns the same spot into
// an input check: the allowed values live on the column itself
// (`column.enumValues`), so there is no second list that can drift away
// from the database.

/**
 * Narrows `value` to the values of `values`. The list comes from
 * `<column>.enumValues`, so that it is not maintained alongside the schema.
 */
export function isEnumValue<T extends string>(
  values: readonly T[],
  value: string,
): value is T {
  return (values as readonly string[]).includes(value);
}
