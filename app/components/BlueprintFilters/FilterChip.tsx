import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";

import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import { Button } from "~/components/ui/button";
import { formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";

/** 筛选条件按钮，首页和蓝图集共用。带 count 时显示数量，为 0 且没选中时不能点 */
export function FilterChip({
  active,
  count,
  trait,
  children,
  ...props
}: {
  active: boolean;
  count?: number;
  trait?: string;
  children: ReactNode;
} & Omit<ComponentProps<typeof Button>, "children" | "className">) {
  const locale = useLocale();
  const disabled = count === 0 && !active;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={active}
      disabled={disabled}
      {...props}
      className={cn(
        "h-9 gap-1.5 px-3 font-normal max-md:h-11",
        active &&
          "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80",
        disabled && "opacity-40"
      )}
    >
      {trait && (
        <TraitIcon
          trait={trait}
          className={cn("size-4", active ? "text-primary" : "text-muted-foreground")}
        />
      )}
      <span>{children}</span>
      {count !== undefined && (
        <span
          className={cn(
            "font-[family-name:var(--font-num)] text-xs tabular-nums",
            active ? "text-foreground" : "text-muted-foreground"
          )}
        >
          {formatCount(count, locale)}
        </span>
      )}
    </Button>
  );
}
