export type JsonBody =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; reason: "too_large" | "invalid" };

/**
 * 读取 JSON 对象请求体，超过 maxBytes 就停。
 * 声明的长度已经超限时一个字节也不读；没有声明长度时边读边数。
 */
export async function readJsonObject(
  request: Request,
  maxBytes: number
): Promise<JsonBody> {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return { ok: false, reason: "too_large" };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = request.body?.getReader();
    for (;;) {
      const part = await reader?.read();
      if (!part || part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) {
        // 不能 cancel：那会直接断开连接，浏览器收不到 413。响应发出后 Node 会丢弃剩余内容
        return { ok: false, reason: "too_large" };
      }
      chunks.push(part.value);
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return { ok: true, value: value as Record<string, unknown> };
    }
  } catch {
    // 传输中断，或者不是合法的 JSON
  }
  return { ok: false, reason: "invalid" };
}
