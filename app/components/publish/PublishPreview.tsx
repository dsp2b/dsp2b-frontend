import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { BlueprintCard } from "~/components/BlueprintCard";
import type { CardSummaryProduct } from "~/utils/card-summary";
import type { CoverSource } from "~/utils/cover";
import type { PublishState } from "~/utils/publish-state";

export type PublishPreviewProps = {
  state: PublishState;
  coverSources: readonly CoverSource[];
  user: { id: string; username: string; avatar?: string | null };
};

export function PublishPreview({
  state,
  coverSources,
  user,
}: PublishPreviewProps) {
  const { t } = useTranslation("publish");

  const products = useMemo<CardSummaryProduct[]>(() => {
    return state.items.map((item) => {
      if (item.role === null) {
        return {
          item_id: item.item_id,
          role: null,
          rate: null,
          count: item.legacyCount ?? item.rate ?? 0,
        };
      }
      const signedRate =
        item.rate === null
          ? null
          : item.role === "input"
            ? -Math.abs(item.rate)
            : Math.abs(item.rate);
      return {
        item_id: item.item_id,
        role: item.role,
        rate: signedRate,
        count: signedRate === null ? 0 : Math.round(signedRate),
      };
    });
  }, [state.items]);

  const showCard = state.phase === "ready";

  return (
    <aside
      aria-label={t("preview_heading")}
      className="flex flex-col gap-3 lg:sticky lg:top-20"
    >
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t("preview_heading")}
      </p>
      {showCard ? (
        <BlueprintCard
          preview
          title={state.title || t("title_label")}
          purpose={state.purpose}
          traits={state.traits}
          coverSources={coverSources}
          products={products}
          buildings={state.buildings}
          icons={state.icons}
          user={user}
          likeCount={0}
          copyCount={0}
        />
      ) : (
        <div className="flex aspect-[3/2] items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground">
          {t("preview_placeholder")}
        </div>
      )}
    </aside>
  );
}
