import { formatCount, formatRate } from "./card-summary.ts";
import { itemName } from "./item-name.ts";
import type { ListQuery } from "./list-query.ts";
import { areaSummary } from "./material-groups.ts";
import { markdownToPlainText } from "./plain-text.ts";

export const SITE_NAME = "DSP2B";
export const SEO_LOCALES = ["zh-CN", "en"] as const;
export const DEFAULT_SEO_LOCALE = "en" as const;
export const DEFAULT_OG_IMAGE_PATH = "/images/og-default.png";

export type SeoLocale = (typeof SEO_LOCALES)[number];
export type AlternateLink = { hrefLang: SeoLocale | "x-default"; href: string };

export type SeoMetaDescriptor =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }
  | { tagName: "link"; rel: "canonical"; href: string }
  | {
      tagName: "link";
      rel: "alternate";
      hrefLang: SeoLocale | "x-default";
      href: string;
    }
  | { "script:ld+json": Record<string, unknown> };

const PURPOSE_LABELS: Record<SeoLocale, Record<string, string>> = {
  "zh-CN": {
    production: "生产线",
    mall: "超市",
    power: "发电",
    mining: "采集",
    dyson: "戴森球",
    defense: "防御",
    logistics: "物流仓储",
  },
  en: {
    production: "Production",
    mall: "Mall",
    power: "Power",
    mining: "Mining",
    dyson: "Dyson sphere",
    defense: "Defense",
    logistics: "Logistics",
  },
};

function resolveSeoLocale(locale: string | null | undefined): SeoLocale {
  return locale === "zh-CN" ? "zh-CN" : DEFAULT_SEO_LOCALE;
}

function truncateText(text: string, maxLength = 160): string {
  const normalized = text.replace(/[\s\u00a0]+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  let cut = maxLength - 1;
  const code = normalized.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) {
    cut -= 1;
  }
  return normalized.slice(0, cut).trimEnd() + "…";
}

export function normalizeOrigin(
  appDomain?: string | null,
  fallbackUrl?: string | null
): string {
  const trimmed = (appDomain || "").trim().replace(/\/+$/, "");
  if (trimmed) {
    return trimmed;
  }
  if (fallbackUrl) {
    try {
      return new URL(fallbackUrl).origin;
    } catch {
      return "";
    }
  }
  return "";
}

export function toAbsoluteUrl(origin: string, pathOrUrl: string): string {
  if (!pathOrUrl) return "";
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  if (!origin) return pathOrUrl;
  return `${origin.replace(/\/+$/, "")}${pathOrUrl.startsWith("/") ? pathOrUrl : "/" + pathOrUrl}`;
}

export function buildCanonicalAndAlternates(options: {
  origin: string;
  locale: string;
  pathWithoutLocale: string;
  page?: number;
}): { canonical: string; alternates: AlternateLink[] } {
  const origin = options.origin.replace(/\/+$/, "");
  const cleanPath = options.pathWithoutLocale
    .trim()
    .replace(/\/+$/, "");
  const normalizedPath = cleanPath
    ? cleanPath.startsWith("/")
      ? cleanPath
      : `/${cleanPath}`
    : "";
  const pageQuery =
    typeof options.page === "number" &&
    Number.isInteger(options.page) &&
    options.page > 1
      ? `?page=${options.page}`
      : "";

  const zhHref = `${origin}/zh-CN${normalizedPath}${pageQuery}`;
  const enHref = `${origin}/en${normalizedPath}${pageQuery}`;
  const resolved = resolveSeoLocale(options.locale);

  return {
    canonical: resolved === "zh-CN" ? zhHref : enHref,
    alternates: [
      { hrefLang: "zh-CN", href: zhHref },
      { hrefLang: "en", href: enHref },
      { hrefLang: "x-default", href: enHref },
    ],
  };
}

export function robotsNoIndex(): "noindex, nofollow" {
  return "noindex, nofollow";
}

export function robotsForHome(
  query: Pick<ListQuery, "items" | "purpose" | "traits" | "keyword">,
  locale?: string
): string | null {
  if (locale === "ach-UG") return "noindex, nofollow";
  const hasFilter =
    query.items.length > 0 ||
    Boolean(query.purpose) ||
    query.traits.length > 0 ||
    Boolean(query.keyword);
  return hasFilter ? "noindex, follow" : null;
}

