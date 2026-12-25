import { permanentRedirect } from "next/navigation";

// [OP-367] Programme steps seeded before this change store targets such as
// /data-privacy/ropa; the module's pages are /dpms/ropa, /dpms/dpia, ...
export default async function DataPrivacySubpathRedirect({
  params,
}: {
  params: Promise<{ path: string[] }>;
}) {
  const { path } = await params;
  permanentRedirect(`/dpms/${path.map(encodeURIComponent).join("/")}`);
}
