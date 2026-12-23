import { Link } from "react-router";
import { useTranslation } from "react-i18next";

export function SiteFooter({ locale }: { locale: string }) {
  const { t } = useTranslation("shell");

  return (
    <footer
      data-slot="site-footer"
      className="mt-auto border-t border-border bg-card text-sm text-muted-foreground"
    >
      <div className="mx-auto flex max-w-[1360px] flex-col items-center gap-2 px-4 py-6 text-center md:px-6">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Link
            to={`/${locale}`}
            className="inline-flex min-h-11 items-center px-1 text-muted-foreground hover:text-primary md:min-h-8"
          >
            {t("footer_home")}
          </Link>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <Link
            to={`/${locale}/tools`}
            className="inline-flex min-h-11 items-center px-1 text-muted-foreground hover:text-primary md:min-h-8"
          >
            {t("footer_tools")}
          </Link>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <a
            href="https://github.com/dsp2b/dsp2b-frontend"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center px-1 text-muted-foreground hover:text-primary md:min-h-8"
          >
            GitHub
          </a>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <a
            href="https://store.steampowered.com/app/1366540/_/?l=schinese"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center px-1 text-muted-foreground hover:text-primary md:min-h-8"
          >
            {t("footer_dsp")}
          </a>
        </div>
        <p className="text-xs text-muted-foreground">{t("footer_copyright")}</p>
      </div>
    </footer>
  );
}
