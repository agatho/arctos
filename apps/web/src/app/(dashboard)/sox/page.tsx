import { redirect } from "next/navigation";

// [OP-407] SOX / ICFR lives in the ICS module at /controls/sox. This page
// was a stub (or read an API route that never existed).
export default function SoxRedirect() {
  redirect("/controls/sox");
}
