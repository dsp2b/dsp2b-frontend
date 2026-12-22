import { Suspense, useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import {
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from "react-router";
import { useTranslation } from "react-i18next";
import { json } from "~/utils/httputils";
import {
  blueprintList,
  type BlueprintListResult,
} from "~/services/blueprint.server";
import { FilterSheet, Filters } from "~/components/BlueprintFilters";
import { BlueprintResults } from "~/components/BlueprintList";
import { getLocale } from "~/utils/i18n";
import {
  parseListQuery,
  toSearch,
  type ListQuery,
  type ListSort,
} from "~/utils/list-query";
import {
  buildPageMeta,
  buildWebsiteJsonLd,
  normalizeOrigin,
  robotsForHome,
} from "~/utils/seo";
import i18next from "~/i18next.server";

export const handle = {
  i18n: ["common", "list", "ui", "filter"],
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const locale = getLocale(request);
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const [t, tSeo, data] = await Promise.all([
    i18next.getFixedT(request),
    i18next.getFixedT(request, "seo"),
    blueprintList(request, { scope: "home" }),
  ]);
  return json({
    ...data,
    pageTitle:
      data.currentPage > 1 ? t("page_n", { page: data.currentPage }) : "",
    seo: {
      origin,
      locale,
      description: tSeo("home_description"),
      robots: robotsForHome(data.query, locale),
    },
  });
};

export const meta: MetaFunction = ({ loaderData: rawData, matches }) => {
  const loaderData = rawData as
    | {
        pageTitle?: string;
        currentPage?: number;
        seo?: {
          origin: string;
          locale: string;
          description: string;
          robots: string | null;
        };
      }
    | undefined;
  const homeSubtitle =
    (
      matches[0]?.loaderData as
        | { i18n?: { home_subtitle?: string } }
        | undefined
    )?.i18n?.home_subtitle || "";
  const title =
    "DSP2B - " +
    homeSubtitle +
    (loaderData?.pageTitle ? " - " + loaderData.pageTitle : "");
  const seo = loaderData?.seo;
  if (!seo) {
    return [{ title }];
  }
  return buildPageMeta({
    title,
    description: seo.description,
    origin: seo.origin,
    locale: seo.locale,
    pathWithoutLocale: "",
    page: loaderData?.currentPage,
    robots: seo.robots,
    ogType: "website",
    jsonLd: [
      buildWebsiteJsonLd({
        origin: seo.origin,
        locale: seo.locale,
        description: seo.description,
      }),
    ],
  });
};

function HomeLayout({
  data,
  error,
  onRetry,
}: {
  data: BlueprintListResult;
  error?: string | null;
  onRetry?: () => void;
}) {
  const { t } = useTranslation("filter");
  const navigate = useNavigate();

  // 记住切到产量排序之前的排序，再次点击同一产物取消时恢复
  const [prevSort, setPrevSort] = useState<ListSort | null>(
    data.query.sort === "product_sort" ? null : data.query.sort
  );
  if (data.query.sort !== "product_sort" && data.query.sort !== prevSort) {
    setPrevSort(data.query.sort);
  }

  const handleDesktopChange = (next: ListQuery) => {
    navigate({ search: toSearch(next, "home") });
  };

  // 抽屉应用筛选用 replace，避免点选多层筛选后按后退卡在列表页内
  const handleSheetApply = (next: ListQuery) => {
    navigate({ search: toSearch(next, "home") }, { replace: true });
  };

  return (
    <div className="flex items-start gap-7">
      <aside
        aria-label={t("panel_aria")}
        className="hidden w-[380px] shrink-0 min-[75rem]:block"
      >
        <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-2">
          <Suspense fallback={null}>
            <Filters
              query={data.query}
              selectedTags={data.selectedTags}
              prevSort={prevSort}
              onChange={handleDesktopChange}
            />
          </Suspense>
        </div>
      </aside>

      <BlueprintResults
        data={data}
        scope="home"
        error={error}
        onRetry={onRetry}
        filterButton={
          <FilterSheet
            query={data.query}
            total={data.total}
            selectedTags={data.selectedTags}
            prevSort={prevSort}
            onApply={handleSheetApply}
            triggerClassName="min-[75rem]:hidden"
          />
        }
      />
    </div>
  );
}

export default function Index() {
  const data = useLoaderData() as BlueprintListResult & { pageTitle: string };
  return <HomeLayout data={data} />;
}

export function ErrorBoundary() {
  const location = useLocation();
  const revalidator = useRevalidator();
  const { t } = useTranslation("list");
  const query = parseListQuery(new URLSearchParams(location.search), "home");

  const emptyData: BlueprintListResult = {
    list: [],
    total: 0,
    pageSize: 40,
    currentPage: query.page,
    totalPages: 1,
    query,
    sort: query.sort,
    keyword: query.keyword,
    view: query.view,
    selectedTags: [],
  };

  return (
    <HomeLayout
      data={emptyData}
      error={t("error_desc")}
      onRetry={() => revalidator.revalidate()}
    />
  );
}
