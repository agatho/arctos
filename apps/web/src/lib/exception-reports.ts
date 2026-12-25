// [OP-472] Response shape of `exception_report` rows: `deviation` is a
// numeric column (a string from the driver) and the page reads a number.

import type { exceptionReport } from "@grc/db";

type ExceptionReportRow = typeof exceptionReport.$inferSelect;

export function toExceptionReportDto(row: ExceptionReportRow) {
  return {
    ...row,
    deviation: row.deviation === null ? null : Number(row.deviation),
  };
}
