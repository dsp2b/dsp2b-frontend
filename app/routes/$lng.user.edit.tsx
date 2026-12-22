import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  Link,
  useLoaderData,
  useLocation,
  useRevalidator,
  type LoaderFunction,
  type MetaFunction,
} from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { cn } from "cn";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import { notify } from "~/components/layout/notify";
import { DiscordIcon, QqIcon } from "~/components/auth/provider-icons";
import { UserAvatar } from "~/components/UserAvatar";
import { uploadPicture } from "~/components/ImageUploader/uploadPicture";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { getLocale } from "~/utils/i18n";
import { json } from "~/utils/httputils";
import { checkPasswordRules } from "~/utils/account-input";
import { MAX_DESCRIPTION_LENGTH } from "~/utils/profile-input";
import { buildLoginUrl } from "~/utils/return-to";
import { pictureUrl } from "~/utils/upload-rules";
import { buildPageMeta, robotsNoIndex } from "~/utils/seo";

type OAuthProvider = "qq" | "discord";

type LoaderData = {
  locale: string;
  id: string;
  username: string;
  avatarKey: string;
  description: string;
  email: string;
  hasPassword: boolean;
  oauth: Record<OAuthProvider, boolean>;
  i18n: { title: string };
};

export const handle = { i18n: ["profile", "ui"] };

export const loader: LoaderFunction = async ({ request }) => {
  const locale = getLocale(request);
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: buildLoginUrl(locale, `/${locale}/user/edit`),
  });
  // 只取页面用到的字段；密码哈希不读出来，只看有没有设置过密码
  const [m, passwordRow, oauthRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        username: true,
        avatar: true,
        description: true,
        email: true,
      },
    }),
    prisma.user.findFirst({
      where: { id: user.id, password: { not: "" } },
      select: { id: true },
    }),
    prisma.oauth.findMany({
      where: { user_id: user.id },
      select: { type: true },
    }),
  ]);
  if (!m) {
    throw new Response("Not Found", { status: 404 });
  }
  const bound = new Set(oauthRows.map((item) => item.type));
  const t = await i18next.getFixedT(locale, "profile");
  return json({
    locale,
    id: m.id,
    username: m.username,
    avatarKey: m.avatar || "",
    description: m.description || "",
    email: m.email || "",
    hasPassword: Boolean(passwordRow),
    oauth: { qq: bound.has("qq"), discord: bound.has("discord") },
    i18n: { title: t("title") },
  });
};

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const data = loaderData as LoaderData | undefined;
  return buildPageMeta({
    title: (data?.i18n?.title || "") + " - DSP2B",
    robots: robotsNoIndex(),
    noindexOnly: true,
  });
};

type ApiResponse = {
  code?: number;
  msg?: string;
  fieldErrors?: Record<string, string>;
};

