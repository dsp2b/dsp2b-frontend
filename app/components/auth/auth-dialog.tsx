import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import {
  AuthCard,
  type AuthMode,
  type RequireLoginReason,
} from "./auth-card";

export function AuthDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
  locale,
  reason,
  returnTo,
  onSuccess,
  onBeforeOAuth,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: AuthMode;
  onModeChange: (nextMode: AuthMode) => void;
  locale: string;
  reason?: RequireLoginReason;
  returnTo?: string | null;
  onSuccess: (info: { mode: AuthMode; method: "password" }) => void;
  onBeforeOAuth: (provider: "qq" | "discord") => void;
}) {
  const { ready, i18n } = useTranslation("auth", { useSuspense: false });
  const { t: tUi } = useTranslation("ui", { useSuspense: false });

  useEffect(() => {
    if (open && !i18n.hasLoadedNamespace("auth")) {
      void i18n.loadNamespaces("auth");
    }
  }, [open, i18n]);

  const isWide = mode !== "reset";
  const namespaceReady = ready || i18n.hasLoadedNamespace("auth");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "md:p-8",
          isWide ? "sm:max-w-[800px]" : "sm:max-w-[440px]",
          // 手机端从底部滑出，用 dvh 避免软键盘弹出时遮挡表单
          "max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:max-h-[90dvh] max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-2xl max-md:rounded-b-none max-md:p-5 max-md:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        )}
      >
        {namespaceReady ? (
          <AuthCard
            mode={mode}
            locale={locale}
            reason={reason}
            inDialog
            onModeChange={onModeChange}
            returnTo={returnTo}
            onSuccess={onSuccess}
            onBeforeOAuth={onBeforeOAuth}
          />
        ) : (
          <div className="flex min-h-48 items-center justify-center py-8">
            <DialogTitle className="sr-only">{tUi("loading")}</DialogTitle>
            <Spinner className="size-6" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
