import type { LoaderFunctionArgs } from "react-router";
import { redirect, useLoaderData, useRouteError } from "react-router";

import { ErrUser } from "~/code/user";
import CollectionList from "~/components/CollectionList";
import { ErrorView } from "~/components/layout/error-view";
import { authenticator } from "~/services/auth.server";
import {
  collectionList,
  type CollectionListResult,
} from "~/services/collection.server";
import { errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import { buildLoginUrl } from "~/utils/return-to";

export const handle = {
  i18n: ["common", "user", "ui"],
};

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

interface UserCollectionsData extends CollectionListResult {
  self: boolean;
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

  const self = Boolean(user && user.id === uid);
  const data = await collectionList(request, { user_id: uid });

  const payload: UserCollectionsData = {
    self,
    ...data,
  };

  return json(payload);
}

export default function UserCollections() {
  const data = useLoaderData<UserCollectionsData>();

  return <CollectionList data={data} showCreateButton={data.self} />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const locale = useLocale();
  return <ErrorView error={error} locale={locale} />;
}