export function robotsForCollectionList(
  params: { keyword?: string; blueprint?: string; user?: string; view?: string },
  locale?: string
): string | null {
  if (locale === "ach-UG") return "noindex, nofollow";
  const hasFilter =
    Boolean(params.keyword?.trim()) ||
    Boolean(params.blueprint?.trim()) ||
    Boolean(params.user?.trim()) ||
    params.view === "root";
  return hasFilter ? "noindex, follow" : null;
}

export function robotsForCollectionDetail(
  options: {
    isPublic: boolean;
    query: Pick<ListQuery, "items" | "purpose" | "traits" | "keyword" | "root">;
  },
  locale?: string
): string | null {
  if (locale === "ach-UG" || !options.isPublic) return "noindex, nofollow";
  const hasFilter =
    options.query.items.length > 0 ||
    Boolean(options.query.purpose) ||
    options.query.traits.length > 0 ||
    Boolean(options.query.keyword) ||
    options.query.root === false;
  return hasFilter ? "noindex, follow" : null;
}

export function robotsForUserPage(
  options: {
    hasUid: boolean;
    query?: Pick<ListQuery, "items" | "purpose" | "traits" | "keyword">;
    collectionFilter?: { keyword?: string; view?: string };
  },
  locale?: string
): string | null {
  if (locale === "ach-UG" || !options.hasUid) return "noindex, nofollow";
  if (options.query) {
    const hasFilter =
      options.query.items.length > 0 ||
      Boolean(options.query.purpose) ||
      options.query.traits.length > 0 ||
      Boolean(options.query.keyword);
    if (hasFilter) return "noindex, follow";
  }
  if (options.collectionFilter) {
    const hasFilter =
      Boolean(options.collectionFilter.keyword?.trim()) ||
      options.collectionFilter.view === "root";
    if (hasFilter) return "noindex, follow";
  }
  return null;
}

export interface BlueprintDescriptionInput {
  title: string;
  description?: string | null;
  purpose?: string | null;
  products?: ReadonlyArray<{
    item_id: number;
    role?: string | null;
    rate?: number | null;
  }>;
  areaWidth?: number | null;
  areaHeight?: number | null;
  areaCount?: number | null;
  buildingTotal?: number;
  locale: string;
}

export function buildBlueprintDescription(
  input: BlueprintDescriptionInput
): string {
  const fromAuthor = markdownToPlainText(input.description, 160);
  if (fromAuthor) return fromAuthor;

  const locale = resolveSeoLocale(input.locale);
  const parts: string[] = [];

  if (input.purpose && PURPOSE_LABELS[locale][input.purpose]) {
    parts.push(PURPOSE_LABELS[locale][input.purpose]);
  }

  // 只取明确标为主产物的物品，避免把未分类的旧标签误当主产物
  const mainMap = new Map<number, number | null>();
  for (const p of input.products ?? []) {
    if (p.role !== "main") continue;
    const rate =
      typeof p.rate === "number" && Number.isFinite(p.rate)
        ? Math.abs(p.rate)
        : null;
    const prev = mainMap.get(p.item_id);
    if (
      prev === undefined ||
      (rate !== null && (prev === null || rate > prev))
    ) {
      mainMap.set(p.item_id, rate);
    }
  }
  const mains = Array.from(mainMap.entries())
    .sort((a, b) => {
      if (a[1] !== null && b[1] !== null && b[1] !== a[1]) return b[1] - a[1];
      if ((a[1] !== null) !== (b[1] !== null)) return a[1] !== null ? -1 : 1;
      return a[0] - b[0];
    })
    .slice(0, 3)
    .map(([itemId, rate]) => {
      const name = itemName(itemId, locale);
      const formatted = formatRate(rate, locale);
      if (!formatted) return name;
      return locale === "zh-CN"
        ? `${name} ${formatted}/分`
        : `${name} ${formatted}/min`;
    });
  if (mains.length > 0) {
    parts.push(mains.join(locale === "zh-CN" ? "、" : ", "));
  }

  const area = areaSummary({
    width: input.areaWidth ?? null,
    height: input.areaHeight ?? null,
    count: input.areaCount ?? null,
  });
  if (area) {
    if (area.kind === "single") {
      parts.push(
        locale === "zh-CN"
          ? `占地 ${area.width}×${area.height}`
          : `Area ${area.width}×${area.height}`
      );
    } else {
      parts.push(
        locale === "zh-CN"
          ? `${area.count} 个区域`
          : `${area.count} ${area.count === 1 ? "area" : "areas"}`
      );
    }
  }

  if (typeof input.buildingTotal === "number" && input.buildingTotal > 0) {
    const countStr = formatCount(input.buildingTotal, locale);
    parts.push(
      locale === "zh-CN"
        ? `${countStr} 个建筑`
        : `${countStr} ${input.buildingTotal === 1 ? "building" : "buildings"}`
    );
  }

  if (parts.length > 0) {
    return truncateText(parts.join(locale === "zh-CN" ? "，" : ", "), 160);
  }

  return truncateText(
    locale === "zh-CN"
      ? `${input.title} - 戴森球计划蓝图`
      : `${input.title} - Dyson Sphere Program Blueprint`,
    160
  );
}

