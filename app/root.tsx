import {
  isRouteErrorResponse,
  Links,
  type LinksFunction,
  type LoaderFunction,
  Meta,
  type MetaFunction,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useNavigate,
  useRouteError,
} from "react-router";
import zhCN from "antd/locale/zh_CN";
import enUS from "antd/locale/en_US";
import MainLayout from "./components/layout/main";
import { StyleProvider } from "@ant-design/cssinjs";
import appCss from "./styles/app.css?url";
import i18next from "./i18next.server";
import { useTranslation } from "react-i18next";
import { UserContext } from "./context-manager";
import { useEffect, useState } from "react";
import { parseCookie } from "./utils/cookie";
import { authenticator } from "./services/auth.server";
import { Alert, Button, ConfigProvider, message } from "antd";
import { appTheme } from "./utils/antd-theme";
import NavigationProcess from "./components/NavigationProcess/NavigationProcess";
import prisma from "./db.server";
import { UserAuth } from "./services/user.server.ts";
import { ossFileUrl } from "./utils/utils.server";
import { getLocale } from "./utils/i18n";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { ShareAltOutlined } from "@ant-design/icons";
import copy from "copy-to-clipboard";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: appCss },
];

export const loader = async ({ request }: { request: Request }) => {
  // 根据路径设置语言
  let locale = getLocale(request);
  if (!locale) {
    locale = await i18next.getLocale(request);
  }
  const cookieHeader = request.headers.get("Cookie");
  // 首次访问没有 darkMode cookie 时，用客户端色彩偏好 hint 决定深色，
  // 否则 SSR 先渲染浅色、客户端 useEffect 再切成深色，会白闪一下。
  // 需要 server.mjs 回 Accept-CH: Sec-CH-Prefers-Color-Scheme 才会带上。
  const prefersDark =
    request.headers.get("Sec-CH-Prefers-Color-Scheme") === "dark";
  let darkMode = prefersDark ? "dark" : "";
  let styleMode = "";
  let closeNotice = false;
  if (cookieHeader) {
    const cookie = parseCookie(cookieHeader);
    darkMode = cookie.darkMode ? cookie.darkMode : darkMode;
    styleMode = cookie.styleMode ? cookie.styleMode : "";
    closeNotice = cookie.closeNotice ? true : false;
  }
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
    darkMode: darkMode || "light",
    styleMode: styleMode || "auto",
    user,
    i18n: {
      home_subtitle: t("home_subtitle"),
      home_page_description: t("home_page_description"),
      home_page_keyword: t("home_page_keyword"),
    },
    closeNotice,
  };
};

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  return [{ title: (loaderData?.i18n?.home_subtitle || "") + " - DSP2B" }];
};

export let handle = {
  // In the handle export, we can add a i18n key with namespaces our route
  // will need to load. This key can be a single string or an array of strings.
  // TIP: In most cases, you should set this to your defaultNS from your i18n config
  // or if you did not set one, set it to the i18next default namespace "translation"
  i18n: "common",
};

