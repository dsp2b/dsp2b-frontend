import { useState } from "react";
import { useTranslation } from "react-i18next";

import MarkdownView from "~/components/MarkdownView";
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Textarea } from "~/components/ui/textarea";

export type DescriptionSectionProps = {
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

export function DescriptionSection({
  value,
  error,
  onChange,
}: DescriptionSectionProps) {
  const { t } = useTranslation("publish");
  const [tab, setTab] = useState<"write" | "preview">("write");

  return (
    <Field invalid={Boolean(error)}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor="blueprint-description">
          {t("description_label")}
        </FieldLabel>
        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (next === "write" || next === "preview") {
              setTab(next);
            }
          }}
        >
          <TabsList>
            <TabsTrigger value="write">{t("description_write")}</TabsTrigger>
            <TabsTrigger value="preview">{t("description_preview")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {tab === "write" ? (
        <FieldControl
          render={
            <Textarea
              id="blueprint-description"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={t("description_placeholder")}
              aria-invalid={Boolean(error) || undefined}
              className="min-h-32"
            />
          }
        />
      ) : (
        <div className="min-h-32 rounded-lg border border-input bg-card px-3 py-2.5 text-sm">
          {value.trim() ? (
            <MarkdownView id="publish-desc-preview" content={value} />
          ) : (
            <p className="text-muted-foreground">
              {t("description_preview_empty")}
            </p>
          )}
        </div>
      )}

      {error ? (
        <FieldError match>{error}</FieldError>
      ) : (
        <FieldDescription>{t("description_hint")}</FieldDescription>
      )}
    </Field>
  );
}
