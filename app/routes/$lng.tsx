import { json } from "~/utils/httputils";
import { type LoaderFunction, Outlet, useParams, useRouteError } from "react-router";
import { useTranslation } from "react-i18next";
import { getLocaleByURL } from "~/utils/i18n";
import { ErrorView } from "~/components/layout/error-view";

export function ErrorBoundary() {
  const error = useRouteError();
  const params = useParams();
  const { i18n } = useTranslation("shell");
  const locale =
    params.lng === "zh-CN" || params.lng === "en"
      ? params.lng
      : i18n.language || "zh-CN";

  return <ErrorView error={error} locale={locale} />;
}

export const loader: LoaderFunction = async ({ request }) => {
  const lng = getLocaleByURL(request.url);
  if (!lng) {
    throw new Response("Page not found", {
      status: 404,
      statusText: "Not Found",
    });
  }
  return json({});
};

export default function Language() {
  return <Outlet />;
}
