import {
  Links,
  type LinksFunction,
  matchRoutes,
  Meta,
  type MetaFunction,
  type MiddlewareFunction,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useNavigate,
  useParams,
  useRevalidator,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { useEffect, useState } from "react";
import i18nextClient from "i18next";
import { useTranslation } from "react-i18next";
import MainLayout from "./components/layout/main";
import { ErrorView } from "./components/layout/error-view";
import NavigationProcess from "./components/NavigationProcess/NavigationProcess";
import appCss from "./styles/app.css?url";
import i18next from "./i18next.server";
import i18nConfig from "./i18n";
import { UserContext } from "./context-manager";
import { parseCookie } from "./utils/cookie";
import { authenticator } from "./services/auth.server";
import prisma from "./db.server";
import { UserAuth } from "./services/user.server.ts";
import { ossFileUrl } from "./utils/utils.server";
import { getLocale, getLocaleByURL } from "./utils/i18n";
import {
  I18N_BOOTSTRAP_SCRIPT_ID,
  extractI18nResources,
  serializeI18nBootstrap,
} from "./utils/i18n-bootstrap";
import { preloadI18nForNavigation } from "./utils/i18n-preload";
import { switchLocalePath } from "./utils/nav";
import {
  RESOLVED_THEME_COOKIE,
  THEME_CLASS,
  THEME_COOKIE,
  parseThemePreference,
  resolveTheme,
  serializeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "./utils/theme";

const COOKIE_MAX_AGE_YEAR = 60 * 60 * 24 * 365;

// 在样式表加载前根据 cookie 与系统偏好设置 <html>.dark，避免 Firefox/Safari 首屏主题闪烁
const THEME_INIT_SCRIPT = `(function(){try{var c=document.cookie,m=c.match(/(?:^|;\\s*)${THEME_COOKIE}=([^;]+)/),p=m?decodeURIComponent(m[1]):"auto";var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;if(d){r.classList.add("${THEME_CLASS}");r.style.colorScheme="dark";}else{r.classList.remove("${THEME_CLASS}");r.style.colorScheme="light";}}catch(e){}})();`;

function writeThemeCookies(
  preference: ThemePreference,
  resolved: ResolvedTheme
) {
  const attrs = `;path=/;max-age=${COOKIE_MAX_AGE_YEAR};SameSite=Lax`;
  document.cookie = `${RESOLVED_THEME_COOKIE}=${resolved}${attrs}`;
  document.cookie = `${THEME_COOKIE}=${serializeThemePreference(preference)}${attrs}`;
}

function applyThemeClasses(resolved: ResolvedTheme) {
  const isDark = resolved === "dark";
  document.documentElement.classList.toggle(THEME_CLASS, isDark);
  document.documentElement.style.colorScheme = resolved;
}

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: appCss },
];

export const loader = async ({ request }: { request: Request }) => {
  let locale = getLocale(request);
  if (!locale) {
    locale = await i18next.getLocale(request);
  }
  const cookieHeader = request.headers.get("Cookie");
  const cookie = cookieHeader ? parseCookie(cookieHeader) : {};
  const themePreference = parseThemePreference(cookie[THEME_COOKIE]);
  const chScheme = request.headers.get("Sec-CH-Prefers-Color-Scheme");
  const systemDark =
    chScheme === "dark"
      ? true
      : chScheme === "light"
        ? false
        : cookie[RESOLVED_THEME_COOKIE] === "dark";
  const resolvedTheme = resolveTheme(themePreference, systemDark);

  let user: UserAuth | null = await authenticator.isAuthenticated(request);
  const t = await i18next.getFixedT(locale || "en");
  if (user) {
    const m = await prisma.user.findUnique({
      where: {
        id: user.id,
      },
      select: {
        id: true,
        username: true,
        avatar: true,
      },
    });
    if (!m) {
      user = null;
    } else {
      user.avatar = ossFileUrl(m.avatar);
    }
  }

  return {
    locale,
    darkMode: resolvedTheme,
    styleMode: serializeThemePreference(themePreference),
    themePreference,
    user,
    i18n: {
      home_subtitle: t("home_subtitle"),
      home_page_description: t("home_page_description"),
      home_page_keyword: t("home_page_keyword"),
    },
  };
};

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const tags: Array<{ title: string } | { name: string; content: string }> = [
    { title: (loaderData?.i18n?.home_subtitle || "") + " - DSP2B" },
  ];
  if (loaderData?.i18n?.home_page_description) {
    tags.push({
      name: "description",
      content: loaderData.i18n.home_page_description,
    });
  }
  return tags;
};

export let handle = {
  i18n: ["common", "ui", "shell"],
};

// 站内跳转与语言切换提交前预加载目标路由的 handle.i18n 命名空间，避免新页面首帧露出原始键名
export const clientMiddleware: MiddlewareFunction[] = [
  async ({ request }, next) => {
    if (request.method !== "GET" || typeof window === "undefined") {
      return next();
    }
    const router = window.__reactRouterDataRouter;
    const matches = router?.routes
      ? matchRoutes(
          router.routes,
          new URL(request.url).pathname,
          router.basename
        )
      : null;
    if (!matches || matches.length === 0) {
      return next();
    }
    const targetLocale = getLocaleByURL(request.url) || undefined;
    const preload = preloadI18nForNavigation({
      i18n: i18nextClient,
      matches,
      routeModules: window.__reactRouterRouteModules,
      fallbackNS: i18nConfig.defaultNS,
      targetLocale,
    });
    await Promise.all([next(), preload]);
  },
];

