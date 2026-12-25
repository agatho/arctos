// [OP-489] Whether the directories this process writes files to are
// writable. On the tenant instances the volumes behind them were owned by
// root while the app runs as uid 1001: every upload failed with EACCES, and
// nothing reported it until a supplier tried to attach a certificate.
//
// No side effects: a directory that does not exist yet counts as writable
// when its nearest existing ancestor is, because the writers create it with
// `mkdir -p` themselves.

import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** The local directories file writes go to, with the writers' defaults. */
export function fileWriteDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return [
    // documents, evidence, supplier evidence (packages/shared file-storage)
    env.UPLOAD_DIR ?? resolve(process.cwd(), "../../uploads/documents"),
    // generated reports (packages/reporting generator)
    env.REPORT_OUTPUT_DIR || join(tmpdir(), "arctos-reports"),
    // organisation logos and favicons (branding routes)
    join(process.cwd(), "public", "uploads"),
  ];
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function isWritable(dir: string): Promise<boolean> {
  let path = resolve(dir);
  while (!(await exists(path))) {
    const parent = dirname(path);
    if (parent === path) return false;
    path = parent;
  }
  try {
    // A file in the way blocks `mkdir -p` as surely as a missing permission.
    if (!(await stat(path)).isDirectory()) return false;
    await access(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** The directories of `dirs` that this process cannot write to. */
export async function unwritableDirs(dirs: string[]): Promise<string[]> {
  const results = await Promise.all(dirs.map((d) => isWritable(d)));
  return dirs.filter((_, i) => !results[i]);
}
