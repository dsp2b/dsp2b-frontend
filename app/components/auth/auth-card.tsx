import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { cn } from "cn";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import type { AuthField } from "~/utils/account-input";
import {
  buildAuthModeUrl,
  checkPasswordRules,
  computeRemainingSeconds,
  normalizeVerifyCodeInput,
  safeReturnTo,
} from "~/utils/return-to";
import {
  type AuthMethod,
  readLastAuthMethod,
  writeLastAuthMethod,
} from "./pending-action";

export type AuthMode = "login" | "register" | "reset";

export type RequireLoginReason =
  | string
  | { title: string; description?: string }
  | { preset: "publish" | "like" | "save" };

export interface OAuthErrorInfo {
  reason: "cancelled" | "failed" | "already_bound";
  provider?: "qq" | "discord";
}

export interface AuthCardProps {
  mode: AuthMode;
  locale: string;
  reason?: RequireLoginReason;
  onSuccess?: (info: { mode: AuthMode; method: "password" }) => void;
  inDialog?: boolean;
  onModeChange?: (nextMode: AuthMode) => void;
  returnTo?: string | null;
  oauthError?: OAuthErrorInfo | null;
  onBeforeOAuth?: (provider: "qq" | "discord") => void;
}

type FieldErrors = Partial<Record<AuthField, string>>;

function QqIcon({ className }: { className?: string }) {
  return (
    <svg
      className={cn("size-5 shrink-0 fill-current", className)}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M12 2.5c-3.6 0-5.7 2.7-5.7 6.2 0 .9.1 1.5.2 2-1.3 1.6-2.3 3.7-2.3 5.2 0 .8.3 1.2.7 1.2.5 0 1.1-.7 1.6-1.6.3 1.1.9 2.1 1.7 2.9-.8.3-1.4.8-1.4 1.4 0 1 1.7 1.7 3.5 1.7.7 0 1.3-.2 1.7-.5.4.3 1 .5 1.7.5 1.8 0 3.5-.7 3.5-1.7 0-.6-.6-1.1-1.4-1.4.8-.8 1.4-1.8 1.7-2.9.5.9 1.1 1.6 1.6 1.6.4 0 .7-.4.7-1.2 0-1.5-1-3.6-2.3-5.2.1-.5.2-1.1.2-2 0-3.5-2.1-6.2-5.7-6.2z" />
    </svg>
  );
}

function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg
      className={cn("size-5 shrink-0 fill-current", className)}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M19.3 5.3A17 17 0 0015.1 4l-.5 1a15.7 15.7 0 00-5.2 0l-.5-1a17 17 0 00-4.2 1.3C2 9.3 1.3 13.2 1.6 17a17 17 0 005.2 2.6l1.1-1.8-1.7-.8.4-.3a12.2 12.2 0 0010.8 0l.4.3-1.7.8 1.1 1.8a17 17 0 005.2-2.6c.4-4.4-.7-8.3-3.1-11.7zM8.5 14.7c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.9 2.1-1.9 2.1zm7 0c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z"
      />
    </svg>
  );
}

function LastUsedBadge({ label }: { label: string }) {
  return (
    <span className="pointer-events-none absolute -top-2.5 right-2.5 rounded-full bg-primary px-2 py-0.5 text-[11px] leading-tight font-semibold text-primary-foreground">
      {label}
    </span>
  );
}

function buildOAuthUrl(
  provider: "qq" | "discord",
  locale: string,
  returnTo?: string | null
): string {
  const params = new URLSearchParams({ type: provider, lng: locale });
  const safe = safeReturnTo(returnTo);
  if (safe) {
    params.set("return_to", safe);
  }
  return `/login/oauth?${params.toString()}`;
}

