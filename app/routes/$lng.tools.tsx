import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useTranslation } from "react-i18next";
import { BoxIcon, ExternalLinkIcon } from "lucide-react";
import i18next from "~/i18next.server";
import { Button } from "~/components/ui/button";
import { json } from "~/utils/httputils";
import { getLocale } from "~/utils/i18n";
import {
  buildPageMeta,
  normalizeOrigin,
  robotsNoIndex,
} from "~/utils/seo";
import { PREVIEW_IMAGE, tools } from "~/utils/tools";

export const handle = {
  i18n: ["tools"],
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const locale = getLocale(request);
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const [t, tSeo] = await Promise.all([
    i18next.getFixedT(request, "tools"),
    i18next.getFixedT(request, "seo"),
  ]);
  return json({
    i18n: {
      tools: t("title"),
    },
    seo: {
      origin,
      locale,
      description: tSeo("tools_description"),
      robots: locale === "ach-UG" ? robotsNoIndex() : null,
    },
  });
};

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as
    | {
        i18n?: { tools?: string };
        seo?: {
          origin: string;
          locale: string;
          description: string;
          robots: string | null;
        };
      }
    | undefined;
  const title = "DSP2B - " + (loaderData?.i18n?.tools || "");
  const seo = loaderData?.seo;
  if (!seo) {
    return [{ title }];
  }
  return buildPageMeta({
    title,
    description: seo.description,
    origin: seo.origin,
    locale: seo.locale,
    pathWithoutLocale: "/tools",
    robots: seo.robots,
    ogType: "website",
  });
};

export default function Tools() {
  const { t } = useTranslation("tools");
  const preview = tools[0];
  const calculators = tools.filter((tool) => tool.group === "calculator");

  return (
    <div className="mx-auto w-full max-w-[1120px]">
      <h1 className="text-[25px] font-semibold">{t("title")}</h1>

      <section className="mt-5 grid items-center gap-[18px] md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] md:gap-[34px]">
        <img
          src={PREVIEW_IMAGE.src}
          width={PREVIEW_IMAGE.width}
          height={PREVIEW_IMAGE.height}
          alt={t("preview_image_alt")}
          className="block h-auto w-full rounded-[10px] border border-border"
        />
        <div>
          <h2 className="text-[23px] font-semibold">{t(preview.nameKey)}</h2>
          <p className="mt-1 text-foreground">{t(preview.descKey)}</p>
          <ul className="mt-3.5 mb-5 grid list-disc gap-[5px] pl-[18px] text-muted-foreground">
            {preview.featureKeys.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
          <Button
            nativeButton={false}
            size="lg"
            render={
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <BoxIcon data-icon="inline-start" aria-hidden="true" />
            {t("preview_open")}
            <span className="sr-only">{t("opens_new_window")}</span>
          </Button>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {t("preview_hint")}
          </p>
        </div>
      </section>

      <section className="mt-[46px]">
        <h2 className="text-[19px] font-semibold">{t("production_title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("production_desc")}</p>
        <ul className="mt-3 border-t border-border">
          {calculators.map((tool) => (
            <li key={tool.id} className="border-b border-border">
              <a
                href={tool.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1 py-5 md:grid-cols-[44px_minmax(0,1fr)_auto] md:gap-x-[18px]"
              >
                {tool.icon ? (
                  <img
                    src={tool.icon}
                    alt=""
                    width={44}
                    height={44}
                    className="size-10 md:size-11"
                  />
                ) : (
                  <span aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <b className="text-[17px] font-semibold group-hover:text-primary">
                    {t(tool.nameKey)}
                  </b>
                  <p className="text-foreground">{t(tool.descKey)}</p>
                  <ul className="mt-1 flex flex-wrap gap-x-[22px] gap-y-0.5 text-sm text-muted-foreground">
                    {tool.featureKeys.map((key) => (
                      <li key={key}>{t(key)}</li>
                    ))}
                    {tool.gameVersion && tool.gameVersionKey ? (
                      <li>
                        {t(tool.gameVersionKey, {
                          version: tool.gameVersion,
                        })}
                      </li>
                    ) : null}
                  </ul>
                </div>
                <span className="col-start-2 flex items-center gap-1.5 text-primary md:col-start-3 md:row-start-1">
                  {tool.host}
                  <ExternalLinkIcon className="size-4" aria-hidden="true" />
                  <span className="sr-only">{t("opens_new_window")}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
