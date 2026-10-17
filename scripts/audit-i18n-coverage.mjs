#!/usr/bin/env node
// audit-i18n-coverage.mjs
//
// Key parity between the translation catalogues under `apps/web/messages/`.
// Key parity only -- nothing here can tell whether a translation is any good.
//
// Every locale is compared against the REFERENCE locale, which is
// `DEFAULT_LOCALE` from `packages/shared/src/locales.ts`. That is not an
// arbitrary pick: `apps/web/src/i18n/request.ts` merges the default catalogue
// UNDER every requested one, so the default is the only catalogue every
// visitor is guaranteed to resolve against. The two directions therefore mean
// different things, and the report keeps them apart:
//
//   missing    a key the reference has and this locale does not. The reader
//              sees the reference language for it. Untranslated, not broken.
//   extra      a key only this locale has. Nothing fills it in for anybody
//              else, so a `t()` call relying on it renders its own key path
//              for every other reader. This is the one that bites.
//
// [OP-341] The script used to compare DE against EN and nothing else, which
// made a third language invisible to it. It also used to only WRITE a report,
// with the pass/fail decision living in `.github/workflows/i18n-coverage.yml`
// as four `grep -oE "<label>: [0-9]+"` counters over the generated markdown.
// That coupling is gone: `--check` decides here. A renamed report heading can
// no longer stop a gate from measuring, because the gate no longer reads the
// report.
//
// Output: docs/i18n-coverage-report.md
//
// Usage:
//   node scripts/audit-i18n-coverage.mjs           write the report
//   node scripts/audit-i18n-coverage.mjs --check   write it and exit 1 on any
//                                                  missing/extra/placeholder

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { format as prettierFormat, resolveConfig } from "prettier";
import { join } from "node:path";
import { readLocaleSet, readLocaleDirs } from "./lib/locale-set.mjs";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const MESSAGES_DIR = join(ROOT, "apps/web/messages");
const OUT_DIR = join(ROOT, "docs");
const OUT_MD = join(OUT_DIR, "i18n-coverage-report.md");

const CHECK = process.argv.slice(2).includes("--check");

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

function flatten(obj, prefix = "", acc = new Map()) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      flatten(v, full, acc);
    } else {
      acc.set(full, v);
    }
  }
  return acc;
}

function isPlaceholder(v) {
  if (v === null || v === undefined) return true;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (t === "") return true;
  if (t === "TODO" || t === "FIXME") return true;
  if (/^_+$/.test(t)) return true;
  if (/^(XXX|TBD|TBA)$/i.test(t)) return true;
  return false;
}

async function namespaceFiles(locale) {
  return (await readdir(join(MESSAGES_DIR, locale)))
    .filter((f) => f.endsWith(".json"))
    .sort();
}

/** Compare one locale against the reference, file by file. */
async function compare(reference, locale) {
  const referenceFiles = await namespaceFiles(reference);
  const localeFiles = await namespaceFiles(locale);
  const allFiles = [...new Set([...referenceFiles, ...localeFiles])].sort();

  const perFile = [];
  const totals = { missing: 0, extra: 0, placeholders: 0 };

  for (const file of allFiles) {
    const ref = flatten(await readJson(join(MESSAGES_DIR, reference, file)));
    const own = flatten(await readJson(join(MESSAGES_DIR, locale, file)));
    const missing = [...ref.keys()].filter((k) => !own.has(k));
    const extra = [...own.keys()].filter((k) => !ref.has(k));
    const placeholders = [...own.keys()].filter((k) =>
      isPlaceholder(own.get(k)),
    );
    totals.missing += missing.length;
    totals.extra += extra.length;
    totals.placeholders += placeholders.length;
    perFile.push({
      file,
      referenceKeys: ref.size,
      keys: own.size,
      missing,
      extra,
      placeholders,
    });
  }

  return {
    locale,
    fileCount: localeFiles.length,
    filesMissing: referenceFiles.filter((f) => !localeFiles.includes(f)),
    filesExtra: localeFiles.filter((f) => !referenceFiles.includes(f)),
    perFile,
    totals,
  };
}

function keyList(title, keys) {
  const lines = [`**${title}** (${keys.length}):`, "```"];
  for (const k of keys.slice(0, 100)) lines.push(`- ${k}`);
  if (keys.length > 100) lines.push(`... ${keys.length - 100} more`);
  lines.push("```");
  return lines;
}

