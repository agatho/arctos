"use client";
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Plus, CheckCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useDateFormat } from "@/lib/format-date";
import { withoutEmptyValues } from "@/lib/json-payload";
import { AiSystemPicker } from "@/components/ai-act/ai-system-picker";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Here, too, the file counted as
 * translated for the ratchet — `const _t = useTranslations("aiAct")`, never
 * used — and was in hard-wired German with truncated
 * umlauts ("Qualitatsmanagementsystem", "Konformitatsbewertung",
 * "Nachstes Audit", "erfullt").
 */

interface ProviderQms {
  id: string;
  ai_system_id: string;
  ai_system_code: string | null;
  ai_system_name: string | null;
  risk_management_procedure: boolean;
  data_governance_procedure: boolean;
  technical_documentation_procedure: boolean;
  record_keeping_procedure: boolean;
  transparency_procedure: boolean;
  human_oversight_procedure: boolean;
  accuracy_procedure: boolean;
  cybersecurity_procedure: boolean;
  conformity_procedure: boolean;
  post_market_procedure: boolean;
  overall_maturity: number;
  next_audit_date: string | null;
  created_at: string;
}

const QMS_PROCEDURES: { key: string }[] = [
  { key: "risk_management_procedure" },
  { key: "data_governance_procedure" },
  { key: "technical_documentation_procedure" },
  { key: "record_keeping_procedure" },
  { key: "transparency_procedure" },
  { key: "human_oversight_procedure" },
  { key: "accuracy_procedure" },
  { key: "cybersecurity_procedure" },
  { key: "conformity_procedure" },
  { key: "post_market_procedure" },
];

const MATURITY_COLORS: Record<number, string> = {
  0: "bg-red-100 text-red-900",
  1: "bg-red-100 text-red-900",
  2: "bg-orange-100 text-orange-900",
  3: "bg-yellow-100 text-yellow-900",
  4: "bg-green-100 text-green-900",
  5: "bg-green-200 text-green-900",
};

function QmsPageInner() {
  const t = useTranslations("aiAct");
  const tCommon = useTranslations("common");
  const { formatDate } = useDateFormat();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<Record<string, boolean | string | number>>({
    ai_system_id: "",
    risk_management_procedure: false,
    data_governance_procedure: false,
    technical_documentation_procedure: false,
    record_keeping_procedure: false,
    transparency_procedure: false,
    human_oversight_procedure: false,
    accuracy_procedure: false,
    cybersecurity_procedure: false,
    conformity_procedure: false,
    post_market_procedure: false,
    overall_maturity: 0,
    next_audit_date: "",
  });

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const {
    data: rows = [],
    isPending: loading,
    refetch,
  } = useQuery<ProviderQms[]>({
    queryKey: ["ai-act", "qms"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/qms?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as ProviderQms[];
    },
  });
  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleSubmit = async () => {
    const payload = withoutEmptyValues(form);
    const res = await fetch("/api/v1/ai-act/qms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setDialogOpen(false);
      void fetchData();
    }
  };

  const countChecked = (qms: ProviderQms) =>
    QMS_PROCEDURES.filter(
      (p) => (qms as unknown as Record<string, boolean>)[p.key],
    ).length;

  if (loading)
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("qms.title")}</h1>
          <p className="text-muted-foreground">{t("qms.description")}</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              {t("qms.create")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("qms.checklist")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <AiSystemPicker
                value={form.ai_system_id as string}
                onChange={(id) => setForm({ ...form, ai_system_id: id })}
              />
              {QMS_PROCEDURES.map((p) => (
                <div key={p.key} className="flex items-center gap-2">
                  <Switch
                    checked={form[p.key] as boolean}
                    onCheckedChange={(v) => setForm({ ...form, [p.key]: v })}
                  />
                  <Label className="text-sm">
                    {t(`qms.procedure.${p.key}`)}
                  </Label>
                </div>
              ))}
              <div>
                <Label>{t("qms.maturityLabel")}</Label>
                <Select
                  value={String(form.overall_maturity)}
                  onValueChange={(v) =>
                    setForm({ ...form, overall_maturity: Number(v) })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("qms.nextAudit")}</Label>
                <Input
                  type="date"
                  value={form.next_audit_date as string}
                  onChange={(e) =>
                    setForm({ ...form, next_audit_date: e.target.value })
                  }
                />
              </div>
              <Button
                className="w-full"
                onClick={handleSubmit}
                disabled={!form.ai_system_id}
              >
                {tCommon("actions.save")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <div className="space-y-2">
        {rows.map((qms) => (
          <Card key={qms.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {t("qms.systemLine", {
                    code: qms.ai_system_code ?? "—",
                    name: qms.ai_system_name ?? qms.ai_system_id,
                  })}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("qms.proceduresMet", {
                    done: countChecked(qms),
                    total: QMS_PROCEDURES.length,
                  })}
                  {qms.next_audit_date &&
                    t("qms.nextAuditSuffix", {
                      value: formatDate(qms.next_audit_date),
                    })}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge className={MATURITY_COLORS[qms.overall_maturity] ?? ""}>
                  {t("qms.maturity", { level: qms.overall_maturity })}
                </Badge>
                {countChecked(qms) === 10 ? (
                  <CheckCircle className="h-5 w-5 text-green-600" />
                ) : (
                  <XCircle className="h-5 w-5 text-orange-500" />
                )}
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("qms.empty")}
          </p>
        )}
      </div>
    </div>
  );
}

export default function QmsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <QmsPageInner />
    </ModuleGate>
  );
}
