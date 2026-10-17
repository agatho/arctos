"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

export default function RegisterPage() {
  const t = useTranslations("registration");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    // The endpoint answers 202 for every outcome, and a network or server
    // failure is swallowed here as well. Branching on the response would
    // rebuild, in the browser, the enumeration oracle the endpoint avoids.
    await fetch("/api/v1/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: form.get("fullName"),
        email: form.get("email"),
        company: form.get("company"),
        note: form.get("note") || undefined,
      }),
    }).catch(() => undefined);
    setBusy(false);
    setDone(true);
  }

  if (done) {
    return (
      <main className="mx-auto max-w-md p-8">
        <h1 className="mb-4 text-2xl font-semibold">{t("title")}</h1>
        <p className="mb-4 text-sm text-gray-600">{t("acknowledged")}</p>
        <Link href="/login" className="text-sm text-blue-600 hover:underline">
          {t("backToLogin")}
        </Link>
      </main>
    );
  }

  const field = "mt-1 w-full rounded border p-2";
  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-2 text-2xl font-semibold">{t("title")}</h1>
      <p className="mb-6 text-sm text-gray-600">{t("intro")}</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="fullName" className="block text-sm font-medium">
            {t("fullName")}
          </label>
          <input
            id="fullName"
            name="fullName"
            className={field}
            autoComplete="name"
            maxLength={200}
            required
          />
        </div>
        <div>
          <label htmlFor="email" className="block text-sm font-medium">
            {t("email")}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            className={field}
            autoComplete="email"
            maxLength={320}
            required
          />
        </div>
        <div>
          <label htmlFor="company" className="block text-sm font-medium">
            {t("company")}
          </label>
          <input
            id="company"
            name="company"
            className={field}
            autoComplete="organization"
            maxLength={200}
            required
          />
        </div>
        <div>
          <label htmlFor="note" className="block text-sm font-medium">
            {t("note")}
          </label>
          <textarea
            id="note"
            name="note"
            className={field}
            rows={3}
            maxLength={2000}
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-black p-2 text-white disabled:opacity-50"
        >
          {busy ? t("submitting") : t("submit")}
        </button>
      </form>
    </main>
  );
}
