import { useContext } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useRouteError } from "react-router";

import CollectionList from "~/components/CollectionList";
import { ErrorView } from "~/components/layout/error-view";
import { UserContext } from "~/context-manager";
import i18next from "~/i18next.server";
import {
  collectionList,
  type CollectionListResult,
} from "~/services/collection.server";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import {
  buildPageMeta,
  normalizeOrigin,
  robotsForCollectionList,
} from "~/utils/seo";

export const handle = {
  i18n: ["common", "user", "ui"],
};

interface CollectionIndexData extends CollectionListResult {
  pageTitle: string;
  metaTitle: string;
  seo: {
    origin: string;
    locale: string;
    description: string;
    robots: string | null;
  };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const url = new URL(request.url);
  const [tUser, tSeo, data] = await Promise.all([
    i18next.getFixedT(request, "user"),
    i18next.getFixedT(request, "seo"),
    collectionList(request),
  ]);

  const payload: CollectionIndexData = {
    ...data,
    pageTitle:
      data.currentPage > 1 ? tUser("page_n", { page: data.currentPage }) : "",
    metaTitle: tUser("collections_title"),
    seo: {
      origin,
      locale,
      description: tSeo("collections_description"),
      robots: robotsForCollectionList(
        {
          keyword: data.keyword,
          blueprint: url.searchParams.get("blueprint") || "",
          user: url.searchParams.get("user") || "",
          view: data.view,
        },
        locale
      ),
    },
  };

  return json(payload);
}

export const meta: MetaFunction = ({ loaderData }) => {
  const data = loaderData as CollectionIndexData | undefined;
  const parts = ["DSP2B"];
  if (data?.metaTitle) parts.push(data.metaTitle);
  if (data?.pageTitle) parts.push(data.pageTitle);
  const title = parts.join(" - ");
  if (!data?.seo) {
    return [{ title }];
  }
  return buildPageMeta({
    title,
    description: data.seo.description,
    origin: data.seo.origin,
    locale: data.seo.locale,
    pathWithoutLocale: "/collection",
    page: data.currentPage,
    robots: data.seo.robots,
    ogType: "website",
  });
};

export default function Collection() {
  const data = useLoaderData<CollectionIndexData>();
  const { user } = useContext(UserContext);

  return (
    <CollectionList
      data={data}
      showHeader
      showCreateButton={Boolean(user)}
    />
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const locale = useLocale();
  return <ErrorView error={error} locale={locale} />;
}
