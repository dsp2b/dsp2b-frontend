import type { LoaderFunctionArgs } from "react-router";
import prisma from "~/db.server";
import { getSitemapEntries } from "~/services/sitemap.server";
import { buildSitemapXml, normalizeOrigin } from "~/utils/seo";

export async function loader({ request }: LoaderFunctionArgs) {
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const entries = await getSitemapEntries(prisma);
  const xml = buildSitemapXml(origin, entries);

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // 每次请求反映最新增删与公开状态变更
      "Cache-Control": "no-cache",
    },
  });
}
