// [OP-471] Replacing a budget's plan matrix with what the matrix page saves.
//
// The page edits one cell per GRC area and cost category and saves all 54 of
// them at once. grc_budget_line has no unique key on (budget, area,
// category) -- POST /lines only ever inserted, so a budget can already hold
// several lines for one cell. The replacement therefore works on the cell,
// not on the row:
//
//   * a cell with any non-zero amount keeps exactly one line: the oldest
//     existing one is updated in place (its id, notes and created_at survive,
//     and the audit trigger records an UPDATE rather than a DELETE + INSERT),
//     or a new line is inserted;
//   * further lines of that cell are deleted, so the cell's plan is the value
//     the user saw and saved, not that value plus a forgotten duplicate;
//   * a cell that is all zeros, or that the request does not contain, has no
//     line afterwards -- a zero line carries no plan, and keeping it would only
//     make "no plan" and "planned 0" two different states.

interface MatrixCellInput {
  grcArea: string;
  costCategory: string;
  plannedAmount: number;
  q1Amount: number;
  q2Amount: number;
  q3Amount: number;
  q4Amount: number;
}

interface ExistingLine {
  id: string;
  grcArea: string;
  costCategory: string;
  plannedAmount: string;
  q1Amount: string | null;
  q2Amount: string | null;
  q3Amount: string | null;
  q4Amount: string | null;
  createdAt: Date | string;
}

/** The numeric(15,2) text a cell is stored as. */
interface LineAmounts {
  plannedAmount: string;
  q1Amount: string;
  q2Amount: string;
  q3Amount: string;
  q4Amount: string;
}

interface LineReplacementPlan {
  inserts: Array<{ grcArea: string; costCategory: string } & LineAmounts>;
  updates: Array<{ id: string; values: LineAmounts }>;
  deletes: string[];
  /** Lines that already hold exactly the saved values. */
  unchanged: number;
}

const money = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

const same = (stored: string | null, wanted: string): boolean =>
  Number(stored ?? 0) === Number(wanted);

function amountsOf(cell: MatrixCellInput): LineAmounts {
  return {
    plannedAmount: money(cell.plannedAmount),
    q1Amount: money(cell.q1Amount),
    q2Amount: money(cell.q2Amount),
    q3Amount: money(cell.q3Amount),
    q4Amount: money(cell.q4Amount),
  };
}

function isEmpty(a: LineAmounts): boolean {
  return Object.values(a).every((v) => Number(v) === 0);
}

export function planLineReplacement(
  existing: ExistingLine[],
  cells: MatrixCellInput[],
): LineReplacementPlan {
  const key = (area: string, category: string) => `${area}|${category}`;

  const byCell = new Map<string, ExistingLine[]>();
  for (const line of existing) {
    const k = key(line.grcArea, line.costCategory);
    const list = byCell.get(k) ?? [];
    list.push(line);
    byCell.set(k, list);
  }
  // Oldest first, then by id, so the line that survives is deterministic.
  for (const list of byCell.values()) {
    list.sort((a, b) => {
      const t =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return t !== 0 ? t : a.id.localeCompare(b.id);
    });
  }

  const plan: LineReplacementPlan = {
    inserts: [],
    updates: [],
    deletes: [],
    unchanged: 0,
  };
  const handled = new Set<string>();

  for (const cell of cells) {
    const k = key(cell.grcArea, cell.costCategory);
    handled.add(k);
    const amounts = amountsOf(cell);
    const lines = byCell.get(k) ?? [];

    if (isEmpty(amounts)) {
      plan.deletes.push(...lines.map((l) => l.id));
      continue;
    }

    const [keep, ...extra] = lines;
    plan.deletes.push(...extra.map((l) => l.id));
    if (!keep) {
      plan.inserts.push({
        grcArea: cell.grcArea,
        costCategory: cell.costCategory,
        ...amounts,
      });
    } else if (
      same(keep.plannedAmount, amounts.plannedAmount) &&
      same(keep.q1Amount, amounts.q1Amount) &&
      same(keep.q2Amount, amounts.q2Amount) &&
      same(keep.q3Amount, amounts.q3Amount) &&
      same(keep.q4Amount, amounts.q4Amount)
    ) {
      plan.unchanged += 1;
    } else {
      plan.updates.push({ id: keep.id, values: amounts });
    }
  }

  // Cells the matrix no longer contains.
  for (const [k, lines] of byCell) {
    if (!handled.has(k)) plan.deletes.push(...lines.map((l) => l.id));
  }

  return plan;
}
