import { json } from "~/utils/httputils";
import { LoaderFunction } from "react-router";
import { Outlet, isRouteErrorResponse, useRouteError } from "react-router";
import { Typography } from 'antd';
import { getLocale } from '~/utils/i18n';

export function CatchBoundary() {
  let error = useRouteError();
  let data = 'Unknown Error';
  if (isRouteErrorResponse(error)) {
    data = error.data;
  } else if (error instanceof Error) {
    data = error.message;
  }
  return <Typography.Title>{data}</Typography.Title>;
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
