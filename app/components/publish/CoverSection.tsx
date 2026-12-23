import { useTranslation } from "react-i18next";

import { Cover } from "~/components/Cover";
import { ImageUploader } from "~/components/ImageUploader";
import { Button } from "~/components/ui/button";
import { coverSources, type CoverBuilding, type CoverIcons } from "~/utils/cover";

export type CoverSectionProps = {
  pics: string[];
  noLayout: boolean;
  layoutUrl: string | null;
  icons: CoverIcons | null;
  buildings: readonly CoverBuilding[];
  title: string;
  error?: string;
  onPicsChange: (pics: string[]) => void;
  onRemoveLayout: () => void;
  onUseLayout: () => void;
  onUploadBusyChange: (busy: boolean) => void;
};

export function CoverSection({
  pics,
  noLayout,
  layoutUrl,
  icons,
  buildings,
  title,
  error,
  onPicsChange,
  onRemoveLayout,
  onUseLayout,
  onUploadBusyChange,
}: CoverSectionProps) {
  const { t } = useTranslation("publish");
  const hasUploads = pics.length > 0;

  // 默认封面槽：显示布局图（或“发布后自动生成”占位）或蓝图图标
  const fallbackSources = coverSources({
    pics: [],
    layoutUrl,
    noLayout,
    icons,
    buildings,
  });

  // 有上传图时不会生成布局图，不能写“发布后自动生成”
  const pendingText = hasUploads ? t("cover_layout_unused") : t("cover_layout_pending");

  const hintText = hasUploads
    ? noLayout
      ? t("cover_hint_uploads_no_layout")
      : t("cover_hint_uploads")
    : noLayout
      ? t("cover_hint_icons")
      : t("cover_hint_layout");

  return (
    <section
      id="publish-cover"
      tabIndex={-1}
      aria-labelledby="publish-cover-label"
      className="flex flex-col gap-3 outline-none"
    >
      <span
        id="publish-cover-label"
        className="text-sm leading-none font-medium text-foreground"
      >
        {t("cover_label")}
      </span>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
        <div className="relative w-39 shrink-0 overflow-hidden rounded-lg ring-1 ring-border/60">
          <Cover
            sources={fallbackSources}
            title={title || t("cover_label")}
            size="card"
            decorative
          />
          {!noLayout && !layoutUrl && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#0E1726]/75 px-2 text-center text-xs font-medium text-[#DCE8F5]">
              {pendingText}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <div className="text-sm font-medium text-foreground">
            {noLayout
              ? t("cover_hint_icons")
              : layoutUrl
                ? t("cover_layout_label")
                : pendingText}
          </div>
          {noLayout ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onUseLayout}
            >
              {t("cover_use_layout")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRemoveLayout}
            >
              {t("cover_remove")}
            </Button>
          )}
        </div>
      </div>

      <ImageUploader
        type="blueprint"
        value={pics}
        onChange={onPicsChange}
        onBusyChange={onUploadBusyChange}
      />

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{hintText}</p>
      )}
    </section>
  );
}
