export type NavSection = "blueprints" | "collections" | "tools" | null;

const AUTH_SEGMENTS = new Set(["login", "register", "reset"]);

/** 根据路径判断顶栏当前高亮栏目：蓝图详情与发布归入蓝图，蓝图集与创建归入蓝图集 */
export function activeNavSection(pathname: string): NavSection {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 1) {
    return "blueprints";
  }
  const section = segments[1];
  const sub = segments[2];
  if (section === "blueprint" || (section === "create" && sub === "blueprint")) {
    return "blueprints";
  }
  if (section === "collection" || (section === "create" && sub === "collection")) {
    return "collections";
  }
  if (section === "tools") {
    return "tools";
  }
  return null;
}

/** 登录、注册、找回密码页隐藏顶栏的“登录”和“发布”按钮 */
export function isAuthPath(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 1) {
    return AUTH_SEGMENTS.has(segments[0]);
  }
  if (segments.length === 2) {
    return AUTH_SEGMENTS.has(segments[1]);
  }
  return false;
}

/** 切换语言时停留在同一页面并保留查询参数与 hash，仅替换第一段路径 */
export function switchLocalePath(
  pathname: string,
  search: string,
  hash: string,
  locale: string
): string {
  let nextPath: string;
  if (!pathname || pathname === "/") {
    nextPath = `/${locale}`;
  } else {
    const parts = pathname.split("/");
    if (parts[0] === "") {
      parts[1] = locale;
    } else {
      parts[0] = locale;
    }
    nextPath = parts.join("/");
  }
  const normalizedSearch =
    !search || search === "?" ? "" : search.startsWith("?") ? search : `?${search}`;
  const normalizedHash =
    !hash || hash === "#" ? "" : hash.startsWith("#") ? hash : `#${hash}`;
  return `${nextPath}${normalizedSearch}${normalizedHash}`;
}

export type SearchTargetOptions = {
  locale: string;
  currentPathname: string;
  currentSearch: string;
  itemId?: number;
  keyword?: string;
};

/** 顶栏搜索提交：跳回首页，替换旧的产物/标题条件，在首页时保留其余筛选 */
export function buildSearchTarget({
  locale,
  currentPathname,
  currentSearch,
  itemId,
  keyword,
}: SearchTargetOptions): string {
  const homePath = `/${locale}`;
  const isOnHome = currentPathname === homePath || currentPathname === `${homePath}/`;
  const sp = isOnHome ? new URLSearchParams(currentSearch) : new URLSearchParams();

  sp.delete("tags");
  sp.delete("keyword");
  sp.delete("page");

  if (itemId !== undefined) {
    sp.set("tags", String(itemId));
    sp.set("sort", "product_sort");
  } else {
    const trimmed = (keyword ?? "").trim();
    if (trimmed) {
      sp.set("keyword", trimmed);
    }
    if (sp.get("sort") === "product_sort") {
      sp.delete("sort");
    }
  }

  const qs = sp.toString();
  return qs ? `${homePath}?${qs}` : homePath;
}

export function replaceSearchParam(
  search: string,
  params: { [key: string]: any }
): string {
  const sp = new URLSearchParams(search);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) {
      sp.delete(key);
    } else {
      sp.set(key, String(value));
    }
  }
  return sp.toString();
}
