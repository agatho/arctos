"use client";

// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmn.toolbar` now.

// [ARCTOS-FULL-2026-08-31 / WP12 · S14-12] lucide-react exports an icon
// literally called `Image`; jsx-a11y's alt-text rule treats every <Image> as
// an <img> and demanded an alt prop on a decorative SVG icon. Aliased so the
// rule stays on for real images.
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Save,
  Download,
  Undo2,
  Redo2,
  Check,
  Loader2,
  FileCode,
  Image as ImageIcon,
  FileImage,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@grc/ui";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface BpmnToolbarProps {
  /** Current version number */
  version: number;
  /** Whether there are unsaved changes in the editor */
  hasChanges: boolean;
  /** Whether the editor is in read-only mode */
  readOnly: boolean;
  /** Whether save is currently in progress */
  saving: boolean;
  /** Save callback */
  onSave: () => void;
  /** Export BPMN XML callback */
  onExportXml: () => void;
  /** Export SVG callback */
  onExportSvg: () => void;
  /** Export PNG callback */
  onExportPng: () => void;
  /** Undo callback */
  onUndo: () => void;
  /** Redo callback */
  onRedo: () => void;
  /** Whether undo is possible */
  canUndo?: boolean;
  /** Whether redo is possible */
  canRedo?: boolean;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function BpmnToolbar({
  version,
  hasChanges,
  readOnly,
  saving,
  onSave,
  onExportXml,
  onExportSvg,
  onExportPng,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: BpmnToolbarProps) {
  const t = useTranslations("bpmn.toolbar");
  // Show "Saved" indicator for 2 seconds after save completes
  //
  // [Wave 7b · OP-080, shape D] An effect used to detect the TRANSITION
  // `saving` true → false and called `setShowSaved(true)` synchronously in the
  // effect body (`react-hooks/set-state-in-effect`). Neither a fetch nor a
  // form reset; `@tanstack/react-query` is not the answer here.
  //
  // The answer is the one React itself gives for "adjust state when a prop
  // has changed": the adjustment belongs in RENDER, not in an effect. React
  // notices the state change during render, discards the output it started
  // and re-renders immediately — without touching the screen in between and
  // without a second commit.
  //
  // The old body also had a silent quirk: `setPrevSaving` was ONLY in the
  // "else" branch, so `prevSaving` stayed true forever after the first save.
  // It was not visible — the condition happened to keep producing the right
  // result — but the flag lied about its own name. It is now updated on every
  // transition.
  //
  // `savedNonce` is needed so that two saves in quick succession restart the
  // two seconds: `showSaved` is already true then, so it does not change, and
  // without this counter the timer effect would not run again.
  const [showSaved, setShowSaved] = useState(false);
  const [prevSaving, setPrevSaving] = useState(saving);
  const [savedNonce, setSavedNonce] = useState(0);

  if (prevSaving !== saving) {
    setPrevSaving(saving);
    if (prevSaving && !saving) {
      setShowSaved(true);
      setSavedNonce((n) => n + 1);
    }
  }

  useEffect(() => {
    if (!showSaved) return;
    const timer = setTimeout(() => setShowSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [showSaved, savedNonce]);

  const saveLabel = saving ? t("saving") : showSaved ? t("saved") : t("save");

  const SaveIcon = saving ? Loader2 : showSaved ? Check : Save;

  return (
    <div className="flex items-center justify-between rounded-t-lg border border-gray-200 bg-gray-50/80 px-4 py-2 h-12">
      {/* Left section: actions */}
      <div className="flex items-center gap-2">
        {!readOnly && (
          <>
            <Button
              size="sm"
              onClick={onSave}
              disabled={!hasChanges || saving}
              className={cn(showSaved && "bg-green-600 hover:bg-green-700")}
            >
              <SaveIcon size={14} className={cn(saving && "animate-spin")} />
              {saveLabel}
            </Button>

            <div className="h-5 w-px bg-gray-300" />
          </>
        )}

        {/* Export dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <Download size={14} />
              {t("export")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={onExportXml}>
              <FileCode size={14} />
              BPMN XML
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onExportSvg}>
              <ImageIcon size={14} />
              SVG
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onExportPng}>
              <FileImage size={14} />
              PNG
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {!readOnly && (
          <>
            <div className="h-5 w-px bg-gray-300" />

            <Button
              variant="ghost"
              size="sm"
              onClick={onUndo}
              disabled={!canUndo}
              title={t("undo")}
            >
              <Undo2 size={14} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onRedo}
              disabled={!canRedo}
              title={t("redo")}
            >
              <Redo2 size={14} />
            </Button>
          </>
        )}
      </div>

      {/* Right section: indicators */}
      <div className="flex items-center gap-3 text-sm">
        <span className="text-gray-500">v{version}</span>

        {hasChanges && !readOnly && (
          <span className="text-orange-600 font-medium">
            {t("unsavedChanges")}
          </span>
        )}

        {readOnly && (
          <span className="bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded text-xs font-medium">
            {t("readOnly")}
          </span>
        )}
      </div>
    </div>
  );
}
