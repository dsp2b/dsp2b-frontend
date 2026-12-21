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
import { useLocale } from "~/utils/i18n";

export const handle = {
  i18n: ["common", "user", "ui"],
};

interface CollectionIndexData extends CollectionListResult {
  pageTitle: string;
  metaTitle: string;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const [tUser, data] = await Promise.all([
    i18next.getFixedT(request, "user"),
    collectionList(request),
  ]);

  const payload: CollectionIndexData = {
    ...data,
    pageTitle:
      data.currentPage > 1 ? tUser("page_n", { page: data.currentPage }) : "",
    metaTitle: tUser("collections_title"),
  };

  return json(payload);
}

export const meta: MetaFunction = ({ loaderData }) => {
  const data = loaderData as CollectionIndexData | undefined;
  const parts = ["DSP2B"];
  if (data?.metaTitle) parts.push(data.metaTitle);
  if (data?.pageTitle) parts.push(data.pageTitle);
  return [{ title: parts.join(" - ") }];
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
