import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyIcon, DownloadIcon } from "lucide-react";

import {
  downloadBlueprintFile,
  notify,
  retryCopyBlueprintCode,
} from "~/components/BlueprintCard/copy";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Separator } from "~/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { useIsDesktop } from "~/lib/use-is-desktop";
import { formatCodeSize } from "~/utils/copy-code";

export interface CopyFallbackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blueprintId: string;
  title: string;
  code: string;
  namespace: "detail" | "list";
  onCopied?: () => void;
}

function CopyFallbackBody({
  open,
  onOpenChange,
  blueprintId,
  title,
  code,
  namespace,
  onCopied,
  isDesktop,
}: CopyFallbackDialogProps & { isDesktop: boolean }) {
  const { t } = useTranslation(namespace);
  const [retrying, setRetrying] = useState(false);
  const codeRef = useRef<HTMLTextAreaElement>(null);

  // 打开时自动全选，桌面端同时聚焦代码框方便直接按 Ctrl+C / ⌘+C
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const el = codeRef.current;
      if (!el) return;
      if (isDesktop) {
        el.focus({ preventScroll: true });
      }
      el.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, isDesktop, code]);

  const handleRetryCopy = () => {
    if (retrying) return;
    setRetrying(true);
    // 在点击事件同步调用栈内直接发起剪贴板写入，提升 Safari/内置浏览器成功率
    void retryCopyBlueprintCode(blueprintId, code)
      .then((res) => {
        if (res.ok) {
          onOpenChange(false);
          onCopied?.();
          notify.success(t("copy_success"));
        } else {
          notify.error(t("copy_err_clipboard"));
        }
      })
      .finally(() => {
        setRetrying(false);
      });
  };

  const handleSelectAll = () => {
    const el = codeRef.current;
    if (!el) return;
    el.focus();
    el.select();
    el.setSelectionRange(0, el.value.length);
  };

  const handleDownload = () => {
    downloadBlueprintFile(title, blueprintId, code);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <Button
        type="button"
        size="lg"
        busy={retrying}
        onClick={handleRetryCopy}
        className="h-11 w-full text-[15px] font-semibold"
      >
        {!retrying && <CopyIcon data-icon="inline-start" aria-hidden="true" />}
        {t("copy_fallback_retry")}
      </Button>

      <Separator />

      {/* 1. 手动复制 */}
      <div className="flex flex-col gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
          <span
            className="inline-grid size-[18px] shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-bold text-secondary-foreground"
            aria-hidden="true"
          >
            1
          </span>
          <span>{t("copy_fallback_manual_title")}</span>
        </h3>

        <textarea
          ref={codeRef}
          readOnly
          inputMode="none"
          value={code}
          aria-label={t("copy_fallback_code_label")}
          onFocus={(e) => e.currentTarget.select()}
          className={
            isDesktop
              ? "h-[88px] w-full resize-none rounded-md border border-input bg-background px-2.5 py-2 font-mono text-xs leading-relaxed break-all text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              : "h-[72px] w-full resize-none rounded-md border border-input bg-background px-2.5 py-2 font-mono text-xs leading-relaxed break-all text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
            {isDesktop
              ? t("copy_fallback_manual_hint_desktop")
              : t("copy_fallback_manual_hint_mobile")}
          </span>
          <Button
            type="button"
            variant="outline"
            size={isDesktop ? "sm" : "lg"}
            onClick={handleSelectAll}
            className={isDesktop ? "shrink-0" : "h-11 shrink-0"}
          >
            {t("copy_fallback_select_all")}
          </Button>
        </div>
      </div>

      {/* 2. 下载蓝图文件 */}
      <div className="flex flex-col gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
          <span
            className="inline-grid size-[18px] shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-bold text-secondary-foreground"
            aria-hidden="true"
          >
            2
          </span>
          <span>{t("copy_fallback_download_title")}</span>
        </h3>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
            {isDesktop
              ? t("copy_fallback_download_hint_desktop")
              : t("copy_fallback_download_hint_mobile")}
          </span>
          <Button
            type="button"
            variant="outline"
            size={isDesktop ? "sm" : "lg"}
            onClick={handleDownload}
            className={isDesktop ? "shrink-0" : "h-11 shrink-0"}
          >
            <DownloadIcon data-icon="inline-start" aria-hidden="true" />
            {t("copy_fallback_download_btn")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CopyFallbackDialog(props: CopyFallbackDialogProps) {
  const { open, onOpenChange, code, namespace } = props;
  const { t } = useTranslation(namespace);
  const isDesktop = useIsDesktop();

  const formattedSize = useMemo(() => {
    const bytes =
      typeof Blob !== "undefined" ? new Blob([code]).size : code.length;
    return formatCodeSize(bytes);
  }, [code]);

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader className="pr-8">
            <DialogTitle>{t("copy_fallback_title")}</DialogTitle>
            <DialogDescription>
              {t("copy_fallback_desc_desktop", { size: formattedSize })}
            </DialogDescription>
          </DialogHeader>
          <CopyFallbackBody {...props} isDesktop />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <div
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border"
          aria-hidden="true"
        />
        <SheetHeader className="pt-2 pb-2">
          <SheetTitle>{t("copy_fallback_title")}</SheetTitle>
          <SheetDescription>
            {t("copy_fallback_desc_mobile", { size: formattedSize })}
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <CopyFallbackBody {...props} isDesktop={false} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
