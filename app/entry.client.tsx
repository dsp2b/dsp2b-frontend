import { HydratedRouter } from "react-router/dom";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import i18n from "./i18n";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import Backend from "i18next-http-backend";
import { localeLoadPath } from "./utils/locales";

declare global {
  interface Window {
    __reactRouterManifest?: { version?: string };
    __reactRouterRouteModules?: Record<
      string,
      { handle?: { i18n?: string | string[] } } | undefined
    >;
  }
}

function getInitialNamespaces(): string[] {
  const namespaces = new Set<string>();
  const modules = window.__reactRouterRouteModules ?? {};
  for (const mod of Object.values(modules)) {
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
}

async function hydrate() {
  await i18next
    .use(initReactI18next)
    .use(LanguageDetector)
    .use(Backend)
    .init({
      ...i18n,
      ns: getInitialNamespaces(),
      backend: {
        loadPath: localeLoadPath(window.__reactRouterManifest?.version),
      },
      detection: {
        order: ["htmlTag"],
        caches: [],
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

if (window.requestIdleCallback) {
  window.requestIdleCallback(hydrate);
} else {
  window.setTimeout(hydrate, 1);
}
