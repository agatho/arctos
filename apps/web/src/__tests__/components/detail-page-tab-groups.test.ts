// [OP-525] Detail pages show the tab bar of their module.
//
// On /dpms/dpia/<id> the only tab bar on screen was the session tab bar of
// recently opened objects ("Assets", "Work items"), because the detail page
// rendered no <ModuleTabNav />: its list page did, the detail page did not.
// It looked like the wrong module's tabs. The same was true of 40 other
// detail pages. The tab-group lookup itself was right; these tests pin both
// halves: which group a detail path resolves to, and that every detail page
// under a list page with a module tab bar renders one as well.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  activeTabHref,
  findTabGroupForPath,
} from "@/components/layout/module-tab-config";

const APP_DIR = path.resolve(__dirname, "../../app/(dashboard)");

describe("tab group of detail paths", () => {
  const cases: Array<[path: string, group: string, active: string]> = [
    [
      "/dpms/dpia/0b6c1f9e-1111-4c1a-9a00-000000000001",
      "dpms-core",
      "/dpms/dpia",
    ],
    ["/dpms/dsr/abc", "dpms-core", "/dpms/dsr"],
    ["/dpms/ropa/abc", "dpms-core", "/dpms/ropa"],
    ["/dpms/breaches/abc", "dpms-incidents", "/dpms/breaches"],
    ["/dpms/tia/abc", "dpms-incidents", "/dpms/tia"],
    ["/isms/assets/abc", "isms-core", "/isms/assets"],
    ["/isms/incidents/abc", "isms-threats", "/isms/incidents"],
    ["/isms/cap/abc", "isms-assessments", "/isms/cap"],
    ["/risks/abc", "erm-risks", "/risks"],
    ["/controls/abc", "ics-controls", "/controls"],
    ["/audit/executions/abc", "ics-audit", "/audit/executions"],
    ["/bcms/bia/abc", "bcms-core", "/bcms/bia"],
    ["/tprm/vendors/abc", "tprm-vendors", "/tprm/vendors"],
    ["/contracts/abc", "tprm-contracts", "/contracts"],
    ["/processes/abc", "bpm-processes", "/processes"],
    ["/documents/abc", "bpm-documents", "/documents"],
    ["/esg/metrics/abc", "esg-core", "/esg/metrics"],
    ["/ai-act/systems/abc", "ai-act", "/ai-act/systems"],
  ];

  it.each(cases)("%s → %s", (pathname, group, active) => {
    const found = findTabGroupForPath(pathname);
    expect(found?.key).toBe(group);
    expect(activeTabHref(found!, pathname)).toBe(active);
  });

  it("never resolves a data protection path to the asset or work item pages", () => {
    for (const pathname of [
      "/dpms/dpia/abc",
      "/dpms/dsr/abc",
      "/dpms/breaches/abc",
    ]) {
      const hrefs = findTabGroupForPath(pathname)?.tabs.map((t) => t.href);
      expect(hrefs).not.toContain("/assets");
      expect(hrefs).not.toContain("/work-items");
    }
  });
});

/** Every `page.tsx` below a dynamic segment, relative to the dashboard. */
function detailPages(dir = APP_DIR, rel = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory()) continue;
    const childRel = rel ? `${rel}/${name}` : name;
    if (name.startsWith("[") && existsSync(path.join(full, "page.tsx"))) {
      out.push(childRel);
    }
    out.push(...detailPages(full, childRel));
  }
  return out;
}

describe("detail pages render their module tab bar", () => {
  const rendersTabNav = (file: string) =>
    existsSync(file) && readFileSync(file, "utf8").includes("<ModuleTabNav");

  const covered = detailPages().filter((rel) =>
    rendersTabNav(path.join(APP_DIR, path.dirname(rel), "page.tsx")),
  );

  it("finds the detail pages under list pages with a tab bar", () => {
    expect(covered).toContain("dpms/dpia/[id]");
    expect(covered.length).toBeGreaterThan(30);
  });

  it("renders <ModuleTabNav /> wherever the list page does", () => {
    const missing = covered.filter(
      (rel) => !rendersTabNav(path.join(APP_DIR, rel, "page.tsx")),
    );
    expect(missing).toEqual([]);
  });

  it("resolves every such detail page to a tab group", () => {
    const unresolved = covered.filter(
      (rel) =>
        findTabGroupForPath(`/${rel.replace(/\[[^\]]+\]/g, "x1")}`) === null,
    );
    expect(unresolved).toEqual([]);
  });
});
