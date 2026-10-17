"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type State = "pending" | "done" | "invalid";

export default function VerifyEmailPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const t = useTranslations("registration");
  const [state, setState] = useState<State>("pending");

  // React runs effects twice in development's strict mode, and a mail client
  // may open the link more than once. The token is single-use, so a second
  // POST would answer 410 and overwrite a success with an error message for
  // someone whose address WAS verified. One attempt per mount, guarded.
  //
  // The params promise is awaited inside the effect rather than unwrapped
  // with `use()`: a parent that re-renders with a fresh promise would
  // otherwise suspend this page again and again.
  const posted = useRef(false);

  useEffect(() => {
    if (posted.current) return;
    posted.current = true;
    void (async () => {
      try {
        const { token } = await params;
        const res = await fetch("/api/v1/auth/verify-email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        });
        setState(res.ok ? "done" : "invalid");
      } catch {
        setState("invalid");
      }
    })();
  }, [params]);

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-4 text-2xl font-semibold">{t("verifyTitle")}</h1>
      {state === "pending" && <p>{t("verifyPending")}</p>}
      {state === "done" && <p>{t("verifyDone")}</p>}
      {state === "invalid" && <p>{t("verifyInvalid")}</p>}
    </main>
  );
}
