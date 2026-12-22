import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData } from "react-router";
import { AuthPageView } from "~/components/auth/auth-page";
import {
  type AuthPageLoaderData,
  loadAuthPage,
} from "~/components/auth/auth-page.server";
import { buildPageMeta, robotsNoIndex } from "~/utils/seo";

export const handle = {
  i18n: ["common", "ui", "shell", "auth"],
};

export async function loader({ request }: LoaderFunctionArgs) {
  return loadAuthPage(request, "register");
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const pageData = loaderData as AuthPageLoaderData | undefined;
  return buildPageMeta({
    title: `${pageData?.title || "DSP2B"} - DSP2B`,
    robots: robotsNoIndex(),
    noindexOnly: true,
  });
};

export default function RegisterPage() {
  const data = useLoaderData<AuthPageLoaderData>();
  return (
    <AuthPageView
      mode="register"
      locale={data.locale}
      returnTo={data.returnTo}
      oauthError={data.oauthError}
    />
  );
}
