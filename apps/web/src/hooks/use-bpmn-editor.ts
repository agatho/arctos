"use client";

import { useState, useRef, useCallback } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { BpmnEditorRef } from "@/components/bpmn/bpmn-editor";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface UseBpmnEditorOptions {
  processId: string;
  /** Called after a successful save — typically used to refresh process data */
  onSaved?: () => void;
}

interface UseBpmnEditorReturn {
  /** Ref to attach to the BpmnEditor component */
  editorRef: React.RefObject<BpmnEditorRef | null>;
  /** Whether the diagram has unsaved changes */
  hasChanges: boolean;
  /** Whether a save is in progress */
  saving: boolean;
  /** Mark the editor as having unsaved changes */
  markChanged: () => void;
  /** Save current XML as a new version */
  save: (changeSummary?: string) => Promise<void>;
  /** Export BPMN XML to a file download */
  exportXml: () => Promise<void>;
  /** Export SVG to a file download */
  exportSvg: () => Promise<void>;
  /** Export PNG to a file download (converts SVG to PNG via canvas) */
  exportPng: () => Promise<void>;
  /** Undo the last action */
  undo: () => void;
  /** Redo the last undone action */
  redo: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function svgToPng(svgContent: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const svgBlob = new Blob([svgContent], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement("canvas");
      // Use 2x scale for crisp export
      const scale = 2;
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas 2D context not available"));
        return;
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);

      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to create PNG blob"));
      }, "image/png");
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load SVG image for PNG conversion"));
    };

    img.src = url;
  });
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useBpmnEditor({
  processId,
  onSaved,
}: UseBpmnEditorOptions): UseBpmnEditorReturn {
  const t = useTranslations("process");
  const apiErrorMessage = useApiErrorMessage();
  const editorRef = useRef<BpmnEditorRef | null>(null);
  const [hasChanges, setHasChanges] = useState(false);
  const [saving, setSaving] = useState(false);

  const markChanged = useCallback(() => {
    setHasChanges(true);
  }, []);

  const save = useCallback(
    async (changeSummary?: string) => {
      if (!editorRef.current) return;

      setSaving(true);
      try {
        const xml = await editorRef.current.saveXml();
        if (!xml) {
          toast.error(t("editor.exportXmlError"));
          return;
        }

        const res = await fetch(`/api/v1/processes/${processId}/versions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bpmnXml: xml,
            changeSummary: changeSummary?.trim() || undefined,
          }),
        });

        if (!res.ok) throw await apiErrorFromResponse(res);

        setHasChanges(false);
        toast.success(t("editor.versionSaved"));
        onSaved?.();
      } catch (err) {
        toast.error(apiErrorMessage(err, t("editor.saveVersionError")));
      } finally {
        setSaving(false);
      }
    },
    [processId, onSaved, t, apiErrorMessage],
  );

  const exportXml = useCallback(async () => {
    if (!editorRef.current) return;
    try {
      const xml = await editorRef.current.saveXml();
      downloadFile(xml, `process-${processId}.bpmn`, "application/xml");
    } catch {
      toast.error(t("editor.exportXmlError"));
    }
  }, [processId, t]);

  const exportSvg = useCallback(async () => {
    if (!editorRef.current) return;
    try {
      const svg = await editorRef.current.saveSvg();
      downloadFile(svg, `process-${processId}.svg`, "image/svg+xml");
    } catch {
      toast.error(t("editor.exportSvgError"));
    }
  }, [processId, t]);

  const exportPng = useCallback(async () => {
    if (!editorRef.current) return;
    try {
      const svg = await editorRef.current.saveSvg();
      const blob = await svgToPng(svg);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `process-${processId}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("editor.exportPngError"));
    }
  }, [processId, t]);

  const undo = useCallback(() => {
    editorRef.current?.undo();
  }, []);

  const redo = useCallback(() => {
    editorRef.current?.redo();
  }, []);

  return {
    editorRef,
    hasChanges,
    saving,
    markChanged,
    save,
    exportXml,
    exportSvg,
    exportPng,
    undo,
    redo,
  };
}
