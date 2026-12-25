"use client";

import { useSyncExternalStore } from "react";

/**
 * [ARCTOS-FULL-2026-08-31 / Wave 7b · OP-080]
 *
 * "Is this component already running in the browser?" — without state and
 * without an effect.
 *
 * Until Wave 7b the same pattern stood for this in several places:
 *
 *   const [mounted, setMounted] = useState(false);
 *   useEffect(() => setMounted(true), []);
 *   if (!mounted) return null;
 *
 * That is `react-hooks/set-state-in-effect` in its purest form: state that
 * is set synchronously on mount and thereby inevitably triggers a second
 * render pass. It is needed because the server knows a different value
 * than the browser (theme, locale, browser storage) and React would
 * otherwise report a mismatch during hydration.
 *
 * That is exactly what `useSyncExternalStore` with its own server snapshot
 * is for: during hydration React takes `getServerSnapshot()` (here `false`)
 * and switches to `getSnapshot()` (here `true`) immediately afterwards. The
 * result is the same as with the `mounted` guard, but without a state field,
 * without an effect and without a subscription ever having to fire — the
 * value cannot change after hydration, which is why `subscribe` is a
 * subscription that never notifies.
 */
const subscribeNever = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribeNever, clientSnapshot, serverSnapshot);
}