export default function EditProfile() {
  const loader = useLoaderData<LoaderData>();
  const { t } = useTranslation("profile");
  const location = useLocation();
  const revalidator = useRevalidator();

  const [avatarKey, setAvatarKey] = useState(loader.avatarKey);
  const [avatarBusy, setAvatarBusy] = useState<"upload" | "reset" | null>(null);
  const [avatarProgress, setAvatarProgress] = useState(0);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [failedAvatarFile, setFailedAvatarFile] = useState<File | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [description, setDescription] = useState(loader.description);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<{
    password?: string;
    new_password?: string;
  }>({});

  const passwordRules = useMemo(() => checkPasswordRules(newPassword), [newPassword]);

  const uploadAvatar = async (file: File) => {
    setAvatarBusy("upload");
    setAvatarProgress(0);
    setAvatarError(null);
    setFailedAvatarFile(null);
    try {
      const outcome = await uploadPicture("avatar", file, setAvatarProgress);
      if (!("key" in outcome)) {
        const key =
          outcome.refusal === "too_large"
            ? "avatar_too_large"
            : outcome.refusal === "type_invalid"
              ? "avatar_type_invalid"
              : outcome.refusal === "too_frequent"
                ? "avatar_too_frequent"
                : outcome.refusal === "not_logged_in"
                  ? "avatar_not_logged_in"
                  : "avatar_failed";
        setAvatarError(t(key));
        setFailedAvatarFile(file);
        return;
      }
      const resp = await fetch("/web-api/user/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "avatar", url: outcome.key }),
      });
      const data = (await resp.json().catch(() => ({}))) as ApiResponse;
      if (!resp.ok || data.code) {
        setAvatarError(data.msg || t("avatar_failed"));
        setFailedAvatarFile(file);
        return;
      }
      setAvatarKey(outcome.key);
      notify.success(t("profile_saved"));
      void revalidator.revalidate();
    } catch {
      setAvatarError(t("network_error"));
      setFailedAvatarFile(file);
    } finally {
      setAvatarBusy(null);
    }
  };

  const restoreAvatar = async () => {
    setAvatarBusy("reset");
    setAvatarError(null);
    setFailedAvatarFile(null);
    try {
      const resp = await fetch("/web-api/user/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "avatar_reset" }),
      });
      const data = (await resp.json().catch(() => ({}))) as ApiResponse;
      if (!resp.ok || data.code) {
        setAvatarError(data.msg || t("avatar_failed"));
        return;
      }
      setAvatarKey("");
      notify.success(t("profile_saved"));
      void revalidator.revalidate();
    } catch {
      setAvatarError(t("network_error"));
    } finally {
      setAvatarBusy(null);
    }
  };

  const onAvatarFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      void uploadAvatar(file);
    }
  };

  const submitProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (profileSaving) return;
    setProfileSaving(true);
    setProfileError(null);
    setDescriptionError(null);
    try {
      const resp = await fetch("/web-api/user/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "profile", description }),
      });
      const data = (await resp.json().catch(() => ({}))) as ApiResponse;
      if (!resp.ok || data.code) {
        const message =
          data.fieldErrors?.description || data.msg || t("profile_save_failed");
        if (data.fieldErrors?.description) {
          setDescriptionError(message);
        } else {
          setProfileError(message);
        }
        return;
      }
      notify.success(t("profile_saved"));
    } catch {
      setProfileError(t("network_error"));
    } finally {
      setProfileSaving(false);
    }
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (passwordSaving) return;
    setPasswordSaving(true);
    setPasswordError(null);
    setPasswordFieldErrors({});
    try {
      const resp = await fetch("/web-api/user/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          ...(loader.hasPassword ? { password: currentPassword } : {}),
          new_password: newPassword,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as ApiResponse;
      if (!resp.ok || data.code) {
        const fieldErrors = data.fieldErrors || {};
        if (fieldErrors.password || fieldErrors.new_password) {
          setPasswordFieldErrors({
            password: fieldErrors.password,
            new_password: fieldErrors.new_password,
          });
        } else {
          setPasswordError(data.msg || t("password_save_failed"));
        }
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setShowPassword(false);
      notify.success(t("password_saved"));
      void revalidator.revalidate();
    } catch {
      setPasswordError(t("network_error"));
    } finally {
      setPasswordSaving(false);
    }
  };

  const oauthReason = new URLSearchParams(location.search).get("oauth_error");
  const oauthProvider: OAuthProvider =
    new URLSearchParams(location.search).get("provider") === "discord"
      ? "discord"
      : "qq";
  const oauthErrorKey =
    oauthReason === "cancelled" ||
    oauthReason === "failed" ||
    oauthReason === "already_bound"
      ? `oauth_${oauthReason}`
      : null;
  const providerLabel = oauthProvider === "discord" ? t("discord") : t("qq");
  const oauthError = oauthErrorKey
    ? t(oauthErrorKey, { provider: providerLabel })
    : null;

  const bindHref = (provider: OAuthProvider) => {
    const params = new URLSearchParams({
      type: provider,
      return_to: location.pathname,
    });
    return `/login/oauth?${params.toString()}`;
  };

  const avatarSrc = avatarKey ? pictureUrl(avatarKey) : "";

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link
          to={`/${loader.locale}/user`}
          className="inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground md:min-h-9"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          {t("back")}
        </Link>
        <h1 className="font-heading text-2xl font-semibold text-foreground">
          {t("title")}
        </h1>
      </div>

      <Card>
        <CardHeader>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            {t("profile_section")}
          </h2>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => void submitProfile(event)}
            className="flex flex-col gap-5"
          >
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
              <UserAvatar
                id={loader.id}
                src={avatarSrc}
                size={76}
                label={t("avatar")}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={avatarBusy !== null}
                    busy={avatarBusy === "upload"}
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    {avatarBusy === "upload"
                      ? t("uploading_avatar")
                      : t("change_avatar")}
                  </Button>
                  {avatarKey && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={avatarBusy !== null}
                      busy={avatarBusy === "reset"}
                      onClick={() => void restoreAvatar()}
                    >
                      {t("restore_auto_avatar")}
                    </Button>
                  )}
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="sr-only"
                    onChange={onAvatarFileChange}
                  />
                </div>
                {avatarBusy === "upload" && (
                  <div
                    role="progressbar"
                    aria-label={t("uploading_avatar")}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={avatarProgress}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full bg-primary transition-[width]"
                      style={{ width: `${avatarProgress}%` }}
                    />
                  </div>
                )}
                <p className="text-sm text-muted-foreground">
                  {avatarKey ? t("uploaded_avatar_hint") : t("auto_avatar_hint")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("avatar_hint")}
                </p>
                {avatarError && (
                  <Alert variant="destructive">
                    <AlertDescription className="flex flex-wrap items-center gap-2">
                      <span>{avatarError}</span>
                      {failedAvatarFile && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void uploadAvatar(failedAvatarFile)}
                        >
                          {t("retry")}
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </div>

            <Field>
              <FieldLabel htmlFor="profile-username">{t("username")}</FieldLabel>
              <Input
                id="profile-username"
                value={loader.username}
                disabled
              />
              <FieldDescription>{t("username_hint")}</FieldDescription>
            </Field>

            <Field invalid={Boolean(descriptionError)}>
              <FieldLabel htmlFor="profile-description">
                {t("description")}
              </FieldLabel>
              <Textarea
                id="profile-description"
                name="description"
                value={description}
                maxLength={MAX_DESCRIPTION_LENGTH}
                busy={profileSaving}
                aria-invalid={descriptionError ? true : undefined}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setDescriptionError(null);
                }}
              />
              {descriptionError ? (
                <FieldError match={true}>{descriptionError}</FieldError>
              ) : (
                <FieldDescription>
                  {t("description_count", { count: description.length })}
                </FieldDescription>
              )}
            </Field>

            {profileError && (
              <Alert variant="destructive">
                <AlertDescription>{profileError}</AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end">
              <Button type="submit" busy={profileSaving}>
                {profileSaving ? t("saving") : t("save_profile")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            {t("password_section")}
          </h2>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => void submitPassword(event)}
            className="flex flex-col gap-4"
          >
            {loader.hasPassword && (
              <Field invalid={Boolean(passwordFieldErrors.password)}>
                <FieldLabel htmlFor="profile-current-password">
                  {t("current_password")}
                </FieldLabel>
                <Input
                  id="profile-current-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  busy={passwordSaving}
                  aria-invalid={
                    passwordFieldErrors.password ? true : undefined
                  }
                  onChange={(event) => {
                    setCurrentPassword(event.target.value);
                    setPasswordFieldErrors((prev) => ({
                      ...prev,
                      password: undefined,
                    }));
                  }}
                />
                {passwordFieldErrors.password && (
                  <FieldError match={true}>
                    {passwordFieldErrors.password}
                  </FieldError>
                )}
              </Field>
            )}

            <Field invalid={Boolean(passwordFieldErrors.new_password)}>
              <FieldLabel htmlFor="profile-new-password">
                {t("new_password")}
              </FieldLabel>
              <div className="relative">
                <Input
                  id="profile-new-password"
                  name="new_password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  busy={passwordSaving}
                  aria-invalid={
                    passwordFieldErrors.new_password ? true : undefined
                  }
                  className="pr-16"
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                    setPasswordFieldErrors((prev) => ({
                      ...prev,
                      new_password: undefined,
                    }));
                  }}
                />
                <button
                  type="button"
                  className="absolute top-1/2 right-1 inline-flex h-8 min-w-12 -translate-y-1/2 items-center justify-center rounded-md px-2 text-xs font-medium text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:h-11"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? t("hide_password") : t("show_password")}
                </button>
              </div>
              {passwordFieldErrors.new_password && (
                <FieldError match={true}>
                  {passwordFieldErrors.new_password}
                </FieldError>
              )}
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
              <FieldDescription>{t("password_hint")}</FieldDescription>
            </Field>

            {passwordError && (
              <Alert variant="destructive">
                <AlertDescription>{passwordError}</AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end">
              <Button type="submit" busy={passwordSaving}>
                {passwordSaving
                  ? t("saving")
                  : loader.hasPassword
                    ? t("save_password")
                    : t("set_password")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="font-heading text-lg font-semibold text-foreground">
            {t("login_methods")}
          </h2>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-3">
            {oauthError && (
              <Alert variant="destructive">
                <AlertDescription>{oauthError}</AlertDescription>
              </Alert>
            )}
            <ul className="flex flex-col gap-3">
              {(
                [
                  ["qq", QqIcon],
                  ["discord", DiscordIcon],
                ] as const
              ).map(([provider, Icon]) => {
                const bound = loader.oauth[provider];
                return (
                  <li
                    key={provider}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Icon className="text-foreground" />
                      <span className="font-medium">
                        {provider === "qq" ? t("qq") : t("discord")}
                      </span>
                    </div>
                    {bound ? (
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {t("bound")}
                      </span>
                    ) : (
                      <Button
                        variant="outline"
                        nativeButton={false}
                        render={<Link to={bindHref(provider)} />}
                      >
                        {t("bind")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <span className="font-medium">{t("email")}</span>
              <span
                className={cn(
                  "min-w-0 text-right text-sm break-all",
                  loader.email ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {loader.email || t("no_email")}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
