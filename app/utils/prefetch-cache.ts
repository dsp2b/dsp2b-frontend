/**
 * 预取（悬停链接时浏览器提前发的请求）的数据允许浏览器自己留 10 秒，紧接着的点击直接用，不再请求一次。
 * private 不让 CDN 缓存；普通请求不加，登录、点赞后刷新拿到的仍是最新数据。
 */
export function setPrefetchCache(request: Request, response: Response): Response {
  const purpose =
    request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "";
  if (
    request.method === "GET" &&
    purpose.includes("prefetch") &&
    response.ok &&
    !response.headers.has("cache-control") &&
    !response.headers.has("set-cookie")
  ) {
    response.headers.set("cache-control", "private, max-age=10");
  }
  return response;
}