export function pickTopItemIds(
  items: ReadonlyArray<{ itemId: number; count: number }>,
  limit = 5
): number[] {
  return items
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((item) => item.itemId);
}

export function buildCollectionDescription(input: {
  description?: string | null;
  blueprintCount: number;
  topItemIds?: readonly number[];
  locale: string;
}): string {
  const fromAuthor = markdownToPlainText(input.description, 160);
  if (fromAuthor) return fromAuthor;

  const locale = resolveSeoLocale(input.locale);
  const countStr = formatCount(input.blueprintCount, locale);
  const base =
    locale === "zh-CN"
      ? `共 ${countStr} 张蓝图`
      : `${countStr} ${input.blueprintCount === 1 ? "blueprint" : "blueprints"}`;

  const uniqueIds = Array.from(new Set(input.topItemIds ?? [])).slice(0, 5);
  if (uniqueIds.length === 0) return base;

  const names = uniqueIds.map((id) => itemName(id, locale));
  const combined =
    locale === "zh-CN"
      ? `${base}，主要产物：${names.join("、")}`
      : `${base}, featuring ${names.join(", ")}`;
  return truncateText(combined, 160);
}

export function buildUserDescription(input: {
  blueprintCount: number;
  collectionCount: number;
  locale: string;
}): string {
  const locale = resolveSeoLocale(input.locale);
  const bpStr = formatCount(input.blueprintCount, locale);
  const colStr = formatCount(input.collectionCount, locale);
  if (locale === "zh-CN") {
    return `${bpStr} 张蓝图、${colStr} 个蓝图集`;
  }
  const bpUnit = input.blueprintCount === 1 ? "blueprint" : "blueprints";
  const colUnit = input.collectionCount === 1 ? "collection" : "collections";
  return `${bpStr} ${bpUnit}, ${colStr} ${colUnit}`;
}

export interface PageMetaInput {
  title: string;
  description?: string;
  origin?: string;
  locale?: string;
  pathWithoutLocale?: string;
  page?: number;
  robots?: string | null;
  ogType?: "website" | "article" | "profile";
  ogTitle?: string;
  ogImage?: string | null;
  jsonLd?: ReadonlyArray<Record<string, unknown>>;
  noindexOnly?: boolean;
}

export function buildPageMeta(input: PageMetaInput): SeoMetaDescriptor[] {
  const tags: SeoMetaDescriptor[] = [{ title: input.title }];
  const description = (input.description || "").trim();
  if (description) {
    tags.push({ name: "description", content: description });
  }
  if (input.robots) {
    tags.push({ name: "robots", content: input.robots });
  }
  if (input.noindexOnly) {
    return tags;
  }

  const origin = (input.origin || "").replace(/\/+$/, "");
  const locale = resolveSeoLocale(input.locale);
  let canonical = "";

  if (origin && input.pathWithoutLocale !== undefined) {
    const urls = buildCanonicalAndAlternates({
      origin,
      locale,
      pathWithoutLocale: input.pathWithoutLocale,
      page: input.page,
    });
    canonical = urls.canonical;
    tags.push({ tagName: "link", rel: "canonical", href: urls.canonical });
    for (const alt of urls.alternates) {
      tags.push({
        tagName: "link",
        rel: "alternate",
        hrefLang: alt.hrefLang,
        href: alt.href,
      });
    }
  }

  const cardTitle = input.ogTitle || input.title;
  const imageUrl = input.ogImage
    ? toAbsoluteUrl(origin, input.ogImage)
    : toAbsoluteUrl(origin, DEFAULT_OG_IMAGE_PATH);

  tags.push(
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:type", content: input.ogType || "website" },
    { property: "og:title", content: cardTitle },
    { property: "og:locale", content: locale === "zh-CN" ? "zh_CN" : "en_US" }
  );
  if (description) {
    tags.push({ property: "og:description", content: description });
  }
  if (canonical) {
    tags.push({ property: "og:url", content: canonical });
  }
  if (imageUrl) {
    tags.push({ property: "og:image", content: imageUrl });
  }

  tags.push(
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: cardTitle }
  );
  if (description) {
    tags.push({ name: "twitter:description", content: description });
  }
  if (imageUrl) {
    tags.push({ name: "twitter:image", content: imageUrl });
  }

  for (const obj of input.jsonLd ?? []) {
    tags.push({ "script:ld+json": obj });
  }

  return tags;
}