export default function App() {
  const loaderData = useLoaderData<typeof loader>();
  const location = useLocation();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { i18n } = useTranslation();

  const [locale, setLocale] = useState(loaderData.locale);
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    loaderData.themePreference
  );
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(
    loaderData.darkMode
  );
  const [user, setUser] = useState<UserAuth | undefined>(
    loaderData.user ?? undefined
  );

  // 路由切换或重新加载后同步 loader 数据
  useEffect(() => {
    setLocale(loaderData.locale);
  }, [loaderData.locale]);

  useEffect(() => {
    setUser(loaderData.user ?? undefined);
  }, [loaderData.user]);

  useEffect(() => {
    if (i18n.language !== locale) {
      i18n.changeLanguage(locale);
    }
  }, [locale, i18n]);

  // 跟随系统主题并实时监听系统切换
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = (systemDark: boolean) => {
      const next = resolveTheme(themePreference, systemDark);
      setResolvedTheme(next);
      applyThemeClasses(next);
      if (themePreference === "system") {
        writeThemeCookies("system", next);
      }
    };

    sync(media.matches);
    if (themePreference !== "system") {
      return;
    }

    const onChange = (e: MediaQueryListEvent) => sync(e.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themePreference]);

  const handleThemeChange = (nextPreference: ThemePreference) => {
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const nextResolved = resolveTheme(nextPreference, systemDark);
    setThemePreference(nextPreference);
    setResolvedTheme(nextResolved);
    applyThemeClasses(nextResolved);
    writeThemeCookies(nextPreference, nextResolved);
  };

  const handleLocaleChange = (nextLocale: string) => {
    if (nextLocale === locale) return;
    const target = switchLocalePath(
      location.pathname,
      location.search,
      location.hash,
      nextLocale
    );
    // 由 clientMiddleware 在目标语言命名空间加载完成后再切换，避免切语言瞬间露出原始键名
    navigate(target, { replace: true });
  };

  const styleMode =
    themePreference === "system" ? "auto" : themePreference;

  // 仅在服务端把当前路由已加载的翻译随 HTML 下发，避免客户端水合前发起多条 /locales/*.json 请求
  let i18nBootstrapJson = "";
  if (typeof window === "undefined") {
    const storeLang = i18n.store?.data?.[locale];
    const loadedNamespaces = storeLang ? Object.keys(storeLang) : [];
    if (loadedNamespaces.length > 0) {
      i18nBootstrapJson = serializeI18nBootstrap(
        locale,
        extractI18nResources(i18n, locale, loadedNamespaces)
      );
    }
  }

  return (
    <html
      lang={locale}
      dir={i18n.dir()}
      className={resolvedTheme === "dark" ? THEME_CLASS : undefined}
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <Meta />
        <meta name="keywords" content={loaderData.i18n.home_page_keyword} />
        <Links />
        <script
          async
          src="https://www.googletagmanager.com/gtag/js?id=G-ZDGXSPENDT"
        ></script>
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
          
            gtag('config', 'G-ZDGXSPENDT');`,
          }}
        />
      </head>
      <body>
        <UserContext.Provider
          value={{
            darkMode: resolvedTheme,
            styleMode,
            locale,
            user,
          }}
        >
          <NavigationProcess />
          <MainLayout
            locale={locale}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onThemeChange={handleThemeChange}
            onLocaleChange={handleLocaleChange}
            onLogout={() => {
              setUser(undefined);
              // 立即重跑当前路由 loader，让需要登录或私有页面及时切换/跳转
              revalidator.revalidate();
            }}
          >
            <Outlet />
          </MainLayout>
        </UserContext.Provider>
        <ScrollRestoration />
        <script
          id={I18N_BOOTSTRAP_SCRIPT_ID}
          type="application/json"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: i18nBootstrapJson }}
        />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const rootData = useRouteLoaderData<typeof loader>("root");
  const { i18n } = useTranslation("shell");

  const locale =
    params.lng === "zh-CN" || params.lng === "en"
      ? params.lng
      : rootData?.locale || i18n.language || "zh-CN";
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    rootData?.themePreference ?? "system"
  );
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(
    rootData?.darkMode ?? "light"
  );

  const handleThemeChange = (nextPreference: ThemePreference) => {
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const nextResolved = resolveTheme(nextPreference, systemDark);
    setThemePreference(nextPreference);
    setResolvedTheme(nextResolved);
    applyThemeClasses(nextResolved);
    writeThemeCookies(nextPreference, nextResolved);
  };

  const handleLocaleChange = (nextLocale: string) => {
    if (nextLocale === locale) return;
    const target = switchLocalePath(
      location.pathname,
      location.search,
      location.hash,
      nextLocale
    );
    navigate(target, { replace: true });
  };

  return (
    <html
      lang={locale}
      className={resolvedTheme === "dark" ? THEME_CLASS : undefined}
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <title>DSP2B</title>
        <Links />
      </head>
      <body>
        <UserContext.Provider
          value={{
            darkMode: resolvedTheme,
            styleMode: themePreference === "system" ? "auto" : themePreference,
            locale,
            user: rootData?.user ?? undefined,
          }}
        >
          <MainLayout
            locale={locale}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onThemeChange={handleThemeChange}
            onLocaleChange={handleLocaleChange}
            // 错误页没有可重新加载的数据，整页刷新后顶栏和页面才会按未登录显示
            onLogout={() => window.location.reload()}
          >
            <ErrorView error={error} locale={locale} />
          </MainLayout>
        </UserContext.Provider>
        <Scripts />
      </body>
    </html>
  );
}
