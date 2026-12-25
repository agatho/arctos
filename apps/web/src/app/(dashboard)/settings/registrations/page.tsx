"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

interface Row {
  id: string;
  status: string;
  email: string;
  fullName: string;
  company: string;
  note: string | null;
  createdAt: string;
  rejectReason: string | null;
}

/**
 * Written out rather than looked up through a `Record<string, string>` of key
 * names: a computed `t(STATUS_KEY[row.status])` is invisible to
 * `scripts/audit-i18n-usage.mjs`, which counted all five labels as catalogue
 * messages no call site reaches and pushed the unused-key ratchet over its
 * budget. A switch costs five lines and keeps the keys statically reachable,
 * which is also what makes a missing translation show up in that audit instead
 * of at runtime.
 */
function statusLabel(
  status: string,
  t: ReturnType<typeof useTranslations<"registration">>,
): string {
  switch (status) {
    case "pending_verification":
      return t("statusPendingVerification");
    case "verified":
      return t("statusVerified");
    case "approved":
      return t("statusApproved");
    case "rejected":
      return t("statusRejected");
    case "expired":
      return t("statusExpired");
    default:
      return status;
  }
}

function RegistrationsPageContent() {
  const t = useTranslations("registration");
  const { formatDate } = useDateFormat();
  const [rows, setRows] = useState<Row[] | null>(null);

  // Bumped after every decision. The effect below is the only place that
  // fetches the queue, so a decision re-reads it by changing this value
  // instead of by calling a hoisted loader — `react-hooks/set-state-in-effect`
  // rejects a `useCallback` loader invoked from an effect body, and the shape
  // used here is the one the other settings pages already use.
  const [reloadToken, setReloadToken] = useState(0);
  const [rowsStale, setRowsStale] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const res = await fetch("/api/v1/registrations").catch(() => null);
      if (cancelled) return;
      if (!res || !res.ok) {
        setRows([]);
        setRowsStale(false);
        return;
      }
      const body = (await res.json()) as { data: Row[] };
      if (cancelled) return;
      setRows(body.data);
      setRowsStale(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  async function act(id: string, action: "approve" | "reject" | "resend") {
    const init: RequestInit = { method: "POST" };
    if (action === "reject") {
      const reason = window.prompt(t("rejectReason")) ?? "";
      init.headers = { "content-type": "application/json" };
      init.body = JSON.stringify({ reason });
    }
    setRowsStale(true);
    await fetch(`/api/v1/registrations/${id}/${action}`, init);
    setReloadToken((n) => n + 1);
  }

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">{t("queueTitle")}</h1>
      {rows !== null && rows.length === 0 && <p>{t("queueEmpty")}</p>}
      {rows !== null && rows.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 font-medium">{t("fullName")}</th>
              <th className="py-2 font-medium">{t("company")}</th>
              <th className="py-2 font-medium">{t("queueStatus")}</th>
              <th className="py-2 font-medium">{t("queueCreated")}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="py-2">
                  <div className="font-medium">{row.fullName}</div>
                  <div className="text-muted-foreground">{row.email}</div>
                </td>
                <td className="py-2">{row.company}</td>
                <td className="py-2">{statusLabel(row.status, t)}</td>
                <td className="py-2">{formatDate(row.createdAt)}</td>
                <td className="py-2 text-right">
                  {row.status === "verified" && (
                    <>
                      <button
                        type="button"
                        disabled={rowsStale}
                        onClick={() => void act(row.id, "approve")}
                        className="mr-2 rounded bg-primary px-3 py-1 text-primary-foreground"
                      >
                        {t("approve")}
                      </button>
                      <button
                        type="button"
                        disabled={rowsStale}
                        onClick={() => void act(row.id, "reject")}
                        className="rounded border px-3 py-1"
                      >
                        {t("reject")}
                      </button>
                    </>
                  )}
                  {row.status === "approved" && (
                    <button
                      type="button"
                      disabled={rowsStale}
                      onClick={() => void act(row.id, "resend")}
                      className="rounded border px-3 py-1"
                    >
                      {t("resend")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function RegistrationsPage() {
  return (
    <>
      <ModuleTabNav />
      <RegistrationsPageContent />
    </>
  );
}
