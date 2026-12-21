import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { FolderOpenIcon, LogOutIcon, UserIcon } from "lucide-react";
import type { UserAuth } from "~/services/user.server.ts";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { UserAvatar } from "~/components/UserAvatar";
import { notify } from "./notify";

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
  const to = isLoggedIn ? `/${locale}/create/blueprint` : `/${locale}/login`;
  return (
    <Button
      nativeButton={false}
      className={className}
      render={<Link to={to} onClick={onAction} />}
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
  return (
    <Button
      variant="outline"
      nativeButton={false}
      className={className}
      render={<Link to={`/${locale}/login`} onClick={onAction} />}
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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            aria-label={t("account")}
          />
        }
      >
        <UserAvatar id={user.id} src={user.avatar} size={30} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate text-foreground">
            {user.username}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link to={`/${locale}/user`} />}>
          <UserIcon />
          {t("my_page")}
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link to={`/${locale}/user/collection`} />}>
          <FolderOpenIcon />
          {t("my_collections")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            void performLogout(
              { success: t("logout_success"), failed: t("logout_failed") },
              onLogout
            );
          }}
        >
          <LogOutIcon />
          {t("logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
