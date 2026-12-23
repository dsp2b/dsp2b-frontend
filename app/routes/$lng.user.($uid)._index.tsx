import { useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import {
  redirect,
  useLoaderData,
  useNavigate,
  useRouteError,
} from "react-router";
import type { Prisma } from "@prisma/client";

import { ErrUser } from "~/code/user";
import { BlueprintResults } from "~/components/BlueprintList";
import { ErrorView } from "~/components/layout/error-view";
import { ScopedFilters } from "~/components/ScopedFilters";
import { authenticator } from "~/services/auth.server";
import {
  queryBlueprintPage,
  type BlueprintListResult,
} from "~/services/blueprint.server";
import {
  facetCounts,
  resolveScope,
  type ScopedFacets,
} from "~/services/scope.server";
import { errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import {
  listWhere,
  parseListQuery,
  toSearch,
  type ListQuery,
  type ListSort,
} from "~/utils/list-query";
import { buildLoginUrl } from "~/utils/return-to";

export const handle = {
  i18n: ["common", "user", "list", "ui", "filter", "collection"],
};

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

interface UserBlueprintsData {
  listData: BlueprintListResult;
  facets: ScopedFacets;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const user = await authenticator.isAuthenticated(request);
  const uid = params.uid || user?.id;
  if (!uid) {
    const url = new URL(request.url);
    return redirect(buildLoginUrl(locale, `${url.pathname}${url.search}`));
  }
  if (!OBJECT_ID_RE.test(uid)) {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }

  const url = new URL(request.url);
  const query = parseListQuery(url.searchParams, "user");

  const scope = await resolveScope({ kind: "user", id: uid }, user);
  if (!scope || scope.kind !== "user") {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }

  const where = listWhere(query, {
    extraWhere: scope.blueprintWhere as Record<string, unknown>,
  }) as Prisma.blueprintWhereInput;

  const listData = await queryBlueprintPage({
    where,
    query,
    userId: user?.id ?? null,
  });
  const facets = facetCounts(scope, query);

  const data: UserBlueprintsData = {
    listData,
    facets,
  };

  return json(data);
}

export default function UserBlueprints() {
  const data = useLoaderData<UserBlueprintsData>();
  const navigate = useNavigate();

  // 记住切到产量排序之前的排序，再次点击同一产物取消时恢复
  const [prevSort, setPrevSort] = useState<ListSort | null>(
    data.listData.query.sort === "product_sort"
      ? null
      : data.listData.query.sort
  );
  if (
    data.listData.query.sort !== "product_sort" &&
    data.listData.query.sort !== prevSort
  ) {
    setPrevSort(data.listData.query.sort);
  }

  const handleQueryChange = (
    next: ListQuery,
    options?: { replace?: boolean }
  ) => {
    navigate(
      { search: toSearch(next, "user") },
      options?.replace ? { replace: true } : undefined
    );
  };

  return (
    <ScopedFilters
      scope="user"
      query={data.listData.query}
      facets={data.facets}
      prevSort={prevSort}
      onChange={handleQueryChange}
      renderResults={({ filterButton }) => (
        <BlueprintResults
          data={data.listData}
          scope="user"
          filterButton={filterButton}
        />
      )}
    />
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const locale = useLocale();
  return <ErrorView error={error} locale={locale} />;
}
