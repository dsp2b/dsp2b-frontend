import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { FileTextIcon, RotateCcwIcon, UploadIcon } from "lucide-react";
import { cn } from "cn";

import { Cover } from "~/components/Cover";
import { Button } from "~/components/ui/button";
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { MAX_CODE_BYTES } from "~/utils/blueprint-input";
import { formatCount } from "~/utils/card-summary";
import type { CoverBuilding, CoverSource } from "~/utils/cover";
import type { BlueprintArea } from "~/utils/detect";
import { useLocale } from "~/utils/i18n";
import type { PublishPhase } from "~/utils/publish-state";

// 超过 50 KB 的蓝图代码不再整段塞进 textarea DOM，避免几 MB 文本造成输入卡死
const LARGE_CODE_THRESHOLD = 50_000;

export type CodeSectionProps = {
  isEdit: boolean;
  phase: PublishPhase;
  code: string;
  codeEditing: boolean;
  hasStoredCode: boolean;
  codeMatchesStored: boolean;
  parseError: string | null;
  fieldError?: string;
  buildings: readonly CoverBuilding[];
  area: BlueprintArea | null;
  coverSources: readonly CoverSource[];
  title: string;
  onCodeChange: (code: string) => void;
  onOpenEditor: () => void;
  onCancelEditor: () => void;
  onRestoreOriginalCode: () => void;
};

export function CodeSection({
  isEdit,
  phase,
  code,
  codeEditing,
  hasStoredCode,
  codeMatchesStored,
  parseError,
  fieldError,
  buildings,
  area,
  coverSources,
  title,
  onCodeChange,
  onOpenEditor,
  onCancelEditor,
  onRestoreOriginalCode,
}: CodeSectionProps) {
  const { t } = useTranslation("publish");
  const locale = useLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  // 刚点“更换代码”时给一个空输入框：直接粘贴就是整段替换，不会接在旧代码中间
  const [replacing, setReplacing] = useState(false);
  const changeCode = (next: string) => {
    setReplacing(false);
    onCodeChange(next);
  };

  const errorMessage = fileError || parseError || fieldError || null;
  const isLargeCode = !replacing && code.length > LARGE_CODE_THRESHOLD;
  const totalBuildings = buildings.reduce((sum, b) => sum + b.count, 0);

  const summaryText = (() => {
    const bCount = formatCount(totalBuildings, locale);
    if (area && area.count > 1) {
      return t("code_summary_multi", { buildings: bCount, count: area.count });
    }
    if (area && area.width > 0 && area.height > 0) {
      return t("code_summary_single", {
        buildings: bCount,
        width: area.width,
        height: area.height,
      });
    }
    if (totalBuildings > 0) {
      return t("code_summary_buildings", { buildings: bCount });
    }
    return null;
  })();

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_CODE_BYTES) {
      setFileError(t("file_too_large"));
      return;
    }
    try {
      const text = await file.text();
      changeCode(text);
    } catch {
      setFileError(t("file_read_failed"));
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData("text");
    if (pasted && pasted.length > LARGE_CODE_THRESHOLD) {
      // 几 MB 的代码不经由原生 textarea 布局，直接入状态触发识别
      e.preventDefault();
      setFileError(null);
      changeCode(pasted);
    }
  };

  const hasFiles = (e: DragEvent) =>
    Array.from(e.dataTransfer.types).includes("Files");

  // 识别完成且不在编辑代码态：折叠成紧凑摘要条
  if (!codeEditing && phase === "ready") {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-sm leading-none font-medium text-foreground">
          {t("code_label")}
        </span>
        <div
          data-slot="code-summary"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3"
        >
          <div className="w-20 shrink-0 overflow-hidden rounded-md ring-1 ring-border/60">
            <Cover sources={coverSources} title={title} size="thumb" decorative />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-foreground">
              {isEdit && codeMatchesStored
                ? t("code_stored")
                : t("code_recognised")}
            </div>
            {summaryText && (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {summaryText}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {hasStoredCode && !codeMatchesStored && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onRestoreOriginalCode}
              >
                <RotateCcwIcon data-icon="inline-start" />
                {t("code_restore_original")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setReplacing(true);
                onOpenEditor();
              }}
            >
              {t("code_replace")}
            </Button>
          </div>
        </div>
        {fieldError && (
          <p role="alert" className="text-sm text-destructive">
            {fieldError}
          </p>
        )}
      </div>
    );
  }

  return (
    <Field invalid={Boolean(errorMessage)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor="blueprint-code">{t("code_label")}</FieldLabel>
        <div className="flex items-center gap-2">
          {hasStoredCode && !codeMatchesStored && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRestoreOriginalCode}
            >
              <RotateCcwIcon data-icon="inline-start" />
              {t("code_restore_original")}
            </Button>
          )}
          {phase === "ready" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setReplacing(false);
                onCancelEditor();
              }}
            >
              {t("code_cancel_replace")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon data-icon="inline-start" />
            {t("code_pick_file")}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,text/plain"
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div
        className={cn(
          "relative rounded-lg transition-shadow",
          dragging && "ring-2 ring-primary"
        )}
        onDragEnter={(e) => {
          if (hasFiles(e)) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragOver={(e) => {
          if (hasFiles(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) {
            void handleFile(file);
          }
        }}
      >
        {isLargeCode ? (
          <div
            id="blueprint-code"
            tabIndex={-1}
            className="flex min-h-24 items-center justify-between gap-3 rounded-lg border border-input bg-card px-3 py-3 text-sm"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <FileTextIcon
                className="size-5 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  {t("code_large_loaded", {
                    size: (code.length / (1024 * 1024)).toFixed(2),
                  })}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {code.slice(0, 80)}…
                </div>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setFileError(null);
                changeCode("");
              }}
            >
              {t("code_clear")}
            </Button>
          </div>
        ) : (
          <FieldControl
            render={
              <Textarea
                id="blueprint-code"
                value={replacing ? "" : code}
                autoFocus={replacing}
                onChange={(e) => {
                  setFileError(null);
                  changeCode(e.target.value);
                }}
                onPaste={handlePaste}
                placeholder={t("code_placeholder")}
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                aria-invalid={Boolean(errorMessage) || undefined}
                className="h-28 resize-y font-mono text-xs [field-sizing:fixed]"
              />
            }
          />
        )}

        {dragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-accent/90 text-sm font-medium text-accent-foreground">
            {t("code_drop_hint")}
          </div>
        )}
      </div>

      {phase === "parsing" ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Spinner aria-hidden="true" className="size-4" />
          {t("code_recognising")}
        </p>
      ) : errorMessage ? (
        <FieldError match>{errorMessage}</FieldError>
      ) : (
        <FieldDescription>{t("code_hint")}</FieldDescription>
      )}
    </Field>
  );
}
