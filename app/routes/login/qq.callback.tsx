import { oauth_type } from "@prisma/client";
import type { LoaderFunction } from "react-router";
import { qqOAuth } from "~/services/auth.server";
import { handleOAuthCallbackRoute } from "./callback.server";

export const loader: LoaderFunction = async ({ request }) => {
  return handleOAuthCallbackRoute(request, qqOAuth, oauth_type.qq);
};
