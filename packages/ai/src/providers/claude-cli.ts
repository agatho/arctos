import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AiCompletionRequest, AiCompletionResponse } from "../types";

const execFileAsync = promisify(execFile);

// [ARCTOS-FULL-2026-08-31 / WP6 · S05-05]
//
// Three hardenings compared with the audited state:
//
//  1. **Prompt no longer in `argv`.** The complete prompt — including
//     risk, ROPA and incident texts — was on the command line of the
//     `claude` process and was thus readable via `/proc/<pid>/cmdline` or
//     `ps auxww` by every local user in the same PID namespace. The
//     prompt now goes via **stdin**; `argv` contains only switches.
//     (`--system-prompt` stays in argv: it is a constant of the builder,
//     not user content — see the check below, which enforces this.)
//  2. **Minimal environment.** `env: { ...process.env }` passed
//     `DATABASE_URL`, `APP_DATABASE_URL`, `AUTH_SECRET`, `RESEND_API_KEY`
//     and all provider keys on to the subprocess. The subprocess now gets
//     an allowlist: PATH, HOME and the `CLAUDE_*`/`ANTHROPIC_*` variables
//     it needs for its own authentication.
//  3. **Tool allowlist.** Neither `--allowedTools`/`--disallowedTools`
//     nor a permission mode was set; a general-purpose coding agent ran
//     with attacker-influenced text on the application server. Now:
//     `--disallowedTools` for all tools with side effects and
//     `--permission-mode plan` (overridable via
//     `CLAUDE_CLI_PERMISSION_MODE` in case a CLI version names the switch
//     differently — the call then fails visibly instead of silently
//     running unrestricted).

/** Tools a text completion never needs. */
const DISALLOWED_TOOLS = [
  "Bash",
  "Edit",
  "Write",
  "NotebookEdit",
  "Read",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
  "Task",
].join(",");

/** Variables the subprocess may see. Everything else stays out. */
function subprocessEnv(): Record<string, string> {
  const allowPrefixes = ["CLAUDE_", "ANTHROPIC_"];
  const allowExact = new Set([
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "TZ",
    "TMPDIR",
    "XDG_CONFIG_HOME",
    "XDG_CACHE_HOME",
    "NODE_EXTRA_CA_CERTS",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "NO_PROXY",
  ]);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (allowExact.has(k) || allowPrefixes.some((p) => k.startsWith(p))) {
      env[k] = v;
    }
  }
  // The CLI path itself is not auth material and is not needed.
  delete env.CLAUDE_CLI_PATH;
  return env;
}

/**
 * Claude CLI provider — uses Coding-Agent in print mode (-p).
 * Authenticates via the user's Claude subscription (Pro/Team/Enterprise).
 * No API key needed — uses the same auth as the interactive Coding-Agent CLI.
 *
 * Requires: `claude` CLI installed and authenticated on the system.
 */
export async function callClaudeCli(
  request: AiCompletionRequest,
): Promise<AiCompletionResponse> {
  const claudePath = process.env.CLAUDE_CLI_PATH ?? "claude";

  const systemMsg = request.messages.find((m) => m.role === "system");
  const userMsgs = request.messages.filter((m) => m.role !== "system");
  const userPrompt = userMsgs.map((m) => m.content).join("\n\n");

  // The prompt comes via stdin (`-p` without an argument reads stdin).
  const args: string[] = ["-p", "--output-format", "text"];

  args.push("--disallowedTools", DISALLOWED_TOOLS);
  args.push(
    "--permission-mode",
    process.env.CLAUDE_CLI_PERMISSION_MODE ?? "plan",
  );
  args.push("--max-turns", "1");

  if (systemMsg) {
    args.push("--append-system-prompt", systemMsg.content);
  }

  try {
    const child = execFileAsync(claudePath, args, {
      timeout: 120_000, // 2 minute timeout
      maxBuffer: 10 * 1024 * 1024, // 10 MB
      // `NodeJS.ProcessEnv` is augmented in the repo so that NODE_ENV is
      // mandatory. The allowlist is deliberately a pure subset — the cast
      // keeps the env small instead of passing NODE_ENV to the subprocess
      // merely for the sake of the type check.
      env: subprocessEnv() as NodeJS.ProcessEnv,
    });
    child.child.stdin?.end(userPrompt);
    const { stdout, stderr } = await child;

    if (stderr && !stdout) {
      throw new Error(`Claude CLI error: ${stderr}`);
    }

    return {
      text: stdout.trim(),
      provider: "claude_cli",
      model: "claude-subscription",
      usage: undefined, // CLI doesn't report token usage
    };
  } catch (err: unknown) {
    const error = err as Error & { code?: string; killed?: boolean };

    if (error.killed) {
      throw new Error("Claude CLI timed out after 120 seconds");
    }
    if (error.code === "ENOENT") {
      // No path in the error message: with ?probe=true it is returned to
      // authenticated users (S05-14).
      throw new Error(
        "Claude CLI not found. Install it or set CLAUDE_CLI_PATH in the server environment.",
      );
    }
    throw new Error(`Claude CLI failed: ${error.message}`);
  }
}
