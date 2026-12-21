import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useLocation, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { json } from "~/utils/httputils";
import { blueprintList, type BlueprintListResult } from "~/services/blueprint.server";
import { BlueprintResults } from "~/components/BlueprintList";
import { parseListQuery } from "~/utils/list-query";
import i18next from "~/i18next.server";

export const handle = {
  i18n: ["common", "list", "ui"],
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const t = await i18next.getFixedT(request);
  const data = await blueprintList(request, { scope: "home" });
  return json({
    ...data,
    pageTitle:
      data.currentPage > 1 ? t("page_n", { page: data.currentPage }) : "",
  });
};

export const meta: MetaFunction = ({ loaderData: rawData, matches }) => {
  const loaderData = rawData as { pageTitle?: string } | undefined;
  return [
    {
      title:
        "DSP2B - " +
        ((matches[0]?.loaderData as { i18n?: { home_subtitle?: string } } | undefined)
          ?.i18n?.home_subtitle || "") +
        (loaderData?.pageTitle ? " - " + loaderData.pageTitle : ""),
    },
  ];
};

export default function Index() {
  const data = useLoaderData() as BlueprintListResult & { pageTitle: string };

  return <BlueprintResults data={data} scope="home" />;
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
    <BlueprintResults
      data={emptyData}
      scope="home"
      error={t("error_desc")}
      onRetry={() => revalidator.revalidate()}
    />
  );
}
