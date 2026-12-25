import { redirect } from "next/navigation";

// [OP-384] Was a placeholder (one card "--" after a fake spinner) that
// duplicated /esg/datapoints, where the data is shown and entered.
export default function Page() {
  redirect("/esg/datapoints");
}
