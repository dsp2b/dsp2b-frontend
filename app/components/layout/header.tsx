import { lazy, Suspense, useState } from "react";
import { Link, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { GlobeIcon, MenuIcon, MoonIcon, SunIcon } from "lucide-react";
import { cn } from "cn";
import type { UserAuth } from "~/services/user.server.ts";
import { lngMap } from "~/utils/i18n";
import { activeNavSection, isAuthPath, type NavSection } from "~/utils/nav";
import type { ResolvedTheme, ThemePreference } from "~/utils/theme";
import { Button } from "~/components/ui/button";
import { AccountMenu, LoginButton, PublishButton } from "./account";
import type { VisibleLocale } from "./header-menus";
import { SearchBox } from "./search-box";

const LazyThemeDropdown = lazy(() =>
  import("./header-menus").then((m) => ({ default: m.ThemeDropdown }))
);
const LazyLocaleDropdown = lazy(() =>
  import("./header-menus").then((m) => ({ default: m.LocaleDropdown }))
);
const LazyMobileNavSheet = lazy(() =>
  import("./header-menus").then((m) => ({ default: m.MobileNavSheet }))
);

function preloadHeaderMenus() {
  void import("./header-menus");
}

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
  const [themeActivated, setThemeActivated] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [localeActivated, setLocaleActivated] = useState(false);
  const [localeOpen, setLocaleOpen] = useState(false);
  const [menuActivated, setMenuActivated] = useState(false);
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

  const themeFallback = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t("theme")}
      aria-haspopup="menu"
      aria-expanded={themeOpen}
      onMouseEnter={preloadHeaderMenus}
      onFocus={preloadHeaderMenus}
      onClick={() => {
        setThemeActivated(true);
        setThemeOpen(true);
      }}
    >
      {resolvedTheme === "dark" ? <MoonIcon /> : <SunIcon />}
    </Button>
  );

  const localeFallback = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t("language")}
      aria-haspopup="menu"
      aria-expanded={localeOpen}
      onMouseEnter={preloadHeaderMenus}
      onFocus={preloadHeaderMenus}
      onClick={() => {
        setLocaleActivated(true);
        setLocaleOpen(true);
      }}
    >
      <GlobeIcon />
    </Button>
  );

  const menuFallback = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t("open_menu")}
      aria-haspopup="dialog"
      aria-expanded={menuOpen}
      onMouseEnter={preloadHeaderMenus}
      onFocus={preloadHeaderMenus}
      onClick={() => {
        setMenuActivated(true);
        setMenuOpen(true);
      }}
    >
      <MenuIcon />
    </Button>
  );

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

          {themeActivated ? (
            <Suspense fallback={themeFallback}>
              <LazyThemeDropdown
                open={themeOpen}
                onOpenChange={setThemeOpen}
                themePreference={themePreference}
                resolvedTheme={resolvedTheme}
                onThemeChange={onThemeChange}
              />
            </Suspense>
          ) : (
            themeFallback
          )}

          {localeActivated ? (
            <Suspense fallback={localeFallback}>
              <LazyLocaleDropdown
                open={localeOpen}
                onOpenChange={setLocaleOpen}
                locale={locale}
                locales={VISIBLE_LOCALES}
                onLocaleChange={onLocaleChange}
              />
            </Suspense>
          ) : (
            localeFallback
          )}

          {user ? (
            <AccountMenu user={user} locale={locale} onLogout={onLogout} />
          ) : (
            !hideAuthActions && <LoginButton locale={locale} />
          )}
        </div>

        <div className="flex shrink-0 items-center md:hidden">
          {menuActivated ? (
            <Suspense fallback={menuFallback}>
              <LazyMobileNavSheet
                open={menuOpen}
                onOpenChange={setMenuOpen}
                locale={locale}
                locales={VISIBLE_LOCALES}
                navItems={navItems}
                currentSection={currentSection}
                hideAuthActions={hideAuthActions}
                themePreference={themePreference}
                user={user}
                onThemeChange={onThemeChange}
                onLocaleChange={onLocaleChange}
                onLogout={onLogout}
              />
            </Suspense>
          ) : (
            menuFallback
          )}
        </div>
      </div>
    </header>
  );
}
