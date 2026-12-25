"use client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

type LayoutMode = "classic" | "modern";

const LayoutContext = createContext<{
  layout: LayoutMode;
  setLayout: (l: LayoutMode) => void;
}>({ layout: "modern", setLayout: () => {} });

// ---------------------------------------------------------------------------
// Browser storage as an EXTERNAL STORE
//
// [Wave 7b · OP-080, Shape C] This said:
//
//   const [layout, setLayout] = useState<LayoutMode>("modern");
//   useEffect(() => {
//     const saved = localStorage.getItem("arctos-layout") as LayoutMode | null;
//     if (saved) setLayout(saved);
//   }, []);
//
// That is `react-hooks/set-state-in-effect`, and it is NOT the shape the old
// register rationale meant: nothing is fetched, so `@tanstack/react-query`
// solves nothing here. The path React provides for a value that lives
// outside React and that the server sees differently from the browser is
// `useSyncExternalStore` with its own server snapshot.
//
// Three things that were wrong before become right along the way:
//
//  1. `localStorage.getItem(...) as LayoutMode` was a CLAIM. If anything
//     other than "classic" or "modern" was stored there — an older version,
//     a foreign script, a half-written string — exactly that became the
//     layout name, and neither of the two views matched. Now it is checked.
//  2. Accessing `localStorage` can THROW (Safari in private mode, blocked
//     third-party storage). Before, that would have aborted the effect and
//     with it the provider's setup; now it falls back to the default value.
//  3. Two tabs of the same session did not stay in step. The `storage`
//     event fires only in the OTHER tabs, which is why it belongs to the
//     subscription; the switch in the own tab notifies by itself.
// ---------------------------------------------------------------------------

const STORAGE_KEY = "arctos-layout";
const DEFAULT_LAYOUT: LayoutMode = "modern";

const listeners = new Set<() => void>();

function isLayoutMode(v: string | null): v is LayoutMode {
  return v === "classic" || v === "modern";
}

function getLayoutSnapshot(): LayoutMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isLayoutMode(raw) ? raw : DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

// The server does not know browser storage. React takes this value during
// hydration and switches to the snapshot above immediately afterwards —
// the same sequence as with the old effect, but without a state field and
// without a hydration mismatch.
function getLayoutServerSnapshot(): LayoutMode {
  return DEFAULT_LAYOUT;
}

function subscribeLayout(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function writeLayout(l: LayoutMode) {
  try {
    localStorage.setItem(STORAGE_KEY, l);
  } catch {
    // Storage full or blocked — the choice then applies only to this view.
  }
  for (const listener of listeners) listener();
}

export function LayoutProvider({ children }: { children: React.ReactNode }) {
  const layout = useSyncExternalStore(
    subscribeLayout,
    getLayoutSnapshot,
    getLayoutServerSnapshot,
  );

  const setLayout = useCallback((l: LayoutMode) => writeLayout(l), []);

  // The context value used to be an object rebuilt on EVERY render; every
  // consumer then re-renders too, even if the layout has not changed.
  const value = useMemo(() => ({ layout, setLayout }), [layout, setLayout]);

  return (
    <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>
  );
}

export function useLayout() {
  return useContext(LayoutContext);
}
