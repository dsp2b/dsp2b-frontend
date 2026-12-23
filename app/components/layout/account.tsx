import { lazy, Suspense, useState, type MouseEvent } from "react";
import { Link, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import type { UserAuth } from "~/services/user.server.ts";
import { useAuthDialog, useRequireLogin } from "~/components/auth";
import { Button } from "~/components/ui/button";
import { UserAvatar } from "~/components/UserAvatar";
import { buildLoginUrl } from "~/utils/return-to";
import { notify } from "./notify";

const LazyAccountDropdown = lazy(() =>
  import("./header-menus").then((m) => ({ default: m.AccountDropdown }))
);

function preloadHeaderMenus() {
  void import("./header-menus");
}

function isPlainLeftClick(e: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !e.defaultPrevented &&
    e.button === 0 &&
    !e.metaKey &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.shiftKey
  );
}

export function PublishButton({
  locale,
  isLoggedIn,
  onAction,
  className,
}: {
  locale: string;
  isLoggedIn: boolean;
  onAction?: () => void;
  className?: string;
}) {
  const { t } = useTranslation("shell");
  const requireLogin = useRequireLogin();
  const { preloadAuthNamespace } = useAuthDialog();

  const publishPath = `/${locale}/create/blueprint`;
  const to = isLoggedIn ? publishPath : buildLoginUrl(locale, publishPath);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!isLoggedIn && isPlainLeftClick(e)) {
      e.preventDefault();
      onAction?.();
      requireLogin({ kind: "publish" }, { preset: "publish" });
      return;
    }
    onAction?.();
  };

  return (
    <Button
      nativeButton={false}
      className={className}
      render={
        <Link
          to={to}
          onClick={handleClick}
          onMouseEnter={!isLoggedIn ? preloadAuthNamespace : undefined}
          onFocus={!isLoggedIn ? preloadAuthNamespace : undefined}
        />
      }
    >
      {t("publish")}
    </Button>
  );
}

export function LoginButton({
  locale,
  onAction,
  className,
}: {
  locale: string;
  onAction?: () => void;
  className?: string;
}) {
  const { t } = useTranslation("shell");
  const location = useLocation();
  const { openAuthDialog, preloadAuthNamespace } = useAuthDialog();

  const currentPath = `${location.pathname}${location.search}${location.hash}`;
  const to = buildLoginUrl(locale, currentPath);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainLeftClick(e)) {
      e.preventDefault();
      onAction?.();
      openAuthDialog({ mode: "login" });
      return;
    }
    onAction?.();
  };

  return (
    <Button
      variant="outline"
      nativeButton={false}
      className={className}
      render={
        <Link
          to={to}
          onClick={handleClick}
          onMouseEnter={preloadAuthNamespace}
          onFocus={preloadAuthNamespace}
        />
      }
    >
      {t("login")}
    </Button>
  );
}

export async function performLogout(
  messages: { success: string; failed: string },
  onLogout: () => void
) {
  try {
    const resp = await fetch("/login/logout");
    if (resp.status !== 200) {
      notify.error(messages.failed);
      return;
    }
    notify.success(messages.success);
    onLogout();
  } catch {
    notify.error(messages.failed);
  }
}

export function AccountMenu({
  user,
  locale,
  onLogout,
}: {
  user: UserAuth;
  locale: string;
  onLogout: () => void;
}) {
  const { t } = useTranslation("shell");
  const [activated, setActivated] = useState(false);
  const [open, setOpen] = useState(false);

  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="rounded-full"
      aria-label={t("account")}
      aria-haspopup="menu"
      aria-expanded={open}
      onMouseEnter={preloadHeaderMenus}
      onFocus={preloadHeaderMenus}
      onClick={() => {
        setActivated(true);
        setOpen(true);
      }}
    >
      <UserAvatar id={user.id} src={user.avatar} size={30} />
    </Button>
  );

  if (!activated) {
    return trigger;
  }

  return (
    <Suspense fallback={trigger}>
      <LazyAccountDropdown
        open={open}
        onOpenChange={setOpen}
        user={user}
        locale={locale}
        onLogout={onLogout}
      />
    </Suspense>
  );
}
