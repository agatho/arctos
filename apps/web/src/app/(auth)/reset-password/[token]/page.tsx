"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MIN_PASSWORD_LENGTH } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

// This page never calls the API on load. The token is single-use and mail
// clients prefetch links; only the explicit form submit consumes it.
export default function ResetPasswordPage() {
  const t = useTranslations("identity.resetPassword");
  const apiErrorMessage = useApiErrorMessage();
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t("mismatch"));
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t("tooShort", { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: params.token, password }),
      });
      if (res.ok) {
        router.push("/login?reset=1");
        return;
      }
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(
        apiErrorMessage(apiErrorFromBody(res.status, payload), t("failed")),
      );
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-6 text-2xl font-semibold">{t("title")}</h1>
      <form onSubmit={submit} className="space-y-4">
        <input
          className="w-full rounded border p-2"
          type="password"
          aria-label={t("password", { min: MIN_PASSWORD_LENGTH })}
          placeholder={t("password", { min: MIN_PASSWORD_LENGTH })}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />
        <input
          className="w-full rounded border p-2"
          type="password"
          aria-label={t("confirm")}
          placeholder={t("confirm")}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-black p-2 text-white disabled:opacity-50"
        >
          {busy ? t("saving") : t("submit")}
        </button>
      </form>
    </main>
  );
}
