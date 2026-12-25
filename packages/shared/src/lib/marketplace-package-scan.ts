// [OP-427] Security scan of a marketplace version's package.
//
// What it checks: the version declares a package URL, a size and a SHA-256
// checksum; the package is downloaded through safeFetch (https only, private
// and link-local targets refused, at most MAX_PACKAGE_BYTES); the size and
// the checksum match what the publisher declared; and ClamAV finds no
// malware. What it does not do: static code analysis or a dependency scan.
// The marketplace defines no package format the scanner could unpack, so
// those checks have nothing to work on; they are not reported as passed.
//
// Status: any critical or high finding fails the scan (and blocks
// publication), medium findings only give a warning, none passes. A skipped
// or failed malware check is high when the deployment requires ClamAV
// (isClamAvRequired / isClamAvFailClosed, production by default) and medium
// otherwise.

import { createHash } from "crypto";
import {
  isClamAvFailClosed,
  isClamAvRequired,
  scanBuffer,
  type ClamScanResult,
} from "./clamav";
import { safeFetch, SsrfBlockedError } from "./url-safety-server";

export const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;

type Severity = "critical" | "high" | "medium" | "low";

interface PackageScanFinding {
  severity: Severity;
  code: string;
  message: string;
}

interface PackageScanResult {
  status: "passed" | "warning" | "failed";
  engine: string;
  findings: PackageScanFinding[];
  counts: Record<Severity, number>;
}

interface PackageScanDeps {
  fetchImpl?: typeof safeFetch;
  scan?: (buf: Buffer) => Promise<ClamScanResult>;
  clamAvRequired?: boolean;
  clamAvFailClosed?: boolean;
}

async function download(
  url: string,
  fetchImpl: typeof safeFetch,
): Promise<{ buf: Buffer } | { finding: PackageScanFinding }> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      timeoutMs: 60_000,
      requireHttps: true,
      purpose: "marketplace package downloads",
    });
  } catch (err) {
    return {
      finding: {
        severity: err instanceof SsrfBlockedError ? "critical" : "high",
        code:
          err instanceof SsrfBlockedError ? "url_refused" : "download_failed",
        message: err instanceof Error ? err.message : "download failed",
      },
    };
  }
  if (res.status < 200 || res.status >= 300) {
    await res.body?.cancel().catch(() => undefined);
    return {
      finding: {
        severity: "high",
        code: "download_failed",
        message: `package URL answered HTTP ${res.status}`,
      },
    };
  }
  if (!res.body) return { buf: Buffer.alloc(0) };
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PACKAGE_BYTES) {
      await reader.cancel().catch(() => undefined);
      return {
        finding: {
          severity: "high",
          code: "package_too_large",
          message: `package exceeds ${MAX_PACKAGE_BYTES} bytes`,
        },
      };
    }
    chunks.push(Buffer.from(value));
  }
  return { buf: Buffer.concat(chunks) };
}

function summarise(
  findings: PackageScanFinding[],
  engine: string,
): PackageScanResult {
  const counts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  for (const f of findings) counts[f.severity]++;
  const status =
    counts.critical + counts.high > 0
      ? "failed"
      : counts.medium > 0
        ? "warning"
        : "passed";
  return { status, engine, findings, counts };
}

export async function scanMarketplacePackage(
  version: {
    packageUrl: string | null;
    packageSize: number | null;
    checksumSha256: string | null;
  },
  deps: PackageScanDeps = {},
): Promise<PackageScanResult> {
  const fetchImpl = deps.fetchImpl ?? safeFetch;
  const scan = deps.scan ?? ((b: Buffer) => scanBuffer(b));
  const required = deps.clamAvRequired ?? isClamAvRequired();
  const failClosed = deps.clamAvFailClosed ?? isClamAvFailClosed();
  const findings: PackageScanFinding[] = [];
  const engine = "builtin-integrity";

  if (!version.packageUrl) {
    findings.push({
      severity: "critical",
      code: "no_package",
      message:
        "the version declares no package URL, so there is nothing to scan",
    });
    return summarise(findings, engine);
  }
  const checksum = version.checksumSha256?.toLowerCase() ?? null;
  if (!checksum || !/^[0-9a-f]{64}$/.test(checksum)) {
    findings.push({
      severity: "high",
      code: "no_checksum",
      message: "the version declares no valid SHA-256 checksum",
    });
  }
  if (version.packageSize === null) {
    findings.push({
      severity: "medium",
      code: "no_size",
      message: "the version declares no package size",
    });
  }

  const got = await download(version.packageUrl, fetchImpl);
  if ("finding" in got) {
    findings.push(got.finding);
    return summarise(findings, engine);
  }
  const { buf } = got;

  if (version.packageSize !== null && buf.byteLength !== version.packageSize) {
    findings.push({
      severity: "high",
      code: "size_mismatch",
      message: `downloaded ${buf.byteLength} bytes, declared ${version.packageSize}`,
    });
  }
  if (checksum && /^[0-9a-f]{64}$/.test(checksum)) {
    const actual = createHash("sha256").update(buf).digest("hex");
    if (actual !== checksum) {
      findings.push({
        severity: "critical",
        code: "checksum_mismatch",
        message: `SHA-256 of the download is ${actual}, declared ${checksum}`,
      });
    }
  }

  const malware = await scan(buf);
  let usedEngine = engine;
  if (malware.status === "infected") {
    usedEngine = `${engine}+clamav`;
    findings.push({
      severity: "critical",
      code: "malware",
      message: `ClamAV found ${malware.signature ?? "a signature"}`,
    });
  } else if (malware.status === "clean") {
    usedEngine = `${engine}+clamav`;
  } else if (malware.status === "skipped") {
    findings.push({
      severity: required ? "high" : "medium",
      code: "malware_check_skipped",
      message: "no malware check: ClamAV is not configured (CLAMAV_HOST)",
    });
  } else {
    findings.push({
      severity: failClosed ? "high" : "medium",
      code: "malware_check_failed",
      message: `malware check failed: ${malware.error ?? "unknown error"}`,
    });
  }
  return summarise(findings, usedEngine);
}
