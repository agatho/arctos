// [OP-488] Every page in the full menu must also be reachable from the
// condensed sidebar, which is the default. A page counts as reachable when
// it is a condensed entry, when it is a tab of the tab bar that a reachable
// page renders, or when a reachable page links to it in its own source.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  NAV_GROUPS,
  NAV_GROUPS_CONDENSED,
} from "@/components/layout/nav-config";
import {
  MODULE_TAB_GROUPS,
  activeTabHref,
  findTabGroupForPath,
} from "@/components/layout/module-tab-config";

const APP_DIR = path.resolve(__dirname, "../../app/(dashboard)");

const stripQuery = (href: string) => href.split("?")[0];

/**
 * The source of the page behind a link. A page that only redirects to a
 * dynamic child (for example "/esg/report" to the current year) is
 * represented by that child.
 */
function pageSource(href: string): string {
  const dir = path.join(APP_DIR, stripQuery(href));
  const file = path.join(dir, "page.tsx");
  if (!existsSync(file)) return "";
  const source = readFileSync(file, "utf8");
  if (!source.includes(`redirect(\`${stripQuery(href)}/`)) return source;
  const dynamic = readdirSync(dir).find((d) => d.startsWith("["));
  return dynamic
    ? readFileSync(path.join(dir, dynamic, "page.tsx"), "utf8")
    : source;
}

const fullMenu = [
  ...new Set(NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href))),
];

function reachableFromCondensed(): Set<string> {
  const reached = new Set(
    NAV_GROUPS_CONDENSED.flatMap((g) => g.items.map((i) => i.href)),
  );
  const visited = new Set<string>();
  let frontier = [...reached];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const href of frontier) {
      if (visited.has(href)) continue;
      visited.add(href);
      const source = pageSource(href);
      const targets: string[] = [];
      if (source.includes("<ModuleTabNav")) {
        const group = findTabGroupForPath(stripQuery(href));
        targets.push(...(group?.tabs.map((t) => t.href) ?? []));
      }
      targets.push(
        ...fullMenu.filter((target) =>
          [`"${target}"`, `'${target}'`, `\`${target}\``].some((quoted) =>
            source.includes(quoted),
          ),
        ),
      );
      for (const target of targets) {
        if (!reached.has(target)) {
          reached.add(target);
          next.push(target);
        }
      }
    }
    frontier = next;
  }
  return reached;
}

describe("navigation reachability", () => {
  const reached = reachableFromCondensed();

  it("reaches every full-menu page from the condensed sidebar", () => {
    expect(fullMenu.filter((href) => !reached.has(href))).toEqual([]);
  });

  it.each([
    "/policies/distributions",
    "/policies/attestation",
    "/my-processes",
    "/my-policies",
    "/my-attestations",
  ])("reaches %s", (href) => {
    expect(reached.has(href)).toBe(true);
  });
});

describe("tab groups", () => {
  it("shows every tab within its own group, not shadowed by an earlier one", () => {
    const shadowed = MODULE_TAB_GROUPS.flatMap((group) =>
      group.tabs
        .filter(
          (tab) =>
            findTabGroupForPath(tab.href)?.key !==
            (tab.opensGroup ?? group.key),
        )
        .map((tab) => `${group.key}: ${tab.href}`),
    );
    expect(shadowed).toEqual([]);
  });

  it("highlights only the most specific matching tab", () => {
    const isms = MODULE_TAB_GROUPS.find((g) => g.key === "isms-assessments")!;
    expect(activeTabHref(isms, "/isms/cap-monitor")).toBe("/isms/cap-monitor");
    expect(activeTabHref(isms, "/isms/cap/123")).toBe("/isms/cap");
    const ai = MODULE_TAB_GROUPS.find((g) => g.key === "ai-act")!;
    expect(activeTabHref(ai, "/ai-act/incidents/monitor")).toBe(
      "/ai-act/incidents/monitor",
    );
    expect(activeTabHref(ai, "/ai-act/incidents/42")).toBe("/ai-act/incidents");
    expect(activeTabHref(ai, "/somewhere-else")).toBeNull();
  });
});
