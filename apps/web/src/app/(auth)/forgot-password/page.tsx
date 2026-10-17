"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

export default function ForgotPasswordPage() {
  const t = useTranslations("identity.forgotPassword");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await fetch("/api/v1/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => undefined);
    // Shown unconditionally. Branching on the response here would rebuild
    // the account oracle the endpoint is shaped to avoid.
    setBusy(false);
    setDone(true);
  }

  if (done) {
    return (
      <main className="mx-auto max-w-md p-8">
        <h1 className="mb-4 text-2xl font-semibold">{t("doneTitle")}</h1>
        <p className="mb-4 text-sm text-gray-600">{t("doneBody")}</p>
        <Link href="/login" className="text-sm text-blue-600 hover:underline">
          {t("backToLogin")}
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-6 text-2xl font-semibold">{t("title")}</h1>
      <form onSubmit={submit} className="space-y-4">
        <input
          className="w-full rounded border p-2"
          type="email"
          aria-label={t("email")}
          placeholder={t("email")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-black p-2 text-white disabled:opacity-50"
        >
          {busy ? t("sending") : t("submit")}
        </button>
      </form>
    </main>
  );
}
