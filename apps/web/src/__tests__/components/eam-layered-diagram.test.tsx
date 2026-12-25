// @vitest-environment jsdom
//
// [OP-410] The architecture diagram drew no relationships ("D3.js would
// render here"). It is an SVG now: one box per element in its layer band,
// one curve per relationship, and selecting an element fades everything it
// is not connected to.

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import * as React from "react";
import type { ThreeLayerDiagram } from "@grc/shared";
import { LayeredDiagram } from "@/components/eam/layered-diagram";

// [OP-496] Relationship types in the hover titles come from
// `eam.relationshipTypes`; a type without an entry is shown as stored.
vi.mock("next-intl", () => {
  const t = (key: string) => `label:${key}`;
  t.has = (key: string) => key === "relationshipTypes.serves";
  return { useTranslations: () => t };
});

const node = (id: string, layer: "business" | "application" | "technology") =>
  ({
    id,
    name: id,
    layer,
    type: "application",
    status: "active",
    criticality: "high",
  }) as unknown as ThreeLayerDiagram["nodes"][number];

const diagram: ThreeLayerDiagram = {
  nodes: [
    node("Order handling", "business"),
    node("ERP", "application"),
    node("CRM", "application"),
    node("Database cluster", "technology"),
  ],
  edges: [
    {
      id: "e1",
      sourceId: "Order handling",
      targetId: "ERP",
      relationshipType: "serves",
    },
    {
      id: "e2",
      sourceId: "ERP",
      targetId: "Database cluster",
      relationshipType: "runs_on",
    },
    {
      id: "e3",
      sourceId: "CRM",
      targetId: "Database cluster",
      relationshipType: "runs_on",
    },
  ] as ThreeLayerDiagram["edges"],
};

const all = { business: true, application: true, technology: true };

afterEach(cleanup);

describe("OP-410 layered architecture diagram", () => {
  it("draws every element and every relationship", () => {
    const { container } = render(
      <LayeredDiagram
        diagram={diagram}
        visible={all}
        zoom={1}
        layerLabel={(l) => l}
      />,
    );
    expect(container.querySelectorAll("g[transform]")).toHaveLength(4);
    expect(container.querySelectorAll("path")).toHaveLength(3);
  });

  it("hides a layer with its relationships", () => {
    const { container } = render(
      <LayeredDiagram
        diagram={diagram}
        visible={{ ...all, business: false }}
        zoom={1}
        layerLabel={(l) => l}
      />,
    );
    expect(container.querySelectorAll("g[transform]")).toHaveLength(3);
    expect(container.querySelectorAll("path")).toHaveLength(2);
  });

  it("highlights the relationships of the selected element", () => {
    const { container, getAllByText } = render(
      <LayeredDiagram
        diagram={diagram}
        visible={all}
        zoom={1}
        layerLabel={(l) => l}
      />,
    );
    fireEvent.click(getAllByText("CRM")[0]!);
    const opacity = [...container.querySelectorAll("path")].map((p) =>
      Number(p.getAttribute("opacity")),
    );
    // Only e3 (CRM -> Database cluster) stays visible.
    expect(opacity.filter((o) => o > 0.5)).toHaveLength(1);
  });

  it("labels relationship types from the catalogue, unknown ones as stored", () => {
    const { container } = render(
      <LayeredDiagram
        diagram={diagram}
        visible={all}
        zoom={1}
        layerLabel={(l) => l}
      />,
    );
    const titles = [...container.querySelectorAll("path > title")].map(
      (el) => el.textContent,
    );
    expect(titles).toContain(
      "Order handling → ERP: label:relationshipTypes.serves",
    );
    expect(titles).toContain("ERP → Database cluster: runs_on");
  });
});