export function buildWebsiteJsonLd(input: {
  origin: string;
  locale: string;
  description: string;
}): Record<string, unknown> {
  const origin = input.origin.replace(/\/+$/, "");
  const locale = resolveSeoLocale(input.locale);
  const homeUrl = `${origin}/${locale}`;
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: homeUrl,
    inLanguage: locale,
    description: input.description,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${homeUrl}?keyword={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBlueprintJsonLd(input: {
  origin: string;
  locale: string;
  blueprint: {
    id: string;
    title: string;
    gameVersion?: string;
    copyCount: number;
    createtime: string;
    updatetime: string;
    user: { id: string; username: string };
  };
  description: string;
  image?: string | null;
  mainProductNames?: readonly string[];
  likeCount: number;
}): [Record<string, unknown>, Record<string, unknown>] {
  const origin = input.origin.replace(/\/+$/, "");
  const locale = resolveSeoLocale(input.locale);
  const homeUrl = `${origin}/${locale}`;
  const detailUrl = `${homeUrl}/blueprint/${input.blueprint.id}`;
  const authorUrl = `${homeUrl}/user/${input.blueprint.user.id}`;
  const gameName =
    locale === "zh-CN" ? "戴森球计划" : "Dyson Sphere Program";
  const imageUrl = input.image
    ? toAbsoluteUrl(origin, input.image)
    : toAbsoluteUrl(origin, DEFAULT_OG_IMAGE_PATH);

  const work: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: input.blueprint.title,
    description: input.description,
    url: detailUrl,
    inLanguage: locale,
    image: imageUrl,
    author: {
      "@type": "Person",
      name: input.blueprint.user.username,
      url: authorUrl,
    },
    datePublished: input.blueprint.createtime,
    dateModified: input.blueprint.updatetime,
    about: {
      "@type": "VideoGame",
      name: gameName,
    },
    interactionStatistic: [
      {
        "@type": "InteractionCounter",
        interactionType: "https://schema.org/DownloadAction",
        userInteractionCount: input.blueprint.copyCount,
      },
      {
        "@type": "InteractionCounter",
        interactionType: "https://schema.org/LikeAction",
        userInteractionCount: input.likeCount,
      },
    ],
  };

  if (input.blueprint.gameVersion) {
    work.softwareVersion = input.blueprint.gameVersion;
  }
  if (input.mainProductNames && input.mainProductNames.length > 0) {
    work.keywords = Array.from(input.mainProductNames);
  }

  const breadcrumb: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: locale === "zh-CN" ? "首页" : "Home",
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: input.blueprint.title,
        item: detailUrl,
      },
    ],
  };

  return [work, breadcrumb];
}

export function buildCollectionJsonLd(input: {
  origin: string;
  locale: string;
  collection: {
    id: string;
    title: string;
    updatedAt: string;
    user: { id: string; username: string };
  };
  description: string;
  image?: string | null;
  totalBlueprints: number;
  items: ReadonlyArray<{ id: string; title: string }>;
  startPosition?: number;
}): [Record<string, unknown>] {
  const origin = input.origin.replace(/\/+$/, "");
  const locale = resolveSeoLocale(input.locale);
  const homeUrl = `${origin}/${locale}`;
  const colUrl = `${homeUrl}/collection/${input.collection.id}`;
  const authorUrl = `${homeUrl}/user/${input.collection.user.id}`;
  const imageUrl = input.image
    ? toAbsoluteUrl(origin, input.image)
    : toAbsoluteUrl(origin, DEFAULT_OG_IMAGE_PATH);
  const start = input.startPosition ?? 1;

  const page: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.collection.title,
    description: input.description,
    url: colUrl,
    inLanguage: locale,
    dateModified: input.collection.updatedAt,
    image: imageUrl,
    author: {
      "@type": "Person",
      name: input.collection.user.username,
      url: authorUrl,
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.totalBlueprints,
      itemListElement: input.items.map((bp, idx) => ({
        "@type": "ListItem",
        position: start + idx,
        name: bp.title,
        url: `${homeUrl}/blueprint/${bp.id}`,
      })),
    },
  };

  return [page];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface SitemapEntry {
  path: string;
  lastmod: Date | string;
}

