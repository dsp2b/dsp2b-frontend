import { createCookie, type EntryContext } from "react-router";
import { createInstance, type TFunction } from "i18next";
import Backend from "i18next-fs-backend";
import { resolve } from "node:path";
import i18n from "./i18n.ts";

export const langCookie = createCookie("i18next", {
  path: "/",
});

function matchSupportedLocale(candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  const normalized = candidate.trim().toLowerCase();
  for (const supported of i18n.supportedLngs) {
    if (supported.toLowerCase() === normalized) return supported;
  }
  const base = normalized.split("-")[0];
  for (const supported of i18n.supportedLngs) {
    if (supported.toLowerCase().split("-")[0] === base) return supported;
  }
  return null;
}

export function detectLocaleFromHeader(acceptLanguage: string | null): string | null {
  if (!acceptLanguage) return null;
  const parts = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const qParam = params.find((p) => p.trim().startsWith("q="));
      const q = qParam ? Number.parseFloat(qParam.trim().slice(2)) : 1;
      return { tag: tag.trim(), q: Number.isNaN(q) ? 0 : q };
    })
    .filter((p) => p.tag && p.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const { tag } of parts) {
    const matched = matchSupportedLocale(tag);
    if (matched) return matched;
  }
  return null;
}

function localeOfPath(pathname: string): string | null {
  const segment = pathname.split("/")[1]?.replace(/\.data$/, "").toLowerCase();
  return i18n.supportedLngs.find((l) => l.toLowerCase() === segment) ?? null;
}

// 文字跟随当前页面的语言，而不是浏览器语言：先看请求地址；接口地址里没有语言，
// 再看是从哪个页面发起的（同站 Referer）
export function detectLocaleFromPage(request: Request): string | null {
  const url = new URL(request.url);
  const fromUrl = localeOfPath(url.pathname);
  if (fromUrl) return fromUrl;
  try {
    const from = new URL(request.headers.get("Referer") ?? "");
    const host = request.headers.get("Host") ?? url.host;
    return from.host === host ? localeOfPath(from.pathname) : null;
  } catch {
    return null;
  }
}

const i18nextServer = {
  async getLocale(request: Request): Promise<string> {
    const fromPage = detectLocaleFromPage(request);
    if (fromPage) return fromPage;

    const cookieLocale = await langCookie.parse(request.headers.get("Cookie"));
    const fromCookie = matchSupportedLocale(
      typeof cookieLocale === "string" ? cookieLocale : null
    );
    if (fromCookie) return fromCookie;

    const fromHeader = detectLocaleFromHeader(
      request.headers.get("Accept-Language")
    );
    if (fromHeader) return fromHeader;

    return i18n.fallbackLng;
  },

  getRouteNamespaces(context: EntryContext): string[] {
    const namespaces = new Set<string>();
    const matches = context.staticHandlerContext?.matches ?? [];
    for (const match of matches) {
      const mod = context.routeModules?.[match.route.id] as
        | { handle?: { i18n?: string | string[] } }
        | undefined;
      const handleI18n = mod?.handle?.i18n;
      if (typeof handleI18n === "string") {
        namespaces.add(handleI18n);
      } else if (Array.isArray(handleI18n)) {
        for (const ns of handleI18n) namespaces.add(ns);
      }
    }
    if (namespaces.size === 0) {
      namespaces.add(i18n.defaultNS);
    }
    return Array.from(namespaces);
  },

  async getFixedT(
    requestOrLocale: Request | string,
    ns: string | string[] = i18n.defaultNS
  ): Promise<TFunction> {
    const lng =
      typeof requestOrLocale === "string"
        ? requestOrLocale
        : await this.getLocale(requestOrLocale);
    const namespaces = Array.isArray(ns) ? ns : [ns];
    const instance = createInstance();
    await instance.use(Backend).init({
      ...i18n,
      lng,
      ns: namespaces,
      backend: {
        loadPath: resolve("./public/locales/{{lng}}/{{ns}}.json"),
      },
    });
    return instance.getFixedT(lng, namespaces[0]);
  },
};

export default i18nextServer;
