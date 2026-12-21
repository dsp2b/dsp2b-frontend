import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import {
  Link,
  Outlet,
  redirect,
  useLoaderData,
  useLocation,
  useParams,
  useRouteError,
} from "react-router";
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";
import { cn } from "cn";

import { ErrUser } from "~/code/user";
import { ErrorView } from "~/components/layout/error-view";
import { Button } from "~/components/ui/button";
import { UserAvatar } from "~/components/UserAvatar";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import { formatCount } from "~/utils/card-summary";
import { errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import {
  PUBLIC_USER_SELECT,
  type PublicUser,
  toPublicUser,
} from "~/utils/public-user";
import { buildLoginUrl } from "~/utils/return-to";
import { ossFileUrl } from "~/utils/utils.server";

export const handle = {
  i18n: ["common", "user", "list", "ui", "filter", "collection"],
};

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

interface UserLayoutData {
  pageUser: PublicUser;
  self: boolean;
  blueprintCount: number;
  collectionCount: number;
  metaCollection: string;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const user = await authenticator.isAuthenticated(request);

  // /user 不带 uid 时：已登录看自己的主页，未登录跳转登录页并带上返回地址
  const id = params.uid || user?.id;
  if (!id) {
    const url = new URL(request.url);
    return redirect(buildLoginUrl(locale, `${url.pathname}${url.search}`));
  }
  if (!OBJECT_ID_RE.test(id)) {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }

  const self = Boolean(user && user.id === id);

  // 公开资料只有 PUBLIC_USER_SELECT 这些字段：邮箱只给本人（在编辑页），密码哈希不给任何人
  const [row, blueprintCount, collectionCount, tUser] = await Promise.all([
    prisma.user.findUnique({
      where: { id },
      select: PUBLIC_USER_SELECT,
    }),
    prisma.blueprint.count({
      where: { user_id: id },
    }),
    prisma.collection.count({
      where: self ? { user_id: id } : { user_id: id, public: 1 },
    }),
    i18next.getFixedT(request, "user"),
  ]);

  if (!row) {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }

  const pageUser = toPublicUser(row);
  pageUser.avatar = pageUser.avatar ? ossFileUrl(pageUser.avatar) : null;

  const data: UserLayoutData = {
    pageUser,
    self,
    blueprintCount,
    collectionCount,
    metaCollection: tUser("tab_collections"),
  };

  return json(data);
}

export const meta: MetaFunction = ({ loaderData, location }) => {
  const data = loaderData as UserLayoutData | undefined;
  let title = data?.pageUser?.username || "";
  if (location.pathname.endsWith("/collection") && data?.metaCollection) {
    title += ` - ${data.metaCollection}`;
  }
  return [{ title: title ? `${title} - DSP2B` : "DSP2B" }];
};

export default function User() {
  const data = useLoaderData<UserLayoutData>();
  const { t } = useTranslation("user");
  const locale = useLocale();
  const location = useLocation();
  const params = useParams();

  const isCollectionTab =
    location.pathname.endsWith("/collection") ||
    location.pathname.endsWith("/collection/");
  const basePath = params.uid
    ? `/${locale}/user/${params.uid}`
    : `/${locale}/user`;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center gap-5">
        <UserAvatar
          id={data.pageUser.id}
          src={data.pageUser.avatar}
          size={76}
          label={data.pageUser.username}
        />

        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground">
            {data.pageUser.username}
          </h1>
          {data.pageUser.description && (
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {data.pageUser.description}
            </p>
          )}
        </div>

        {data.self && (
          <Button
            variant="outline"
            nativeButton={false}
            className="ml-auto gap-1.5 max-md:ml-0 max-md:w-full"
            render={<Link to={`/${locale}/user/edit`} />}
          >
            <Pencil className="size-4" aria-hidden="true" />
            <span>{t("edit_profile")}</span>
          </Button>
        )}
      </header>

      <nav
        aria-label={t("tabs_aria")}
        data-slot="user-tabs"
        className="flex gap-1 border-b border-border"
      >
        <Link
          to={basePath}
          aria-current={!isCollectionTab ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-[46px] items-center gap-2 border-b-2 px-4 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
            !isCollectionTab
              ? "border-primary font-semibold text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <span>{t("tab_blueprints")}</span>
          <span
            data-slot="user-blueprint-count"
            className="font-[family-name:var(--font-num)] text-xs tabular-nums text-muted-foreground"
          >
            {formatCount(data.blueprintCount, locale)}
          </span>
        </Link>

        <Link
          to={`${basePath}/collection`}
          aria-current={isCollectionTab ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-[46px] items-center gap-2 border-b-2 px-4 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
            isCollectionTab
              ? "border-primary font-semibold text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <span>{t("tab_collections")}</span>
          <span
            data-slot="user-collection-count"
            className="font-[family-name:var(--font-num)] text-xs tabular-nums text-muted-foreground"
          >
            {formatCount(data.collectionCount, locale)}
          </span>
        </Link>
      </nav>

      <Outlet />
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const locale = useLocale();
  return <ErrorView error={error} locale={locale} />;
}
