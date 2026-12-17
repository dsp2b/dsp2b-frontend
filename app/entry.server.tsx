import type { EntryContext, RouterContextProvider } from "react-router";
import { ServerRouter } from "react-router";
import { renderToString, renderToPipeableStream } from "react-dom/server";
import { PassThrough, Transform } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { createReadableStreamFromReadable } from "@react-router/node";
import { createCache, extractStyle, StyleProvider } from "@ant-design/cssinjs";
import hash from "@emotion/hash";
import { createInstance } from "i18next";
import type { i18n as I18nInstance } from "i18next";
import i18next from "./i18next.server";
import { I18nextProvider, initReactI18next } from "react-i18next";
import Backend from "i18next-fs-backend";
import i18n from "./i18n";
import { resolve } from "node:path";
import { getLocale } from "./utils/i18n";

const ABORT_DELAY = 5_000;

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  loadContext: RouterContextProvider
) {
  const instance = await createI18nInstance(request, routerContext);

  // antd 样式（组件规则 + `--ant-*` 变量定义）必须跟着 HTML 一起到浏览器：
  // 否则首屏到 hydration 之间 antd 组件拿不到 token，页面会“破乱”一下。
  // cssinjs 只能收集“渲染过什么”，所以先渲染一遍拿样式，再渲染真正要发的响应。
  const cache = createCache();
  const antdStyles = extractAntdStyles(cache, request.url, routerContext, instance);

  // 第二趟用 renderToPipeableStream：React Router 的 hydration 数据靠这条流
  // （`streamController.close()`）传递，换成 renderToString 客户端会永远等不到
  // 数据、hydration 挂住。样式在 `</head>` 前插进流里（渲染阻塞，首屏即正确）。
  const tree = (
    // layer 与客户端 root.tsx 里的 <StyleProvider layer> 保持一致，
    // 两边算出的 hash 才能对上，客户端才会复用内联的 <style>。
    <StyleProvider cache={cache} layer>
      <I18nextProvider i18n={instance}>
        <ServerRouter context={routerContext} url={request.url} />
      </I18nextProvider>
    </StyleProvider>
  );

  const injector = createStyleInjector(antdStyles);

  return new Promise((resolve, reject) => {
    let shellRendered = false;
    const { pipe, abort } = renderToPipeableStream(tree, {
      onShellReady() {
        shellRendered = true;
        const body = new PassThrough();
        const stream = createReadableStreamFromReadable(body);

        responseHeaders.set("Content-Type", "text/html");

        pipe(injector);
        injector.pipe(body);

        resolve(
          new Response(stream, {
            headers: responseHeaders,
            status: responseStatusCode,
          })
        );
      },
      onShellError(error: unknown) {
        reject(error);
      },
      onError(error: unknown) {
        responseStatusCode = 500;
        if (shellRendered) {
          console.error(error);
        }
      },
    });

    setTimeout(abort, ABORT_DELAY);
  });
}

/**
 * 第一趟渲染只为了把 antd 样式收集进 cache。
 *
 * 注意要摘掉 `serverHandoffStream`：ServerRouter 里的 StreamTransfer 会在渲染时
 * 直接 `reader.read()`，第一趟把它读掉第二趟就没数据可推了（客户端 hydration 会一直
 * 等 `streamController.close()`）。renderMeta 也换成新对象，避免脚本只渲染一次这类
 * 一次性状态在第一趟被标记。
 */
function extractAntdStyles(
  cache: ReturnType<typeof createCache>,
  url: string,
  routerContext: EntryContext,
  instance: I18nInstance
): string {
  const probeContext: EntryContext = {
    ...routerContext,
    serverHandoffStream: undefined,
    renderMeta: {},
  };

  renderToString(
    <StyleProvider cache={cache} layer>
      <I18nextProvider i18n={instance}>
        <ServerRouter context={probeContext} url={url} />
      </I18nextProvider>
    </StyleProvider>
  );

  // 保持 `<style data-css-hash="…">` 的形式（不要 plain）：客户端 hydration 时
  // cssinjs 会按 `data-css-hash` 找到这些标签就地复用，不再多插一份样式；
  // 结尾那个 `.data-ant-cssinjs-cache-path{content:"…"}` 映射表还会让客户端直接
  // 跳过已内联的组件规则。所有 `--ant-*` 变量块也在这串标签里。
  return alignTokenBlockHash(extractStyle(cache));
}

/**
 * cssinjs 自身有一处前后不一致：`extractStyle` 给 token 变量块（`--ant-*` 那一大块）
 * 写的是 `realToken._tokenKey` 作 `data-css-hash`，而客户端 `useCacheToken()` 注入时用的
 * key 是 `hash("css-var-" + cssVar.key)`。对不上的话客户端会为同一个 13KB 变量块再插一个
 * `<style>`。这里把服务端那块的 hash 改成客户端期望的值，`updateCSS` 就会就地复用。
 * （组件级变量块、组件规则、图标重置样式的 hash 两边本来就一致，不动。）
 */
function alignTokenBlockHash(css: string): string {
  return css.replace(
    /<style([^>]*)>([\s\S]*?)<\/style>/g,
    (whole: string, attrs: string, content: string) => {
      const tokenKey = /data-token-hash="([^"]+)"/.exec(attrs)?.[1];
      const cssHash = /data-css-hash="([^"]+)"/.exec(attrs)?.[1];
      if (!tokenKey || !cssHash) return whole;
      // 基础 token 块的选择器就是 `.{cssVarKey}{`，组件级变量块是 `.{cssVarKey}.ant-xx{`
      if (!content.startsWith(`.${tokenKey}{`)) return whole;
      const expected = hash(`css-var-${tokenKey}`);
      if (cssHash === expected) return whole;
      return `<style${attrs.replace(
        `data-css-hash="${cssHash}"`,
        `data-css-hash="${expected}"`
      )}>${content}</style>`;
    }
  );
}

/**
 * 在流里的 `</head>` 前插入样式。`</head>` 可能被拆在多个 chunk 里，
 * 所以没找到之前先攒着（head 就几十~两百 KB，攒一会儿无所谓）。
 */
function createStyleInjector(styleTags: string) {
  const decoder = new StringDecoder("utf8");
  let buffered = "";
  let flushed = false;

  return new Transform({
    transform(chunk, _encoding, callback) {
      if (flushed) {
        callback(null, chunk);
        return;
      }
      buffered += decoder.write(chunk);
      const index = buffered.indexOf("</head>");
      if (index === -1) {
        callback();
        return;
      }
      flushed = true;
      const out = buffered.slice(0, index) + styleTags + buffered.slice(index);
      buffered = "";
      callback(null, out);
    },
    flush(callback) {
      const tail = decoder.end();
      if (!flushed && buffered) {
        flushed = true;
        callback(null, buffered + tail);
        return;
      }
      callback(null, tail || undefined);
    },
  });
}

async function createI18nInstance(
  request: Request,
  routerContext: EntryContext
): Promise<I18nInstance> {
  const instance = createInstance();
  const lng = getLocale(request);
  const ns = i18next.getRouteNamespaces(routerContext);

  await instance
    .use(initReactI18next)
    .use(Backend)
    .init({
      ...i18n,
      lng,
      ns,
      backend: { loadPath: resolve("./public/locales/{{lng}}/{{ns}}.json") },
    });

  return instance;
}
