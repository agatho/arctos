// [OP-475] Action endpoints (accept, duplicate, …) that the UI calls with an
// empty POST but that also take optional fields. `await req.json()` throws on
// an empty body; this reads the body as text and treats "nothing sent" as an
// empty object. Malformed JSON stays an error the caller turns into 422.

type OptionalJsonResult =
  { ok: true; value: unknown } | { ok: false; error: string };

export async function readOptionalJson(
  req: Request,
): Promise<OptionalJsonResult> {
  const text = await req.text();
  if (text.trim().length === 0) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: "Request body is not valid JSON" };
  }
}
