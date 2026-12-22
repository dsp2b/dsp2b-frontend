import { lazy, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { AuthProvider } from "~/components/auth";
import { UserContext } from "~/context-manager";
import type { ResolvedTheme, ThemePreference } from "~/utils/theme";
import { SiteFooter } from "./footer";
import { SiteHeader } from "./header";
import { notify, subscribeToasterActivation } from "./notify";

const LazyToaster = lazy(() =>
  import("~/components/ui/sonner").then((m) => ({ default: m.Toaster }))
);

export default function MainLayout({
  locale,
  themePreference,
  resolvedTheme,
  onThemeChange,
  onLocaleChange,
  onLogout,
  children,
}: {
  locale: string;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onThemeChange: (preference: ThemePreference) => void;
  onLocaleChange: (nextLocale: string) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("shell");
  const { user } = useContext(UserContext);
  const location = useLocation();
  const [toasterMounted, setToasterMounted] = useState(false);

  useEffect(() => {
    return subscribeToasterActivation(() => setToasterMounted(true));
  }, []);

  useEffect(() => {
    notify.flush();
  }, [location.key]);

  return (
    <AuthProvider locale={locale}>
      <div className="ui-root flex min-h-dvh flex-col bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring"
        >
          {t("skip_to_content")}
        </a>

        <SiteHeader
          locale={locale}
          themePreference={themePreference}
          resolvedTheme={resolvedTheme}
          user={user}
          onThemeChange={onThemeChange}
          onLocaleChange={onLocaleChange}
          onLogout={onLogout}
        />

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-4 outline-none md:px-6 md:py-6"
        >
          {children}
        </main>

        <SiteFooter locale={locale} />
        {toasterMounted && (
          <Suspense fallback={null}>
            <LazyToaster />
          </Suspense>
        )}
      </div>
    </AuthProvider>
  );
}
