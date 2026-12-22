export const I18N_BOOTSTRAP_SCRIPT_ID = "__dsp2b-i18n";

export interface I18nBootstrapPayload {
  lng: string;
  resources: Record<string, Record<string, Record<string, unknown>>>;
}

/**
 * 从当前已加载的 i18next 实例提取指定语言和命名空间的资源对象。
 */
export function extractI18nResources(
  i18n: { getResourceBundle: (lng: string, ns: string) => unknown },
  lng: string,
  namespaces: readonly string[]
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const ns of namespaces) {
    const bundle = i18n.getResourceBundle(lng, ns);
    if (bundle && typeof bundle === "object" && !Array.isArray(bundle)) {
      out[ns] = bundle as Record<string, unknown>;
    }
  }
  return out;
}

/**
 * 安全序列化为内联 JSON，转义可能提前闭合 <script> 或破坏 JS 解析的字符。
 */
export function serializeI18nBootstrap(
  lng: string,
  nsResources: Record<string, Record<string, unknown>>
): string {
  const payload: I18nBootstrapPayload = {
    lng,
    resources: {
      [lng]: nsResources,
    },
  };
  return JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * 解析客户端读取到的内联翻译数据；缺失或格式异常时返回 null，由后端按需回退拉取。
 */
export function parseI18nBootstrap(
  raw: string | null | undefined
): I18nBootstrapPayload | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.lng !== "string" || !obj.lng) {
    return null;
  }
  if (
    !obj.resources ||
    typeof obj.resources !== "object" ||
    Array.isArray(obj.resources)
  ) {
    return null;
  }
  const lngBundles = (obj.resources as Record<string, unknown>)[obj.lng];
  if (!lngBundles || typeof lngBundles !== "object" || Array.isArray(lngBundles)) {
    return null;
  }
  return {
    lng: obj.lng,
    resources: obj.resources as Record<
      string,
      Record<string, Record<string, unknown>>
    >,
  };
}

/**
 * zh-CN 与 en 的键由测试保证一一对应，无需在首屏额外拉取 en 作为回退；
 * 仅对未完整翻译的伪语言/未知语言回退到 en。
 */
export function clientFallbackLng(): Record<string, string[]> {
  return {
    "zh-CN": [],
    en: [],
    default: ["en"],
  };
}
