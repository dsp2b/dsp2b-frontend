import { json } from "~/utils/httputils";
import { EditOutlined } from "@ant-design/icons";
import { LoaderFunction, MetaFunction } from "react-router";
import { Link, Outlet, useLoaderData, useLocation, useNavigate } from "react-router";
import { Avatar, Button, Card, Tabs, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import { type UserAuth } from "~/services/user.server.ts";
import { errNotFound } from "~/utils/errcode";
import {
  PUBLIC_USER_SELECT,
  type PublicUser,
  toPublicUser,
} from "~/utils/public-user";
import { ossFileUrl } from "~/utils/utils.server";

export const loader: LoaderFunction = async ({ request, params }) => {
  const t = await i18next.getFixedT(request);
  const user = await authenticator.isAuthenticated(request);
  // 地址里没有 uid 时看自己的主页
  const id = params.uid || user?.id;
  if (!id) {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }
  // 公开资料只有这几项：邮箱只给本人（在编辑页），密码哈希不给任何人
  const row = await prisma.user.findUnique({
    where: {
      id: id,
    },
    select: PUBLIC_USER_SELECT,
  });
  if (!row) {
    throw await errNotFound(request, ErrUser.UserNotExist);
  }
  const pageUser = toPublicUser(row);
  pageUser.avatar = ossFileUrl(pageUser.avatar);

  return json({
    user,
    pageUser,
    self: !!user && user.id === id,
    i18n: {
      collection: t("collection"),
    },
  });
};

export const meta: MetaFunction = ({ loaderData: rawData, location }) => {
  const loaderData = rawData as any;
  let title = loaderData?.pageUser?.username || "";
  if (location.pathname.endsWith("collection")) {
    title += " - " + (loaderData?.i18n?.collection || "");
  }

  return [{ title: title + " - DSP2B" }];
};

type LoaderData = {
  user: UserAuth | null;
  pageUser: PublicUser;
  self: boolean;
};

export default function User() {
  const loader = useLoaderData<LoaderData>();
  const { t } = useTranslation();
  const location = useLocation();

  return (
    <div className="flex flex-col gap-3">
      <Card
        bodyStyle={{
          padding: "8px",
        }}
      >
        <div>
          <div className="flex flex-row justify-between">
            <div></div>
            <div className="flex flex-col gap-1 items-center">
              <Avatar
                style={{
                  width: 64,
                  height: 64,
                }}
                src={loader.pageUser.avatar || undefined}
              >
                {loader.pageUser.username.substring(0, 2)}
              </Avatar>
              <Typography.Text>{loader.pageUser.username}</Typography.Text>
              <Typography.Text type="secondary">
                {loader.pageUser.description}
              </Typography.Text>
            </div>
            <div className="">
              <Link to={"./edit"}>
                <Button icon={<EditOutlined />} size="small">
                  {t("edit")}
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </Card>
      <Tabs
        activeKey={
          location.pathname.endsWith("collection") ? "collection" : "blueprint"
        }
        items={[
          {
            key: "blueprint",
            label: (
              <Link to="./" style={{ color: "unset" }}>
                {t("blueprint")}
              </Link>
            ),
          },
          {
            key: "collection",
            label: (
              <Link to="./collection" style={{ color: "unset" }}>
                {t("blueprint_collection")}
              </Link>
            ),
          },
        ]}
      ></Tabs>
      <Outlet />
    </div>
  );
}