export function AuthCard({
  mode,
  locale,
  reason,
  onSuccess,
  inDialog = false,
  onModeChange,
  returnTo,
  oauthError,
  onBeforeOAuth,
}: AuthCardProps) {
  const { t } = useTranslation("auth", { useSuspense: false });

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"qq" | "discord" | null>(
    null
  );
  const [codeSentMinutes, setCodeSentMinutes] = useState<number | null>(null);
  const [sendDeadlineMs, setSendDeadlineMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lastMethod, setLastMethod] = useState<AuthMethod | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<AuthField | null>(null);

  useEffect(() => {
    setLastMethod(readLastAuthMethod(window.localStorage));
  }, []);

  // 从第三方页面点浏览器后退回到缓存页时，恢复按钮可点击状态
  useEffect(() => {
    const onPageShow = () => setOauthLoading(null);
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // 切换模式时清空上一次的错误和发送提示，保留已输入内容
  useEffect(() => {
    setFieldErrors({});
    setFormError(null);
    setCodeSentMinutes(null);
    setShowPassword(false);
  }, [mode]);

  const resendSeconds = computeRemainingSeconds(sendDeadlineMs, nowMs);

  useEffect(() => {
    if (!sendDeadlineMs) return;
    const sync = () => {
      const current = Date.now();
      setNowMs(current);
      if (computeRemainingSeconds(sendDeadlineMs, current) <= 0) {
        setSendDeadlineMs(null);
      }
    };
    const timer = window.setInterval(sync, 500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        sync();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [sendDeadlineMs]);

  const passwordRules = useMemo(() => checkPasswordRules(password), [password]);

  const focusFirstError = (errors: FieldErrors) => {
    const order: AuthField[] =
      mode === "login"
        ? ["username", "password"]
        : mode === "reset"
          ? ["email", "code", "password"]
          : ["email", "code", "username", "password"];
    for (const field of order) {
      if (errors[field]) {
        pendingFocusRef.current = field;
        break;
      }
    }
  };

  // 提交或发码结束后输入框才解除 disabled，此时再把焦点移到目标输入框
  useEffect(() => {
    if (submitting || sendingCode) return;
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    const refMap: Record<AuthField, React.RefObject<HTMLInputElement | null>> = {
      email: emailRef,
      code: codeRef,
      username: usernameRef,
      password: passwordRef,
    };
    refMap[target].current?.focus();
  }, [submitting, sendingCode, fieldErrors]);

  const clearFieldError = (field: AuthField) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSendCode = async () => {
    if (sendingCode || resendSeconds > 0 || submitting) return;
    setSendingCode(true);
    setFormError(null);
    clearFieldError("email");

    const purpose = mode === "reset" ? "reset" : "register";
    try {
      const resp = await fetch("/web-api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sendCode",
          purpose,
          email,
          lng: locale,
        }),
      });
      const data = (await resp.json()) as {
        code?: number;
        msg?: string;
        fieldErrors?: FieldErrors;
        data?: { retryAfter?: number; expiresIn?: number };
      };
      if (!resp.ok || data.code) {
        if (data.fieldErrors && Object.keys(data.fieldErrors).length > 0) {
          setFieldErrors((prev) => ({ ...prev, ...data.fieldErrors }));
          focusFirstError(data.fieldErrors);
        } else {
          setFormError(data.msg || t("network_error"));
        }
        return;
      }

      const retryAfter =
        typeof data.data?.retryAfter === "number" && data.data.retryAfter > 0
          ? data.data.retryAfter
          : 60;
      const expiresIn =
        typeof data.data?.expiresIn === "number" && data.data.expiresIn > 0
          ? data.data.expiresIn
          : 1800;
      const now = Date.now();
      setNowMs(now);
      setSendDeadlineMs(now + retryAfter * 1000);
      setCodeSentMinutes(Math.max(1, Math.round(expiresIn / 60)));
      // 发码成功后把焦点移到验证码框，不丢已填内容
      pendingFocusRef.current = "code";
    } catch {
      setFormError(t("network_error"));
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || oauthLoading) return;
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    const payload =
      mode === "login"
        ? { action: "login", username, password, lng: locale }
        : mode === "register"
          ? { action: "register", email, code, username, password, lng: locale }
          : { action: "reset", email, code, password, lng: locale };

    try {
      const resp = await fetch("/web-api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as {
        code?: number;
        msg?: string;
        fieldErrors?: FieldErrors;
      };
      if (!resp.ok || data.code) {
        if (data.fieldErrors && Object.keys(data.fieldErrors).length > 0) {
          setFieldErrors(data.fieldErrors);
          focusFirstError(data.fieldErrors);
        } else {
          setFormError(data.msg || t("network_error"));
        }
        return;
      }

      writeLastAuthMethod(window.localStorage, "password");
      setLastMethod("password");
      onSuccess?.({ mode, method: "password" });
    } catch {
      setFormError(t("network_error"));
    } finally {
      setSubmitting(false);
    }
  };

  const resolveHeader = (): { title: string; description: string } => {
    if (mode === "reset") {
      return { title: t("reset_title"), description: t("reset_desc") };
    }
    if (reason && mode === "login") {
      if (typeof reason === "string") {
        return { title: reason, description: t("login_desc") };
      }
      if ("preset" in reason) {
        return {
          title: t(`reason_${reason.preset}_title`),
          description: t(`reason_${reason.preset}_desc`),
        };
      }
      return {
        title: reason.title,
        description: reason.description ?? t("login_desc"),
      };
    }
    if (mode === "register") {
      return { title: t("register_title"), description: t("register_desc") };
    }
    return { title: t("login_title"), description: t("login_desc") };
  };

  const { title, description } = resolveHeader();

  const oauthErrorMessage = useMemo(() => {
    if (!oauthError) return null;
    const provider = oauthError.provider === "discord" ? "discord" : "qq";
    return t(`oauth_${oauthError.reason}_${provider}`);
  }, [oauthError, t]);

  const renderModeLink = (nextMode: AuthMode, label: string, withBackIcon = false) => {
    const content = (
      <>
        {withBackIcon && <ArrowLeftIcon className="size-4" aria-hidden="true" />}
        {label}
      </>
    );
    if (inDialog && onModeChange) {
      return (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto px-1 py-1 text-sm"
          onClick={() => onModeChange(nextMode)}
        >
          {content}
        </Button>
      );
    }
    return (
      <Button
        nativeButton={false}
        variant="link"
        size="sm"
        className="h-auto px-1 py-1 text-sm"
        render={<Link to={buildAuthModeUrl(locale, nextMode, returnTo)} />}
      >
        {content}
      </Button>
    );
  };

  const renderOAuthButton = (provider: "qq" | "discord") => {
    const isThisLoading = oauthLoading === provider;
    const isDisabled = submitting || (oauthLoading !== null && !isThisLoading);
    const providerLabel = provider === "qq" ? "QQ" : "Discord";
    const href = buildOAuthUrl(provider, locale, returnTo);

    return (
      <div className="relative">
        <Button
          nativeButton={false}
          variant="outline"
          size="lg"
          className={cn(
            "w-full justify-center gap-2.5 text-base font-medium",
            isDisabled && "pointer-events-none opacity-50"
          )}
          render={
            <a
              href={href}
              aria-busy={isThisLoading || undefined}
              aria-disabled={isDisabled || undefined}
              onClick={(e) => {
                if (submitting || oauthLoading !== null) {
                  e.preventDefault();
                  return;
                }
                onBeforeOAuth?.(provider);
                setOauthLoading(provider);
              }}
            />
          }
        >
          {isThisLoading ? (
            <Spinner aria-hidden="true" />
          ) : provider === "qq" ? (
            <QqIcon />
          ) : (
            <DiscordIcon />
          )}
          <span>
            {isThisLoading
              ? t("oauth_waiting", { provider: providerLabel })
              : t(provider === "qq" ? "continue_qq" : "continue_discord")}
          </span>
        </Button>
        {lastMethod === provider && (
          <LastUsedBadge label={t("last_used")} />
        )}
      </div>
    );
  };

  const renderPasswordInput = (
    autoComplete: "current-password" | "new-password",
    label: string,
    showForgotLink: boolean
  ) => (
    <Field invalid={Boolean(fieldErrors.password)}>
      <div className="flex items-baseline justify-between gap-2">
        <FieldLabel>{label}</FieldLabel>
        {showForgotLink && renderModeLink("reset", t("forgot_password"))}
      </div>
      <div className="relative">
        <Input
          ref={passwordRef}
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete={autoComplete}
          value={password}
          busy={submitting}
          aria-invalid={fieldErrors.password ? true : undefined}
          className="pr-16"
          onChange={(e) => {
            setPassword(e.target.value);
            clearFieldError("password");
          }}
        />
        <button
          type="button"
          className="absolute top-1/2 right-1 inline-flex h-8 min-w-12 -translate-y-1/2 items-center justify-center rounded-md px-2 text-xs font-medium text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:h-11"
          aria-pressed={showPassword}
          onClick={() => setShowPassword((v) => !v)}
        >
          {showPassword ? t("hide_password") : t("show_password")}
        </button>
      </div>
      {fieldErrors.password && (
        <FieldError match={true}>{fieldErrors.password}</FieldError>
      )}
      {mode !== "login" && (
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {(
            [
              ["length", passwordRules.minLength, t("pw_rule_length")],
              ["letter", passwordRules.hasLetter, t("pw_rule_letter")],
              ["digit", passwordRules.hasDigit, t("pw_rule_digit")],
            ] as const
          ).map(([key, met, ruleText]) => (
            <li
              key={key}
              data-rule={key}
              data-met={met ? "true" : "false"}
              className={cn(
                "inline-flex items-center gap-1.5 transition-colors",
                met ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex size-3.5 items-center justify-center rounded-full border",
                  met
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-current"
                )}
              >
                {met && <CheckIcon className="size-2.5 stroke-[3]" />}
              </span>
              <span>{ruleText}</span>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );

  const renderEmailAndCodeFields = () => {
    const emailHint = codeSentMinutes
      ? t(mode === "reset" ? "code_sent_reset" : "code_sent_register", {
          minutes: codeSentMinutes,
        })
      : t(mode === "reset" ? "email_reset_hint" : "email_register_hint");

    return (
      <>
        <Field invalid={Boolean(fieldErrors.email)}>
          <FieldLabel>{t("email")}</FieldLabel>
          <div className="flex gap-2">
            <Input
              ref={emailRef}
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              busy={submitting}
              aria-invalid={fieldErrors.email ? true : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
            />
            <Button
              type="button"
              variant="outline"
              busy={sendingCode}
              disabled={resendSeconds > 0 || submitting}
              className="shrink-0"
              onClick={() => void handleSendCode()}
            >
              {sendingCode
                ? t("sending_code")
                : resendSeconds > 0
                  ? t("resend_in", { seconds: resendSeconds })
                  : t("send_code")}
            </Button>
          </div>
          {fieldErrors.email ? (
            <FieldError match={true}>{fieldErrors.email}</FieldError>
          ) : (
            <FieldDescription>{emailHint}</FieldDescription>
          )}
        </Field>

        <Field invalid={Boolean(fieldErrors.code)}>
          <FieldLabel>{t("verify_code")}</FieldLabel>
          <Input
            ref={codeRef}
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder={t("verify_code_placeholder")}
            value={code}
            busy={submitting}
            aria-invalid={fieldErrors.code ? true : undefined}
            className="font-num tracking-widest"
            onChange={(e) => {
              setCode(normalizeVerifyCodeInput(e.target.value));
              clearFieldError("code");
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted) {
                e.preventDefault();
                setCode(normalizeVerifyCodeInput(pasted));
                clearFieldError("code");
              }
            }}
          />
          {fieldErrors.code && (
            <FieldError match={true}>{fieldErrors.code}</FieldError>
          )}
        </Field>
      </>
    );
  };

  const renderForm = () => (
    <form
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
      className="flex flex-col gap-4"
    >
      {mode === "login" && (
        <>
          <Field invalid={Boolean(fieldErrors.username)}>
            <FieldLabel>{t("username")}</FieldLabel>
            <Input
              ref={usernameRef}
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              busy={submitting}
              aria-invalid={fieldErrors.username ? true : undefined}
              onChange={(e) => {
                setUsername(e.target.value);
                clearFieldError("username");
              }}
            />
            {fieldErrors.username && (
              <FieldError match={true}>{fieldErrors.username}</FieldError>
            )}
          </Field>

          {renderPasswordInput("current-password", t("password"), true)}

          <div className="relative pt-1">
            <Button
              type="submit"
              size="lg"
              busy={submitting}
              disabled={oauthLoading !== null}
              className="w-full"
            >
              {submitting ? t("submitting_login") : t("submit_login")}
            </Button>
            {lastMethod === "password" && (
              <LastUsedBadge label={t("last_used")} />
            )}
          </div>
        </>
      )}

      {mode === "register" && (
        <>
          {renderEmailAndCodeFields()}

          <Field invalid={Boolean(fieldErrors.username)}>
            <FieldLabel>{t("username")}</FieldLabel>
            <Input
              ref={usernameRef}
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              busy={submitting}
              aria-invalid={fieldErrors.username ? true : undefined}
              onChange={(e) => {
                setUsername(e.target.value);
                clearFieldError("username");
              }}
            />
            {fieldErrors.username ? (
              <FieldError match={true}>{fieldErrors.username}</FieldError>
            ) : (
              <FieldDescription>{t("username_hint")}</FieldDescription>
            )}
          </Field>

          {renderPasswordInput("new-password", t("password"), false)}

          <Button
            type="submit"
            size="lg"
            busy={submitting}
            disabled={oauthLoading !== null}
            className="mt-1 w-full"
          >
            {submitting ? t("submitting_register") : t("submit_register")}
          </Button>
        </>
      )}

      {mode === "reset" && (
        <>
          {renderEmailAndCodeFields()}
          {renderPasswordInput("new-password", t("new_password"), false)}
          <Button
            type="submit"
            size="lg"
            busy={submitting}
            disabled={oauthLoading !== null}
            className="mt-1 w-full"
          >
            {submitting ? t("submitting_reset") : t("submit_reset")}
          </Button>
        </>
      )}
    </form>
  );

  const isWide = mode !== "reset";
  const topAlert = formError ?? oauthErrorMessage;

  return (
    <div data-slot="auth-card" data-mode={mode} className="w-full">
      <div className={cn("flex flex-col gap-1", inDialog && "pr-8")}>
        {inDialog ? (
          <>
            <DialogTitle className="text-xl font-semibold leading-snug text-foreground">
              {title}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {description}
            </DialogDescription>
          </>
        ) : (
          <>
            <h1 className="font-heading text-2xl font-semibold leading-snug text-foreground">
              {title}
            </h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </>
        )}
      </div>

      {topAlert && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription className="text-destructive">
            {topAlert}
          </AlertDescription>
        </Alert>
      )}

      {isWide ? (
        <div className="mt-6 grid grid-cols-1 gap-y-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.15fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-0">
          <div className="flex flex-col gap-3 md:col-start-1 md:row-start-1">
            <p className="text-sm font-medium text-foreground">
              {t("quick_login")}
            </p>
            {renderOAuthButton("qq")}
            {renderOAuthButton("discord")}
            <p className="text-xs text-muted-foreground">
              {t("oauth_first_time")}
            </p>
          </div>

          <div
            aria-hidden="true"
            className="flex items-center gap-3 text-xs text-muted-foreground md:col-start-2 md:row-span-2 md:flex-col md:py-1"
          >
            <span className="h-px flex-1 bg-border md:h-auto md:w-px" />
            <span>{t("or")}</span>
            <span className="h-px flex-1 bg-border md:h-auto md:w-px" />
          </div>

          <div className="md:col-start-3 md:row-span-2">{renderForm()}</div>

          <p className="text-center text-sm text-muted-foreground md:col-start-1 md:row-start-2 md:self-end md:pt-4 md:text-left">
            {mode === "login" ? (
              <>
                {t("no_account")} {renderModeLink("register", t("go_register"))}
              </>
            ) : (
              <>
                {t("has_account")} {renderModeLink("login", t("go_login"))}
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          {renderForm()}
          <div className="text-sm text-muted-foreground">
            {renderModeLink("login", t("back_to_login"), true)}
          </div>
        </div>
      )}
    </div>
  );
}
