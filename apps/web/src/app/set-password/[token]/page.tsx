"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MIN_PASSWORD_LENGTH } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

// This page never calls the API on load. The token is single-use and mail
// clients prefetch links; only the explicit form submit consumes it.
export default function SetPasswordPage() {
  const t = useTranslations("identity.setPassword");
  const apiErrorMessage = useApiErrorMessage();
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [name, setName] = useState("");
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
      const res = await fetch("/api/v1/auth/set-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: params.token, name, password }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { passwordSet?: boolean };
      };
      if (res.ok) {
        // The address already had an account, so its existing password was
        // kept — the invitation proves control of the mailbox, not of the
        // account. Sending them to the login with "your password is set"
        // would send them to a login they cannot complete (OP-285).
        // `!== true`, not `=== false`. An absent or malformed field must
        // take the conservative branch: telling someone to use their previous
        // password when a new one WAS set costs them one confused login,
        // while telling them a password works when it does not strands them
        // with no way to find out why.
        router.push(
          payload.data?.passwordSet !== true
            ? "/login?joined=1"
            : "/login?set=1",
        );
        return;
      }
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
          aria-label={t("name")}
          placeholder={t("name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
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
