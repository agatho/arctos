import { redirect } from "next/navigation";

// [OP-394] Was a placeholder ("Loading..." forever, a button without effect)
// that duplicated /eam, the EAM overview with its live figures.
export default function Page() {
  redirect("/eam");
}
