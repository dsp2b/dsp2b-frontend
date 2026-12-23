import type { LoaderFunctionArgs } from "react-router";
import { buildLlmsTxt, normalizeOrigin } from "~/utils/seo";

export async function loader({ request }: LoaderFunctionArgs) {
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const body = buildLlmsTxt(origin);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
