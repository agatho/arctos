import type { EmailProvider } from "./types";
import { LogProvider } from "./log";
import { ResendProvider } from "./resend";

/**
 * `EMAIL_ENABLED` stays the master switch, with its production default
 * unchanged. It now selects a provider rather than short-circuiting send().
 */
export function selectProvider(
  env: NodeJS.ProcessEnv = process.env,
): EmailProvider {
  if (env.EMAIL_ENABLED !== "true") return new LogProvider();
  return new ResendProvider(env.RESEND_API_KEY);
}
