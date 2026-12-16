import { json } from "~/utils/httputils";
import { LoaderFunction } from "react-router";
import { Outlet, isRouteErrorResponse, useRouteError } from "react-router";
import { Typography } from 'antd';
import { getLocale } from '~/utils/i18n';

export function ErrorBoundary() {
  const error = useRouteError();
  let data = "Unknown Error";
  if (isRouteErrorResponse(error)) {
    data =
      typeof error.data === "string"
        ? error.data
        : error.data?.msg || error.statusText || "Unknown Error";
  } else if (error instanceof Error) {
    data = error.message;
  }
  return <Typography.Title level={3}>{data}</Typography.Title>;
}

export const loader: LoaderFunction = async ({ params, request }) => {
  let lng = getLocale(request);
  if (!lng) {
    throw new Response('Page not found', {
      status: 404,
      statusText: 'Not Found',
    });
  }
  return json({});
};

export default function Language() {
  return <Outlet />;
}
