"use client";

// [OP-410] Treemap of annual cost: one tile per group (licence type or
// provider), split into one tile per element, each sized by its share of
// the cost. Groups are laid out as columns, elements stacked within them
// (slice-and-dice). Replaces "D3.js treemaps would render here".

export interface CostGroup {
  name: string;
  value: number;
  children: Array<{ id: string; name: string; value: number }>;
}

const PALETTE = [
  "#bfdbfe",
  "#bbf7d0",
  "#fde68a",
  "#fecaca",
  "#ddd6fe",
  "#a5f3fc",
  "#fed7aa",
  "#e5e7eb",
];

export function CostTreemap({
  groups,
  format,
  empty,
}: {
  groups: CostGroup[];
  format: (value: number) => string;
  empty: string;
}) {
  const total = groups.reduce((s, g) => s + g.value, 0);
  if (total <= 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {empty}
      </div>
    );
  }
  const sorted = [...groups]
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
  return (
    <div className="flex h-full w-full gap-0.5 overflow-hidden rounded">
      {sorted.map((g, gi) => (
        <div
          key={g.name}
          className="flex min-w-0 flex-col gap-0.5"
          style={{ width: `${(100 * g.value) / total}%` }}
          title={`${g.name}: ${format(g.value)}`}
        >
          <div className="truncate px-1 text-xs font-medium">{g.name}</div>
          {[...g.children]
            .filter((c) => c.value > 0)
            .sort((a, b) => b.value - a.value)
            .map((c) => (
              <div
                key={c.id}
                className="min-h-0 overflow-hidden rounded-sm px-1 text-[11px] leading-tight"
                style={{
                  flexGrow: c.value,
                  flexBasis: 0,
                  background: PALETTE[gi % PALETTE.length],
                }}
                title={`${c.name}: ${format(c.value)}`}
              >
                <span className="block truncate">{c.name}</span>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}
