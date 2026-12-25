import { permanentRedirect } from "next/navigation";

// [OP-367] This was a "coming in Sprint 2" placeholder while the data
// protection module lives under /dpms. Links to /data-privacy (the GRC
// composite dashboard, the import wizard, stored programme step targets)
// land on the real module now.
export default function DataPrivacyRedirect() {
  permanentRedirect("/dpms");
}
