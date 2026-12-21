import { oauth_type } from "@prisma/client";
import type { LoaderFunction } from "react-router";
import { discordOAuth } from "~/services/auth.server";
import { handleOAuthCallbackRoute } from "./callback.server";

export const loader: LoaderFunction = async ({ request }) => {
  return handleOAuthCallbackRoute(request, discordOAuth, oauth_type.discord);
};
