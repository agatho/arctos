// [OP-489] deploy/tenant-compose-override.sh gives every tenant the file
// volumes the main instance has: `reports` shared by worker and web with
// REPORT_OUTPUT_DIR in both, and `branding` for the logos web stores.

import { execFileSync } from "child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { afterAll, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const SCRIPT = join(REPO, "deploy/tenant-compose-override.sh");
const root = mkdtempSync(join(tmpdir(), "op489-tenant-"));

afterAll(() => rmSync(root, { recursive: true, force: true }));

function tenant(name: string, services: string[]): string {
  const dir = join(root, name);
  mkdirSync(dir);
  writeFileSync(
    join(dir, "docker-compose.yml"),
    "services:\n" +
      services.map((s) => `  ${s}-${name}:\n    image: x\n`).join(""),
  );
  return dir;
}

function override(dir: string, env: Record<string, string> = {}): string {
  return execFileSync("bash", [SCRIPT, dir, "web:pinned", "worker:pinned"], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

/** The lines of one service block, up to the next top-level or service key. */
function block(yaml: string, service: string): string {
  const lines = yaml.split("\n");
  const start = lines.indexOf(`  ${service}:`);
  if (start < 0) return "";
  const end = lines.findIndex(
    (l, i) => i > start && /^( {2})?[a-z]/.test(l) && !l.startsWith("    "),
  );
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

describe.skipIf(process.platform === "win32")(
  "tenant-compose-override.sh",
  () => {
    it("shares reports between web and worker and mounts branding in web", () => {
      const yaml = override(tenant("acme", ["web", "worker"]));
      const web = block(yaml, "web-acme");
      const worker = block(yaml, "worker-acme");
      for (const svc of [web, worker]) {
        expect(svc).toContain("      - reports:/app/reports");
        expect(svc).toContain("      - uploads:/app/uploads");
        expect(svc).toContain("      REPORT_OUTPUT_DIR: /app/reports");
      }
      expect(web).toContain("      - branding:/app/apps/web/public/uploads");
      expect(web).toContain("    image: web:pinned");
      expect(worker).toContain("    image: worker:pinned");
      expect(
        yaml.endsWith("volumes:\n  uploads:\n  reports:\n  branding:\n"),
      ).toBe(true);
    });

    it("takes pool sizes from the environment", () => {
      const yaml = override(tenant("pools", ["web", "worker"]), {
        TENANT_POOL_MAX: "7",
        TENANT_REQUEST_POOL_MAX: "9",
        TENANT_LOCK_POOL_MAX: "11",
      });
      expect(block(yaml, "web-pools")).toContain('DB_REQUEST_POOL_MAX: "9"');
      expect(block(yaml, "worker-pools")).toContain('DB_LOCK_POOL_MAX: "11"');
      expect(block(yaml, "worker-pools")).toContain('DB_POOL_MAX: "7"');
    });

    it("lists only the services the tenant compose defines", () => {
      const yaml = override(tenant("webonly", ["web"]));
      expect(yaml).toContain("  web-webonly:");
      expect(yaml).not.toContain("worker-webonly");
    });

    it("starts with the mark update-all.sh uses to recognise its own file", () => {
      const updateAll = readFileSync(
        join(REPO, "deploy/update-all.sh"),
        "utf8",
      );
      const mark = /PIN_MARK="([^"]+)"/.exec(updateAll)?.[1];
      expect(mark).toBeTruthy();
      expect(override(tenant("mark", ["web"])).split("\n")[0]).toBe(mark);
    });
  },
);