export function buildSitemapXml(
  origin: string,
  entries: ReadonlyArray<SitemapEntry>
): string {
  const base = origin.replace(/\/+$/, "");
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];

  for (const entry of entries) {
    const cleanPath = entry.path.startsWith("/") ? entry.path : `/${entry.path}`;
    const lastmod =
      entry.lastmod instanceof Date
        ? entry.lastmod.toISOString()
        : String(entry.lastmod);
    const zhHref = escapeXml(`${base}/zh-CN${cleanPath}`);
    const enHref = escapeXml(`${base}/en${cleanPath}`);
    const escapedLastmod = escapeXml(lastmod);

    for (const loc of [zhHref, enHref]) {
      lines.push("  <url>");
      lines.push(`    <loc>${loc}</loc>`);
      lines.push(`    <lastmod>${escapedLastmod}</lastmod>`);
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zhHref}"/>`
      );
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="en" href="${enHref}"/>`
      );
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${enHref}"/>`
      );
      lines.push("  </url>");
    }
  }

  lines.push("</urlset>");
  return lines.join("\n") + "\n";
}

export function buildRobotsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  const sitemapUrl = base ? `${base}/sitemap.xml` : "/sitemap.xml";
  return [
    "# robots.txt for DSP2B (Dyson Sphere Program Blueprint & Community)",
    "",
    "User-agent: *",
    "Allow: /",
    "Disallow: /ach-UG/",
    "",
    `Sitemap: ${sitemapUrl}`,
    "",
  ].join("\n");
}

export function buildLlmsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  return `# DSP2B

> 戴森球计划（Dyson Sphere Program）蓝图分享与社区站点。
> Dyson Sphere Program blueprint sharing and community site.

## Overview / 站点简介

DSP2B hosts player-created blueprints and blueprint collections for the factory-building game Dyson Sphere Program (戴森球计划). Every public page is available in Simplified Chinese (\`/zh-CN\`) and English (\`/en\`).

DSP2B 收录玩家分享的《戴森球计划》蓝图与蓝图集，每个公开页面均提供简体中文（\`/zh-CN\`）与英文（\`/en\`）两个版本。

## Content Organization / 内容组织

- **Blueprints / 蓝图**: Individual blueprint pages include purpose (production, mall, power, mining, Dyson sphere, defense, logistics), per-minute material inputs/outputs, building list and count, footprint area, game version, author notes, and copyable blueprint code.
- **Collections / 蓝图集**: Curated, optionally hierarchical groups of blueprints created by authors. Public collections list their blueprints and support scoped filtering.
- **Users / 用户主页**: Author profiles listing their published blueprints and public collections.
- **Tools / 工具**: Links to the 3D blueprint previewer and community production calculators.

## Main Entry Points / 主要入口

- [Blueprints (EN)](${base}/en): Browse and filter all blueprints in English
- [蓝图列表（中文）](${base}/zh-CN): 浏览与筛选全部蓝图
- [Collections (EN)](${base}/en/collection): Browse public blueprint collections
- [蓝图集（中文）](${base}/zh-CN/collection): 浏览公开蓝图集
- [Tools (EN)](${base}/en/tools): 3D preview and production calculators
- [工具（中文）](${base}/zh-CN/tools): 3D 预览与量化计算器
- [Sitemap](${base}/sitemap.xml): XML sitemap of all public blueprints and public collections

## URL Patterns / 地址规律

- \`${base}/{lng}\` — Blueprint list (\`lng\` is \`zh-CN\` or \`en\`); supports \`?keyword=\` search
- \`${base}/{lng}/blueprint/{id}\` — Blueprint detail page
- \`${base}/{lng}/collection\` — Public collections list
- \`${base}/{lng}/collection/{id}\` — Public collection detail page
- \`${base}/{lng}/user/{uid}\` — User profile and blueprints
- \`${base}/{lng}/user/{uid}/collection\` — User's public collections
- \`${base}/{lng}/tools\` — Community tools
`;
}
