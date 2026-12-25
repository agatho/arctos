// @vitest-environment jsdom
//
// [OP-410] The cost dashboard showed "D3.js treemaps would render here".
// The treemap sizes each group by its share of the annual cost and lists
// its elements inside; without costs it says so.

import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import * as React from "react";
import { CostTreemap } from "@/components/eam/cost-treemap";

afterEach(cleanup);

describe("OP-410 cost treemap", () => {
  it("sizes groups by their share of the cost", () => {
    const { container, getByText } = render(
      <CostTreemap
        groups={[
          {
            name: "subscription",
            value: 300,
            children: [
              { id: "a", name: "CRM", value: 200 },
              { id: "b", name: "Mail", value: 100 },
            ],
          },
          {
            name: "perpetual",
            value: 100,
            children: [{ id: "c", name: "ERP", value: 100 }],
          },
        ]}
        format={(v) => `${v} EUR`}
        empty="none"
      />,
    );
    const widths = [
      ...container.querySelectorAll<HTMLElement>("[style*='width']"),
    ].map((el) => el.style.width);
    expect(widths).toEqual(["75%", "25%"]);
    expect(getByText("CRM")).toBeTruthy();
    expect(getByText("ERP")).toBeTruthy();
  });

  it("says so when no cost is recorded", () => {
    const { getByText } = render(
      <CostTreemap
        groups={[]}
        format={String}
        empty="No annual costs recorded."
      />,
    );
    expect(getByText("No annual costs recorded.")).toBeTruthy();
  });
});
