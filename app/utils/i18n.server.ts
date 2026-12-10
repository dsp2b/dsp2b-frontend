import { redirect } from "react-router";
import i18next from "~/i18next.server";

export async function i18nRedirect({ request }: { request: Request }) {
  // 在路径前面加上语言前缀,然后重定向
  let locale = await i18next.getLocale(request);
  if (!locale) {
    return new Response("Not Found", { status: 404 });
  }
  const url = new URL(request.url);
  let path = `/${locale}${url.pathname}`;
  if (url.search) {
    path += url.search;
  }
  return redirect(path, 301);
}
