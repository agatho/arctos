"use client";

// [OP-410] Three-layer architecture diagram as SVG: business, application
// and technology elements in bands, relationships as curves between them.
// Hovering or selecting an element highlights its relationships; the
// diagram can be zoomed and exported as an SVG file. The page showed the
// elements as lists and only counted the relationships ("D3.js would render
// here"); its export and zoom buttons had no handlers.

import { forwardRef, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import type { ThreeLayerDiagram } from "@grc/shared";

const LAYERS = ["business", "application", "technology"] as const;
type Layer = (typeof LAYERS)[number];

const WIDTH = 1200;
const NODE_W = 132;
const NODE_H = 34;
const GAP_X = 14;
const GAP_Y = 18;
const BAND_PAD = 40;
const PER_ROW = Math.floor((WIDTH - 2 * GAP_X) / (NODE_W + GAP_X));

const BAND: Record<Layer, { fill: string; stroke: string; text: string }> = {
  business: { fill: "#eff6ff", stroke: "#bfdbfe", text: "#1e40af" },
  application: { fill: "#f0fdf4", stroke: "#bbf7d0", text: "#166534" },
  technology: { fill: "#fff7ed", stroke: "#fed7aa", text: "#9a3412" },
};

interface Placed {
  id: string;
  name: string;
  layer: Layer;
  x: number;
  y: number;
}

function layout(
  nodes: ThreeLayerDiagram["nodes"],
  visible: Record<Layer, boolean>,
) {
  const placed = new Map<string, Placed>();
  const bands: Array<{ layer: Layer; y: number; height: number }> = [];
  let y = 0;
  for (const layer of LAYERS) {
    if (!visible[layer]) continue;
    const list = nodes
      .filter((n) => n.layer === layer)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (list.length === 0) continue;
    const rows = Math.ceil(list.length / PER_ROW);
    const height = BAND_PAD + rows * (NODE_H + GAP_Y);
    bands.push({ layer, y, height });
    list.forEach((n, i) => {
      const row = Math.floor(i / PER_ROW);
      const inRow = Math.min(PER_ROW, list.length - row * PER_ROW);
      const rowWidth = inRow * NODE_W + (inRow - 1) * GAP_X;
      const col = i % PER_ROW;
      placed.set(n.id, {
        id: n.id,
        name: n.name,
        layer,
        x: (WIDTH - rowWidth) / 2 + col * (NODE_W + GAP_X),
        y: y + BAND_PAD + row * (NODE_H + GAP_Y),
      });
    });
    y += height + GAP_Y;
  }
  return { placed, bands, height: Math.max(y, 120) };
}

function short(name: string) {
  return name.length > 18 ? `${name.slice(0, 17)}…` : name;
}

export const LayeredDiagram = forwardRef<
  SVGSVGElement,
  {
    diagram: ThreeLayerDiagram;
    visible: Record<Layer, boolean>;
    zoom: number;
    layerLabel: (layer: Layer) => string;
  }
>(function LayeredDiagram({ diagram, visible, zoom, layerLabel }, ref) {
  const tEam = useTranslations("eam");
  const [active, setActive] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const focus = pinned ?? active;

  const { placed, bands, height } = useMemo(
    () => layout(diagram.nodes, visible),
    [diagram.nodes, visible],
  );
  const edges = diagram.edges.filter(
    (e) => placed.has(e.sourceId) && placed.has(e.targetId),
  );
  const linked = new Set<string>();
  if (focus) {
    linked.add(focus);
    for (const e of edges) {
      if (e.sourceId === focus) linked.add(e.targetId);
      if (e.targetId === focus) linked.add(e.sourceId);
    }
  }

  return (
    <div className="overflow-auto rounded-lg border bg-white">
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${WIDTH} ${height}`}
        width={WIDTH * zoom}
        height={height * zoom}
        role="img"
        fontFamily="system-ui, sans-serif"
        onClick={() => setPinned(null)}
      >
        {bands.map((b) => (
          <g key={b.layer}>
            <rect
              x={4}
              y={b.y + 4}
              width={WIDTH - 8}
              height={b.height - 4}
              rx={10}
              fill={BAND[b.layer].fill}
              stroke={BAND[b.layer].stroke}
            />
            <text
              x={18}
              y={b.y + 26}
              fontSize={14}
              fontWeight={600}
              fill={BAND[b.layer].text}
            >
              {layerLabel(b.layer)}
            </text>
          </g>
        ))}
        {edges.map((e) => {
          const s = placed.get(e.sourceId)!;
          const t = placed.get(e.targetId)!;
          const x1 = s.x + NODE_W / 2;
          const x2 = t.x + NODE_W / 2;
          // Same row: an arc below both boxes; otherwise box edge to box edge.
          const same = s.y === t.y;
          const down = s.y < t.y;
          const y1 = same || down ? s.y + NODE_H : s.y;
          const y2 = same ? t.y + NODE_H : down ? t.y : t.y + NODE_H;
          const mid = same ? y1 + 26 : (y1 + y2) / 2;
          const on =
            focus !== null && (e.sourceId === focus || e.targetId === focus);
          return (
            <path
              key={e.id}
              d={`M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`}
              fill="none"
              stroke={on ? "#2563eb" : "#94a3b8"}
              strokeWidth={on ? 2.2 : 1.2}
              opacity={focus === null || on ? 0.9 : 0.12}
            >
              <title>
                {`${s.name} → ${t.name}: ${enumLabel(tEam, "relationshipTypes", e.relationshipType)}`}
              </title>
            </path>
          );
        })}
        {[...placed.values()].map((n) => {
          const dim = focus !== null && !linked.has(n.id);
          return (
            <g
              key={n.id}
              transform={`translate(${n.x} ${n.y})`}
              opacity={dim ? 0.3 : 1}
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setActive(n.id)}
              onMouseLeave={() => setActive(null)}
              onClick={(ev) => {
                ev.stopPropagation();
                setPinned((p) => (p === n.id ? null : n.id));
              }}
            >
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={6}
                fill="#ffffff"
                stroke={n.id === focus ? "#2563eb" : "#cbd5e1"}
                strokeWidth={n.id === focus ? 2 : 1}
              />
              <text
                x={NODE_W / 2}
                y={NODE_H / 2 + 4}
                fontSize={12}
                textAnchor="middle"
                fill="#0f172a"
              >
                {short(n.name)}
              </text>
              <title>{n.name}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
});
