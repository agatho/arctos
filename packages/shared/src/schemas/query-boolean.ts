import { z } from "zod";

/**
 * [OP-176] A boolean query parameter: exactly `"true"` or `"false"`.
 *
 * `z.coerce.boolean()` is the wrong tool for a query string: it runs
 * `Boolean(value)`, and `Boolean("false")` is `true`. A filter like
 * `?isCompleted=false` then selected the completed rows.
 */
export const queryBoolean = z
  .enum(["true", "false"])
  .transform((value) => value === "true");
