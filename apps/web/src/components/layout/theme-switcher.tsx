"use client";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Sun, Moon, Eye, LayoutGrid, Sparkles } from "lucide-react";
import { useIsHydrated } from "@/hooks/use-hydrated";
import { useLayout } from "@/hooks/use-layout-preference";

const themes = [
  { key: "arctic", label: "Arctic", labelDe: "Arktis", icon: Sun },
  { key: "dark", label: "Obsidian", labelDe: "Obsidian", icon: Moon },
  { key: "high-contrast", label: "Polar", labelDe: "Polar", icon: Eye },
];

// [OP-502] Theme names above are product names and stay as they are; the
// layout options are plain words and come from the catalogue.
const layoutOptions = [
  { key: "classic" as const, icon: LayoutGrid },
  { key: "modern" as const, icon: Sparkles },
];

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const { layout, setLayout } = useLayout();
  const t = useTranslations("profile");
  // [Wave 7b · OP-080] This is where the `mounted` guard stood
  //   const [mounted, setMounted] = useState(false);
  //   useEffect(() => setMounted(true), []);
  // — one occurrence of `react-hooks/set-state-in-effect`, and neither a
  // fetch nor a form reset: the guard stops the server from drawing a theme
  // it cannot know. That is exactly what `useSyncExternalStore` with its own
  // server snapshot is for; see `hooks/use-hydrated.ts`.
  const hydrated = useIsHydrated();
  if (!hydrated) return null;

  return (
    <div className="px-1 py-1">
      <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-400">
        {t("appearance.theme")}
      </p>
      {themes.map((th) => {
        const Icon = th.icon;
        const isActive = theme === th.key;
        return (
          <button
            key={th.key}
            onClick={() => setTheme(th.key)}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
              isActive
                ? "bg-blue-50 text-blue-700 font-medium"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Icon className="h-4 w-4" />
            {th.label}
          </button>
        );
      })}

      <div className="mx-2 my-2 border-t border-gray-100" />

      <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-gray-400">
        {t("appearance.layout")}
      </p>
      {layoutOptions.map((opt) => {
        const Icon = opt.icon;
        const isActive = layout === opt.key;
        return (
          <button
            key={opt.key}
            onClick={() => setLayout(opt.key)}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
              isActive
                ? "bg-blue-50 text-blue-700 font-medium"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Icon className="h-4 w-4" />
            {opt.key === "classic"
              ? t("appearance.classic")
              : t("appearance.modern")}
          </button>
        );
      })}
    </div>
  );
}
