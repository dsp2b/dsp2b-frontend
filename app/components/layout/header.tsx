import { useState } from "react";
import { Link, useLocation } from "react-router";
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
import { lngMap } from "~/utils/i18n";
import { activeNavSection, isAuthPath, type NavSection } from "~/utils/nav";
import type { ResolvedTheme, ThemePreference } from "~/utils/theme";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
import {
  AccountMenu,
  LoginButton,
  PublishButton,
  performLogout,
} from "./account";
import { SearchBox } from "./search-box";

type VisibleLocale = {
  code: string;
  name: string;
};

function getVisibleLocales(): VisibleLocale[] {
  const list: VisibleLocale[] = [];
  for (const group of Object.values(lngMap)) {
    for (const [code, meta] of Object.entries(group)) {
      if (!meta.hide) {
        list.push({ code, name: meta.name });
      }
    }
  }
  return list;
}

const VISIBLE_LOCALES = getVisibleLocales();

export function SiteHeader({
  locale,
  themePreference,
  resolvedTheme,
  user,
  onThemeChange,
  onLocaleChange,
  onLogout,
}: {
  locale: string;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  user?: UserAuth;
  onThemeChange: (preference: ThemePreference) => void;
  onLocaleChange: (nextLocale: string) => void;
  onLogout: () => void;
}) {
  const { t } = useTranslation("shell");
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const currentSection = activeNavSection(location.pathname);
  const hideAuthActions = isAuthPath(location.pathname);

  const navItems: { key: Exclude<NavSection, null>; label: string; to: string }[] =
    [
      { key: "blueprints", label: t("nav_blueprints"), to: `/${locale}` },
      {
        key: "collections",
        label: t("nav_collections"),
        to: `/${locale}/collection`,
      },
      { key: "tools", label: t("nav_tools"), to: `/${locale}/tools` },
    ];

  const themeOptions: {
    value: ThemePreference;
    label: string;
    Icon: typeof MonitorIcon;
  }[] = [
    { value: "system", label: t("theme_system"), Icon: MonitorIcon },
    { value: "light", label: t("theme_light"), Icon: SunIcon },
    { value: "dark", label: t("theme_dark"), Icon: MoonIcon },
  ];

  const closeMenu = () => setMenuOpen(false);

  return (
    <header
      data-slot="site-header"
      className="sticky top-0 z-30 border-b border-border bg-card"
    >
      <div className="mx-auto flex h-14 max-w-[1360px] items-center gap-2 px-4 md:h-15 md:gap-4 md:px-6">
        <Link
          to={`/${locale}`}
          className="inline-flex min-h-11 shrink-0 items-center font-num text-xl font-bold tracking-wide text-foreground hover:text-primary md:min-h-9 md:text-2xl"
        >
          DSP2B
        </Link>

        <nav
          aria-label={t("main_nav")}
          className="hidden h-full items-center gap-1 md:flex"
        >
          {navItems.map((item) => {
            const active = currentSection === item.key;
            return (
              <Link
                key={item.key}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full items-center border-y-2 border-transparent px-3 text-sm whitespace-nowrap transition-colors",
                  active
                    ? "border-b-primary font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <SearchBox
          locale={locale}
          className="min-w-0 flex-1 md:mx-auto md:max-w-md"
        />

        <div className="hidden items-center gap-1.5 md:flex">
          {!hideAuthActions && (
            <PublishButton locale={locale} isLoggedIn={Boolean(user)} />
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("theme")}
                />
              }
            >
              {resolvedTheme === "dark" ? <MoonIcon /> : <SunIcon />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={themePreference}
                onValueChange={(value) => {
                  if (
                    value === "system" ||
                    value === "light" ||
                    value === "dark"
                  ) {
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

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("language")}
                />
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
                {VISIBLE_LOCALES.map((item) => (
                  <DropdownMenuRadioItem key={item.code} value={item.code}>
                    {item.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {user ? (
            <AccountMenu user={user} locale={locale} onLogout={onLogout} />
          ) : (
            !hideAuthActions && <LoginButton locale={locale} />
          )}
        </div>

        <div className="flex shrink-0 items-center md:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("open_menu")}
                />
              }
            >
              <MenuIcon />
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>{t("menu_title")}</SheetTitle>
              </SheetHeader>

              <div className="flex flex-col gap-4 px-4 pb-6">
                <nav
                  aria-label={t("main_nav")}
                  className="flex flex-col gap-1"
                >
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
                    {VISIBLE_LOCALES.map((item) => {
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
                      render={
                        <Link to={`/${locale}/user`} onClick={closeMenu} />
                      }
                    >
                      <UserIcon />
                      {t("my_page")}
                    </Button>
                    <Button
                      variant="ghost"
                      nativeButton={false}
                      className="w-full justify-start"
                      render={
                        <Link
                          to={`/${locale}/user/collection`}
                          onClick={closeMenu}
                        />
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
        </div>
      </div>
    </header>
  );
}