async function main() {
  const { defaultLocale: reference } = readLocaleSet(ROOT);
  const locales = readLocaleDirs(ROOT);
  const compared = [];
  for (const locale of locales) {
    if (locale === reference) continue;
    compared.push(await compare(reference, locale));
  }

  const referenceFiles = await namespaceFiles(reference);
  const referencePlaceholders = [];
  for (const file of referenceFiles) {
    const ref = flatten(await readJson(join(MESSAGES_DIR, reference, file)));
    for (const [k, v] of ref) {
      if (isPlaceholder(v)) referencePlaceholders.push(`${file}: ${k}`);
    }
  }

  await mkdir(OUT_DIR, { recursive: true });

  const md = [];
  md.push(`# i18n coverage report`);
  md.push(``);
  md.push(`_Generated: ${new Date().toISOString()}_`);
  md.push(``);
  md.push(
    `Key parity between the catalogues under \`apps/web/messages/\`, measured ` +
      `against the reference locale \`${reference}\` (\`DEFAULT_LOCALE\`). ` +
      `Key parity only, not translation quality.`,
  );
  md.push(``);
  md.push(
    `\`missing\` means the reader is served the reference language for that ` +
      `key -- untranslated, not broken. \`extra\` means a key only this ` +
      `locale has, which renders as its own key path for every other reader.`,
  );
  md.push(``);
  md.push(`## Summary`);
  md.push(``);
  md.push(
    `Reference \`${reference}\`: ${referenceFiles.length} namespace files, ` +
      `${referencePlaceholders.length} placeholder values.`,
  );
  md.push(``);
  md.push(`| Locale | Namespace files | Missing | Extra | Placeholders |`);
  md.push(`|---|---|---|---|---|`);
  for (const c of compared) {
    const marker =
      c.totals.missing + c.totals.extra + c.totals.placeholders === 0
        ? "OK"
        : "!!";
    md.push(
      `| ${marker} \`${c.locale}\` | ${c.fileCount} | ${c.totals.missing} | ` +
        `${c.totals.extra} | ${c.totals.placeholders} |`,
    );
  }
  md.push(``);

  for (const c of compared) {
    md.push(`## \`${c.locale}\` against \`${reference}\``);
    md.push(``);
    if (c.filesMissing.length > 0) {
      md.push(
        `Namespace files absent from \`${c.locale}\`: ` +
          c.filesMissing.map((f) => "`" + f + "`").join(", "),
      );
      md.push(``);
    }
    if (c.filesExtra.length > 0) {
      md.push(
        `Namespace files only in \`${c.locale}\`: ` +
          c.filesExtra.map((f) => "`" + f + "`").join(", "),
      );
      md.push(``);
    }
    md.push(
      `| File | Reference keys | Keys | Missing | Extra | Placeholders |`,
    );
    md.push(`|---|---|---|---|---|---|`);
    for (const p of c.perFile) {
      const marker =
        p.missing.length + p.extra.length + p.placeholders.length === 0
          ? "OK"
          : "!!";
      md.push(
        `| ${marker} \`${p.file}\` | ${p.referenceKeys} | ${p.keys} | ` +
          `${p.missing.length} | ${p.extra.length} | ${p.placeholders.length} |`,
      );
    }
    md.push(``);

    const detailed = c.perFile.filter(
      (p) => p.missing.length + p.extra.length + p.placeholders.length > 0,
    );
    if (detailed.length > 0) {
      md.push(`### Details`);
      md.push(``);
      for (const p of detailed) {
        md.push(`#### \`${p.file}\``);
        md.push(``);
        if (p.missing.length > 0) md.push(...keyList("missing", p.missing));
        if (p.extra.length > 0) md.push(...keyList("extra", p.extra));
        if (p.placeholders.length > 0)
          md.push(...keyList("placeholder values", p.placeholders));
        md.push(``);
      }
    }
  }

  if (referencePlaceholders.length > 0) {
    md.push(`## Placeholder values in the reference locale`);
    md.push(``);
    md.push(...keyList("placeholder values", referencePlaceholders));
    md.push(``);
  }

  // [ARCTOS-FULL-2026-08-31 · Welle 8c] Same finding as OP-074, at a
  // different generator: the report is checked in and therefore falls under
  // the format step in ci.yml (`prettier --check "**/*.md"`). It used to
  // write raw markdown -- the generator writes `|---|`, prettier writes
  // `| --- |`. Anyone regenerating the report turned the format gate red with
  // nothing pointing at why; measured on 2026-09-09 along exactly this path.
  //
  // `audit-dead-exports.mjs` and `audit-secrets.mjs` have solved this since
  // OP-074 by having the generator format its own output with the
  // repository's configuration. This one did not follow. It does now, so a
  // run is self-contained.
  const cfg = (await resolveConfig(OUT_MD)) ?? {};
  await writeFile(
    OUT_MD,
    await prettierFormat(md.join("\n"), {
      ...cfg,
      filepath: OUT_MD,
      parser: "markdown",
    }),
  );

  const broken = compared.filter(
    (c) => c.totals.missing + c.totals.extra + c.totals.placeholders > 0,
  );
  console.log(`Reference: ${reference} (${referenceFiles.length} files)`);
  for (const c of compared) {
    console.log(
      `${c.locale}: ${c.fileCount} files, missing ${c.totals.missing}, ` +
        `extra ${c.totals.extra}, placeholders ${c.totals.placeholders}`,
    );
  }
  console.log(`reference placeholders: ${referencePlaceholders.length}`);
  console.log(`-> ${OUT_MD}`);

  if (CHECK && (broken.length > 0 || referencePlaceholders.length > 0)) {
    console.error(
      "::error::i18n parity broken -- see the i18n-coverage-report artifact.",
    );
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
