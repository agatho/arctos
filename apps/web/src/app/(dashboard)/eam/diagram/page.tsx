"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Download, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import type { ThreeLayerDiagram } from "@grc/shared";
import { LayeredDiagram } from "@/components/eam/layered-diagram";

export default function ArchitectureDiagramPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <DiagramInner />
    </ModuleGate>
  );
}

function DiagramInner() {
  const t = useTranslations("eam");
  const [layerFilters, setLayerFilters] = useState({
    business: true,
    application: true,
    technology: true,
  });
  const [zoom, setZoom] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);

  // [OP-410] Export the diagram as drawn (the button had no handler).
  const exportSvg = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const url = URL.createObjectURL(
      new Blob([xml], { type: "image/svg+xml;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "architecture-diagram.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null`, as
  // before.
  const { data: diagram = null, isPending: loading } =
    useQuery<ThreeLayerDiagram | null>({
      queryKey: ["eam", "diagram"],
      queryFn: async () => {
        const res = await fetch("/api/v1/eam/diagram");
        if (!res.ok) return null;
        const json = await res.json();
        return (json.data ?? null) as ThreeLayerDiagram | null;
      },
    });

  if (loading || !diagram) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  const filteredNodes = diagram.nodes.filter((n) => layerFilters[n.layer]);
  const nodeIds = new Set(filteredNodes.map((n) => n.id));
  const filteredEdges = diagram.edges.filter(
    (e) => nodeIds.has(e.sourceId) && nodeIds.has(e.targetId),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("diagram.title")}</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportSvg}>
            <Download className="h-4 w-4 mr-1" />
            {t("diagram.exportSvg")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("diagram.zoomIn")}
            onClick={() => setZoom((z) => Math.min(3, z * 1.25))}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("diagram.zoomOut")}
            onClick={() => setZoom((z) => Math.max(0.4, z / 1.25))}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setZoom(1)}>
            <RotateCcw className="h-4 w-4 mr-1" />
            {t("diagram.resetZoom")}
          </Button>
        </div>
      </div>

      {/* Layer filter */}
      <div className="flex gap-4">
        {(["business", "application", "technology"] as const).map((layer) => (
          <label key={layer} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={layerFilters[layer]}
              onChange={(e) =>
                setLayerFilters((p) => ({ ...p, [layer]: e.target.checked }))
              }
              className="rounded"
            />
            {t(`layers.${layer}`)}
          </label>
        ))}
      </div>

      {/* [OP-410] Was "D3.js would render here": element lists without
          their relationships. */}
      <div className="space-y-2">
        <LayeredDiagram
          ref={svgRef}
          diagram={diagram}
          visible={layerFilters}
          zoom={zoom}
          layerLabel={(l) => t(`layers.${l}`)}
        />
        <p className="text-center text-sm text-muted-foreground">
          {filteredNodes.length} {t("elements")} | {filteredEdges.length}{" "}
          {t("relationships")}
        </p>
      </div>
    </div>
  );
}
