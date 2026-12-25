import {
  db,
  templatePack,
  templatePackEntries,
  templatePackItem,
} from "@grc/db";
import { eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/template-packs/:id — Get pack with items
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const [pack] = await db
    .select()
    .from(templatePack)
    .where(eq(templatePack.id, id));
  if (!pack) {
    return Response.json({ error: "Template pack not found" }, { status: 404 });
  }

  // [OP-404] The items are the requirements of the pack's catalog; rows a
  // pack carries itself (template_pack_item, empty in the shipped packs) are
  // listed separately.
  const items = await templatePackEntries(db, pack.frameworkKey);
  const ownItems = await db
    .select()
    .from(templatePackItem)
    .where(eq(templatePackItem.packId, id))
    .orderBy(templatePackItem.sortOrder);

  return Response.json({
    data: {
      ...pack,
      itemCount: items.length,
      available: items.length > 0,
      items,
      ownItems,
    },
  });
});
