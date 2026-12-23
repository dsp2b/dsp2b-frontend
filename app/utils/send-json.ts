/**
 * 发送 JSON 并读取 JSON 响应，状态码不是 2xx 时同样返回内容（里面有错误说明）。
 * 断网、网关返回错误页等拿不到 JSON 对象的情况返回 null，由页面提示并保留输入。
 *
 * 保存表单不用 useFetcher：它在这些情况下会触发错误边界，整页输入都会丢失。
 */
export async function sendJson<T extends object>(
  url: string,
  method: "POST" | "PUT",
  body: unknown
): Promise<T | null> {
  try {
    const resp = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    const data: unknown = await resp.json();
    return data && typeof data === "object" ? (data as T) : null;
  } catch {
    return null;
  }
}
