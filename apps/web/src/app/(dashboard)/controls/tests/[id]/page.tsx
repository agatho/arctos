"use client";

// [OP-515] A control test has no page of its own; it is shown on its
// control's Tests tab. Calendar entries know only the test id, so this route
// looks up the control and forwards there (`?tab=tests#test-<id>` opens the
// tab and scrolls to the test). Before, `/controls/tests/:id` was a 404.

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Loader2, ShieldCheck } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";

export default function ControlTestRedirectPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ControlTestRedirect />
    </ModuleGate>
  );
}

function ControlTestRedirect() {
  const t = useTranslations("controls");
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const testId = params.id;

  const { data: controlId, isPending } = useQuery<string | null>({
    queryKey: ["control-tests", testId, "control"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/control-tests/${testId}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: { controlId?: string } };
      return json.data?.controlId ?? null;
    },
  });

  useEffect(() => {
    if (controlId) {
      router.replace(`/controls/${controlId}?tab=tests#test-${testId}`);
    }
  }, [controlId, router, testId]);

  if (isPending || controlId) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12">
      <ShieldCheck size={32} className="text-gray-400" />
      <p className="text-sm text-gray-500">{t("tests.notFound")}</p>
      <Link href="/controls" className="text-sm text-blue-600 hover:underline">
        {t("backToList")}
      </Link>
    </div>
  );
}