export default function App() {
  const loaderData = useLoaderData<typeof loader>();
  const { locale, darkMode, styleMode, user } = loaderData;
  const location = useLocation();
  const { i18n, t } = useTranslation();
  const [closeNotice, setCloseNotice] = useState(loaderData.closeNotice);
  const [userContext, setUserContext] = useState<{
    locale: string;
    darkMode: "light" | "dark";
    styleMode: "light" | "dark" | "auto";
    user?: UserAuth;
  }>({
    locale,
    darkMode: darkMode === "dark" ? "dark" : "light",
    styleMode:
      styleMode === "dark" || styleMode === "light" ? styleMode : "auto",
    user: user ?? undefined,
  });
  const navigate = useNavigate();

  useEffect(() => {
    if (i18n.language !== userContext.locale) {
      i18n.changeLanguage(userContext.locale);
    }
  }, [userContext.locale, i18n]);

  dayjs.locale(locale.toLocaleLowerCase());
  dayjs.extend(relativeTime);

  return (
    <html lang={locale} dir={i18n.dir()}>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1"
        ></meta>
        <Meta />
        <meta
          name="description"
          content={loaderData.i18n.home_page_description}
        />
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
      <body className={userContext.darkMode == "dark" ? "dark" : ""}>
        {/* StyleProvider 要在 ConfigProvider 外层：
            - ConfigProvider 从 cssinjs context 读 layer，这样图标（@ant-design/icons）
              的 zeroRuntime 才生效，不会再自己插一份 `.anticon` 样式；
            - 不指定 container，客户端 cssinjs 默认写进 <head>，能按 data-css-hash
              复用 SSR 内联进来的 <style> 标签。 */}
        <StyleProvider layer>
          <ConfigProvider
            locale={userContext.locale == "zh-CN" ? zhCN : enUS}
            theme={appTheme(userContext.darkMode == "dark")}
          >
            <UserContext.Provider
              value={{
                darkMode: userContext.darkMode,
                styleMode: userContext.styleMode,
                locale: userContext.locale,
                user: userContext.user,
              }}
            >
              {!closeNotice && (
                <Alert
                  title={
                    <>
                      {t("new_feature")}
                      <Button
                        href="https://www.bilibili.com/video/BV1Ku4m1A7ef/"
                        type="link"
                        target="_blank"
                        size="small"
                      >
                        {t("demo_video")}
                      </Button>
                      {t("new_feature_end") + t("notice_2")}
                      <Button
                        type="link"
                        icon={<ShareAltOutlined />}
                        size="small"
                        onClick={() => {
                          copy(
                            t("home_subtitle") + "\n" + window.location.href
                          );
                          message.success(t("copy_share_url_success"));
                        }}
                      >
                        {t("click_share")}
                      </Button>
                      {t("notice_3")}
                    </>
                  }
                  type="info"
                  banner
                  closable
                  onClose={() => {
                    setCloseNotice(true);
                    document.cookie = "closeNotice=true;path=/";
                  }}
                />
              )}
              <NavigationProcess />
              <MainLayout
                locale={userContext.locale}
                onChange={async (param) => {
                  if (param.locale != userContext.locale) {
                    navigate(
                      {
                        pathname: location.pathname.replace(
                          "/" + userContext.locale,
                          "/" + param.locale
                        ),
                      },
                      { replace: true }
                    );
                  }
                  setUserContext({
                    locale: param.locale,
                    darkMode: param.darkMode === "dark" ? "dark" : "light",
                    styleMode:
                      param.styleMode === "dark" || param.styleMode === "light"
                        ? param.styleMode
                        : "auto",
                    user: user ?? undefined,
                  });
                  document.cookie = "darkMode=" + param.darkMode + ";path=/";
                  document.cookie = "styleMode=" + param.styleMode + ";path=/";
                }}
                onLogout={() => {
                  setUserContext({
                    locale: userContext.locale,
                    darkMode: userContext.darkMode,
                    styleMode: userContext.styleMode,
                    user: undefined,
                  });
                }}
              >
                <Outlet />
              </MainLayout>
            </UserContext.Provider>
          </ConfigProvider>
        </StyleProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  let title = "Application Error";
  let detail = "Something went wrong.";
  if (isRouteErrorResponse(error)) {
    title = `${error.status} ${error.statusText || ""}`.trim();
    detail =
      typeof error.data === "string"
        ? error.data
        : error.data?.msg || error.statusText || detail;
  } else if (error instanceof Error) {
    detail = error.message;
  }
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} - DSP2B</title>
        <Links />
      </head>
      <body className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-gray-600">{detail}</p>
          <a
            href="/"
            className="inline-block rounded bg-blue-600 px-4 py-2 text-white"
          >
            Back to Home
          </a>
        </div>
        <Scripts />
      </body>
    </html>
  );
}
