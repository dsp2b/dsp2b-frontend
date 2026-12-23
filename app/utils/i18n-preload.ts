export const DEFAULT_PRELOAD_TIMEOUT_MS = 5_000;

export interface RouteMatchLike {
  handle?: unknown;
  route?: {
    id?: string;
    handle?: unknown;
    lazy?: unknown;
  };
}

export interface I18nPreloadClient {
  language?: string;
  isInitialized?: boolean;
  loadNamespaces: (ns: string | readonly string[]) => Promise<unknown>;
  changeLanguage: (lng: string) => Promise<unknown>;
}

function addHandleNamespaces(target: Set<string>, handle: unknown): void {
  if (!handle || typeof handle !== "object") return;
  const raw = (handle as { i18n?: unknown }).i18n;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed) target.add(trimmed);
    return;
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        const trimmed = item.trim();
        if (trimmed) target.add(trimmed);
      }
    }
  }
}

export function collectNamespacesFromHandles(
  handles: Iterable<unknown>,
  fallbackNS?: string
): string[] {
  const namespaces = new Set<string>();
  for (const handle of handles) {
    addHandleNamespaces(namespaces, handle);
  }
  if (namespaces.size === 0 && fallbackNS) {
    namespaces.add(fallbackNS);
  }
  return Array.from(namespaces);
}

async function resolveMatchHandle(
  match: RouteMatchLike,
  routeModules?: Record<string, { handle?: unknown } | undefined>
): Promise<unknown> {
  if (match.route?.handle !== undefined) {
    return match.route.handle;
  }
  const routeId = match.route?.id;
  if (routeId && routeModules?.[routeId]?.handle !== undefined) {
    return routeModules[routeId]?.handle;
  }
  const lazy = match.route?.lazy;
  if (lazy && typeof lazy === "object" && "handle" in lazy) {
    const lazyHandle = (lazy as { handle?: unknown }).handle;
    if (typeof lazyHandle === "function") {
      try {
        return await (lazyHandle as () => Promise<unknown>)();
      } catch {
        return undefined;
      }
    }
  }
  return match.handle;
}

export async function collectMatchNamespaces(
  matches: Iterable<RouteMatchLike>,
  options?: {
    routeModules?: Record<string, { handle?: unknown } | undefined>;
    fallbackNS?: string;
  }
): Promise<string[]> {
  const matchList = Array.from(matches);
  const handles = await Promise.all(
    matchList.map((match) => resolveMatchHandle(match, options?.routeModules))
  );
  return collectNamespacesFromHandles(handles, options?.fallbackNS);
}

async function withTimeout(
  task: Promise<unknown>,
  timeoutMs: number
): Promise<{ timedOut: boolean }> {
  if (timeoutMs <= 0) {
    task.catch(() => {});
    return { timedOut: true };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<{ timedOut: boolean }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });
  const safeTask = task.then(
    () => ({ timedOut: false }),
    () => ({ timedOut: false })
  );
  try {
    return await Promise.race([safeTask, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

// 在导航提交前确保目标路由命名空间与目标语言已就绪；加载失败或超时时有界降级，不阻塞跳转
export async function preloadI18nForNavigation(options: {
  i18n: I18nPreloadClient;
  matches: Iterable<RouteMatchLike>;
  routeModules?: Record<string, { handle?: unknown } | undefined>;
  fallbackNS?: string;
  targetLocale?: string;
  timeoutMs?: number;
}): Promise<{ timedOut: boolean }> {
  const {
    i18n,
    matches,
    routeModules,
    fallbackNS,
    targetLocale,
    timeoutMs = DEFAULT_PRELOAD_TIMEOUT_MS,
  } = options;

  if (!i18n.isInitialized) {
    return { timedOut: false };
  }

  const work = (async () => {
    const namespaces = await collectMatchNamespaces(matches, {
      routeModules,
      fallbackNS,
    });
    if (namespaces.length > 0) {
      try {
        await i18n.loadNamespaces(namespaces);
      } catch {
        // 加载失败时降级放行，继续尝试切换语言或渲染
      }
    }
    if (targetLocale && targetLocale !== i18n.language) {
      try {
        await i18n.changeLanguage(targetLocale);
      } catch {
        // 语言切换失败时降级放行
      }
    }
  })();

  return withTimeout(work, timeoutMs);
}
