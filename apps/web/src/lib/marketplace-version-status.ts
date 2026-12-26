// Life cycle of a marketplace version.
//
// The column marketplace_version.status existed with five values, but no
// route wrote it: a version created through the API stayed "draft" for ever,
// and the listing page only installs an "approved" version.

export const VERSION_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["under_review"],
  under_review: ["approved", "rejected"],
  approved: ["deprecated"],
  rejected: ["draft"],
  deprecated: [],
};

export function versionTransitionAllowed(from: string, to: string): boolean {
  return (VERSION_TRANSITIONS[from] ?? []).includes(to);
}
