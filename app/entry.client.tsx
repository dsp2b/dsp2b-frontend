import { HydratedRouter } from "react-router/dom";
import type { RouteObject } from "react-router";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import i18n from "./i18n";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import Backend from "i18next-http-backend";
import { localeLoadPath } from "./utils/locales";
import { collectNamespacesFromHandles } from "./utils/i18n-preload";
import {
  I18N_BOOTSTRAP_SCRIPT_ID,
  clientFallbackLng,
  parseI18nBootstrap,
} from "./utils/i18n-bootstrap";

declare global {
  interface Window {
    __reactRouterManifest?: { version?: string };
    __reactRouterRouteModules?: Record<
      string,
      { handle?: { i18n?: string | string[] } } | undefined
    >;
    __reactRouterDataRouter?: {
      routes?: RouteObject[];
      basename?: string;
    };
  }
}

function getInitialNamespaces(): string[] {
  const modules = window.__reactRouterRouteModules ?? {};
  return collectNamespacesFromHandles(
    Object.values(modules).map((mod) => mod?.handle),
    i18n.defaultNS
  );
}

async function hydrate() {
  const bootstrapEl = document.getElementById(I18N_BOOTSTRAP_SCRIPT_ID);
  const bootstrap = parseI18nBootstrap(bootstrapEl?.textContent);
  const initialLng =
    bootstrap?.lng || document.documentElement.lang || i18n.fallbackLng;
  const initialNs = getInitialNamespaces();

  // 优先复用 SSR 内联的当前路由翻译，避免首屏水合前发起多条 /locales/*.json 请求；
  // partialBundledLanguages 保证后续客户端导航或切换语言时仍由 http-backend 按需拉取。
  await i18next
    .use(initReactI18next)
    .use(Backend)
    .init({
      ...i18n,
      lng: initialLng,
      fallbackLng: clientFallbackLng(),
      ns: initialNs,
      ...(bootstrap
        ? {
            resources: bootstrap.resources,
            partialBundledLanguages: true,
          }
        : {}),
      backend: {
        loadPath: localeLoadPath(window.__reactRouterManifest?.version),
      },
    });

  startTransition(() => {
    hydrateRoot(
      document,
      <I18nextProvider i18n={i18next}>
        <StrictMode>
          <HydratedRouter />
        </StrictMode>
      </I18nextProvider>
    );
  });
}

void hydrate();
