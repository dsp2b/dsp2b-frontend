import { useNavigate, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { notify } from "~/components/layout/notify";
import { resolveReturnTo } from "~/utils/return-to";
import {
  AuthCard,
  type AuthMode,
  type OAuthErrorInfo,
} from "./auth-card";

export function AuthPageView({
  mode,
  locale,
  returnTo,
  oauthError,
}: {
  mode: AuthMode;
  locale: string;
  returnTo: string | null;
  oauthError: OAuthErrorInfo | null;
}) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { t } = useTranslation("auth");
  const isWide = mode !== "reset";

  return (
    <div className="flex min-h-[calc(100dvh-11rem)] items-start justify-center py-6 md:py-14">
      <div
        className={cn(
          "w-full rounded-xl border border-border bg-card p-6 md:p-9",
          isWide ? "max-w-[800px]" : "max-w-[440px]"
        )}
      >
        <AuthCard
          mode={mode}
          locale={locale}
          returnTo={returnTo}
          oauthError={oauthError}
          onSuccess={(info) => {
            const toastKey =
              info.mode === "reset"
                ? "toast_reset_done"
                : info.mode === "register"
                  ? "toast_registered"
                  : "toast_logged_in";
            notify.success(t(toastKey));
            revalidator.revalidate();
            navigate(resolveReturnTo(returnTo, locale), { replace: true });
          }}
        />
      </div>
    </div>
  );
}
