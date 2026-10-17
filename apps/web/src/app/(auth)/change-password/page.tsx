"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { useTranslations } from "next-intl";
import { MIN_PASSWORD_LENGTH } from "@grc/shared";

// Reached by the edge rotation gate while `must_change_password` is set, and
// by anyone who wants to rotate voluntarily. On success the server has bumped
// sessions_valid_from, so this session is already dead: sign out and log in
// again rather than keep a token every request will refuse.
export default function ChangePasswordPage() {
  const t = useTranslations("identity.changePassword");
  const [current, setCurrent] = useState("");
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
    if (password === current) {
      setError(t("unchanged"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentPassword: current,
          newPassword: password,
        }),
      });
      if (res.ok) {
        await signOut({ callbackUrl: "/login?changed=1" });
        return;
      }
      setError(
        res.status === 403
          ? t("wrongCurrent")
          : res.status === 422
            ? t("rejected")
            : t("failed"),
      );
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-2 text-2xl font-semibold">{t("title")}</h1>
      <p className="mb-6 text-sm text-gray-600">{t("intro")}</p>
      <form onSubmit={submit} className="space-y-4">
        <input
          className="w-full rounded border p-2"
          type="password"
          aria-label={t("current")}
          placeholder={t("current")}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          required
        />
        <input
          className="w-full rounded border p-2"
          type="password"
          aria-label={t("new", { min: MIN_PASSWORD_LENGTH })}
          placeholder={t("new", { min: MIN_PASSWORD_LENGTH })}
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
