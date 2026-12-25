// [OP-474] Shared reads and response shape of the narrative-template routes.

import { db, narrativeTemplate } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { narrativeBlocksToContent, readNarrativeBlocks } from "@grc/shared";

type TemplateRow = typeof narrativeTemplate.$inferSelect;

const PREVIEW_LENGTH = 300;

export async function loadNarrativeTemplate(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(narrativeTemplate)
    .where(
      and(eq(narrativeTemplate.id, id), eq(narrativeTemplate.orgId, orgId)),
    );
  return row;
}

/** The template in the shape the narrative builder reads. */
export function presentNarrativeTemplate(row: TemplateRow) {
  const content = narrativeBlocksToContent(
    readNarrativeBlocks(row.contentBlocks),
  );
  const tokens = row.placeholders ?? [];
  return {
    ...row,
    content,
    contentPreview:
      content.length > PREVIEW_LENGTH
        ? `${content.slice(0, PREVIEW_LENGTH)}…`
        : content,
    placeholderTokens: tokens,
    placeholderCount: tokens.length,
  };
}
