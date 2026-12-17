process.env.NODE_ENV = process.env.NODE_ENV ?? "production";

const [
  { default: compression },
  { default: express },
  { createRequestHandler },
  build,
] = await Promise.all([
  import("compression"),
  import("express"),
  import("@react-router/express"),
  import("./build/server/index.js"),
]);

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const HOST = process.env.HOST;

// 匿名 HTML 文档允许 CDN 短期缓存
const ANONYMOUS_HTML_CACHE_CONTROL =
  "public, s-maxage=60, stale-while-revalidate=300";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// 让浏览器在请求头里带上 Sec-CH-Prefers-Color-Scheme，
// app/root.tsx 的 loader 在没有 darkMode cookie 时用它决定 SSR 的深/浅色，
// 避免首次访问先渲染浅色再被客户端切深色的白闪。
// Critical-CH 会在首屏渲染前以该 hint 重发请求，Cloudflare 后面需要允许该头透传。
app.use((req, res, next) => {
  res.setHeader("Accept-CH", "Sec-CH-Prefers-Color-Scheme");
  res.setHeader("Critical-CH", "Sec-CH-Prefers-Color-Scheme");
  next();
});

app.use(compression());

/**
 * 从 writeHead 的可选参数里取出 headers 参数（对象或 [key, value] 数组形式）。
 */
function pickWriteHeadHeaders(args) {
  const last = args.length ? args[args.length - 1] : undefined;
  if (!last || typeof last !== "object") return undefined;
  return last;
}

/**
 * 大小写不敏感地读一个响应头，先看 res（react-router 用 res.append 设置头），
 * 再看 writeHead 传入的 headers 参数。
 */
function readHeader(res, headers, name) {
  const fromRes = res.getHeader(name);
  if (fromRes !== undefined) {
    return Array.isArray(fromRes) ? String(fromRes[0]) : String(fromRes);
  }
  if (!headers) return undefined;
  if (Array.isArray(headers)) {
    const hit = headers.find(
      (pair) => Array.isArray(pair) && String(pair[0]).toLowerCase() === name
    );
    return hit ? String(hit[1]) : undefined;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) {
      return Array.isArray(value) ? String(value[0]) : String(value);
    }
  }
  return undefined;
}

/**
 * 给 HTML 文档补 Vary，并在“匿名 + 200 + 无 Set-Cookie”时加 CDN 缓存头。
 *
 * react-router 的 express handler 直接往 res 里写（res.status/res.append），
 * 这里拿不到最终的 Response 对象，所以在 writeHead 落盘前按实际状态码、
 * 实际响应头做判断。显式设置了 Cache-Control 的响应不覆盖。
 */
function htmlCacheHeaders(req, res, next) {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const accept = req.get("accept") || "";
  if (!accept.includes("text/html")) return next();
  // 客户端路由导航的数据请求（.data / ?_data=）不缓存
  if (req.path.endsWith(".data") || req.query._data !== undefined) {
    return next();
  }

  const anonymous = !req.get("cookie");
  const originalWriteHead = res.writeHead;

  res.writeHead = function (statusCode, ...args) {
    const headers = pickWriteHeadHeaders(args);
    const contentType = readHeader(this, headers, "content-type") || "";
    if (contentType.includes("text/html")) {
      // 页面内容依赖 Cookie（登录态 / darkMode / styleMode）与色彩偏好 hint
      const vary = readHeader(this, headers, "vary");
      const varyValues = vary
        ? vary.split(",").map((v) => v.trim().toLowerCase())
        : [];
      const missing = [
        "Cookie",
        "Sec-CH-Prefers-Color-Scheme",
        "Accept-Language",
      ].filter((value) => !varyValues.includes(value.toLowerCase()));
      if (missing.length) {
        this.setHeader(
          "Vary",
          vary ? `${vary}, ${missing.join(", ")}` : missing.join(", ")
        );
      }

      const cacheable =
        anonymous &&
        statusCode === 200 &&
        !readHeader(this, headers, "set-cookie") &&
        !readHeader(this, headers, "cache-control");
      if (cacheable) {
        this.setHeader("Cache-Control", ANONYMOUS_HTML_CACHE_CONTROL);
      }
    }
    return originalWriteHead.call(this, statusCode, ...args);
  };

  next();
}

app.use(htmlCacheHeaders);

app.use(
  "/assets",
  express.static("build/client/assets", { immutable: true, maxAge: "1y" })
);
app.use(express.static("build/client", { maxAge: "1h" }));

app.all(
  "/{*splat}",
  createRequestHandler({
    build,
    mode: process.env.NODE_ENV,
  })
);

const onListen = () => {
  console.log(`[server] listening on http://${HOST || "localhost"}:${PORT}`);
};

if (HOST) {
  app.listen(PORT, HOST, onListen);
} else {
  app.listen(PORT, onListen);
}
