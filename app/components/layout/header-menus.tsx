import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import {
  FolderOpenIcon,
  GlobeIcon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  UserIcon,
} from "lucide-react";
import { cn } from "cn";
import type { UserAuth } from "~/services/user.server.ts";
import type { NavSection } from "~/utils/nav";
import type { ResolvedTheme, ThemePreference } from "~/utils/theme";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Separator } from "~/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { UserAvatar } from "~/components/UserAvatar";
import { LoginButton, PublishButton, performLogout } from "./account";

export type VisibleLocale = {
  code: string;
  name: string;
};

export function ThemeDropdown({
  open,
  onOpenChange,
  themePreference,
  resolvedTheme,
  onThemeChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onThemeChange: (preference: ThemePreference) => void;
}) {
  const { t } = useTranslation("shell");
  const themeOptions: {
    value: ThemePreference;
    label: string;
    Icon: typeof MonitorIcon;
  }[] = [
    { value: "system", label: t("theme_system"), Icon: MonitorIcon },
    { value: "light", label: t("theme_light"), Icon: SunIcon },
    { value: "dark", label: t("theme_dark"), Icon: MoonIcon },
  ];

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={t("theme")} />}
      >
        {resolvedTheme === "dark" ? <MoonIcon /> : <SunIcon />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={themePreference}
          onValueChange={(value) => {
            if (value === "system" || value === "light" || value === "dark") {
              onThemeChange(value);
            }
          }}
        >
          {themeOptions.map(({ value, label, Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LocaleDropdown({
  open,
  onOpenChange,
  locale,
  locales,
  onLocaleChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: string;
  locales: readonly VisibleLocale[];
  onLocaleChange: (nextLocale: string) => void;
}) {
  const { t } = useTranslation("shell");
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={t("language")} />
        }
      >
        <GlobeIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(next) => {
            if (next && next !== locale) {
              onLocaleChange(next);
            }
          }}
        >
          {locales.map((item) => (
            <DropdownMenuRadioItem key={item.code} value={item.code}>
              {item.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AccountDropdown({
  open,
  onOpenChange,
  user,
  locale,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAuth;
  locale: string;
  onLogout: () => void;
}) {
  const { t } = useTranslation("shell");

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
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

export function MobileNavSheet({
  open,
  onOpenChange,
  locale,
  locales,
  navItems,
  currentSection,
  hideAuthActions,
  themePreference,
  user,
  onThemeChange,
  onLocaleChange,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: string;
  locales: readonly VisibleLocale[];
  navItems: { key: Exclude<NavSection, null>; label: string; to: string }[];
  currentSection: NavSection;
  hideAuthActions: boolean;
  themePreference: ThemePreference;
  user?: UserAuth;
  onThemeChange: (preference: ThemePreference) => void;
  onLocaleChange: (nextLocale: string) => void;
  onLogout: () => void;
}) {
  const { t } = useTranslation("shell");
  const closeMenu = () => onOpenChange(false);

  const themeOptions: {
    value: ThemePreference;
    label: string;
    Icon: typeof MonitorIcon;
  }[] = [
    { value: "system", label: t("theme_system"), Icon: MonitorIcon },
    { value: "light", label: t("theme_light"), Icon: SunIcon },
    { value: "dark", label: t("theme_dark"), Icon: MoonIcon },
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={t("open_menu")} />
        }
      >
        <MenuIcon />
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("menu_title")}</SheetTitle>
        </SheetHeader>

        <div className="flex flex-col gap-4 px-4 pb-6">
          <nav aria-label={t("main_nav")} className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active = currentSection === item.key;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  onClick={closeMenu}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center rounded-lg px-3 text-base transition-colors",
                    active
                      ? "bg-accent font-semibold text-foreground"
                      : "text-foreground hover:bg-muted"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {!hideAuthActions && (
            <PublishButton
              locale={locale}
              isLoggedIn={Boolean(user)}
              onAction={closeMenu}
              className="w-full"
            />
          )}

          <Separator />

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("theme")}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {themeOptions.map(({ value, label, Icon }) => {
                const pressed = themePreference === value;
                return (
                  <Button
                    key={value}
                    variant={pressed ? "secondary" : "outline"}
                    aria-pressed={pressed}
                    className="w-full px-2"
                    onClick={() => onThemeChange(value)}
                  >
                    <Icon />
                    <span className="truncate">{label}</span>
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("language")}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {locales.map((item) => {
                const pressed = locale === item.code;
                return (
                  <Button
                    key={item.code}
                    variant={pressed ? "secondary" : "outline"}
                    aria-pressed={pressed}
                    className="w-full"
                    onClick={() => {
                      if (item.code !== locale) {
                        onLocaleChange(item.code);
                      }
                      closeMenu();
                    }}
                  >
                    {item.name}
                  </Button>
                );
              })}
            </div>
          </div>

          <Separator />

          {user ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2.5 px-2 py-1.5">
                <UserAvatar id={user.id} src={user.avatar} size={32} />
                <span className="truncate text-sm font-medium text-foreground">
                  {user.username}
                </span>
              </div>
              <Button
                variant="ghost"
                nativeButton={false}
                className="w-full justify-start"
                render={<Link to={`/${locale}/user`} onClick={closeMenu} />}
              >
                <UserIcon />
                {t("my_page")}
              </Button>
              <Button
                variant="ghost"
                nativeButton={false}
                className="w-full justify-start"
                render={
                  <Link to={`/${locale}/user/collection`} onClick={closeMenu} />
                }
              >
                <FolderOpenIcon />
                {t("my_collections")}
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-start text-destructive hover:text-destructive"
                onClick={() => {
                  closeMenu();
                  void performLogout(
                    {
                      success: t("logout_success"),
                      failed: t("logout_failed"),
                    },
                    onLogout
                  );
                }}
              >
                <LogOutIcon />
                {t("logout")}
              </Button>
            </div>
          ) : (
            !hideAuthActions && (
              <LoginButton
                locale={locale}
                onAction={closeMenu}
                className="w-full"
              />
            )
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
