import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";

export function ScopedFilterDrawer({
  open,
  onOpenChange,
  title,
  clearLabel,
  liveCountLabel,
  activeCount,
  isLoading,
  onClear,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  clearLabel: string;
  liveCountLabel: string;
  activeCount: number;
  isLoading: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-hidden p-0">
        <SheetHeader className="shrink-0 border-b">
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
          {open && children}
        </div>

        <SheetFooter className="shrink-0 flex-row items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={activeCount === 0}
            onClick={onClear}
            className="min-h-11 px-4 md:min-h-9"
          >
            {clearLabel}
          </Button>
          <Button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-busy={isLoading}
            className="min-h-11 flex-1 gap-2 md:min-h-9"
          >
            {isLoading && <Spinner className="size-4" aria-hidden="true" />}
            <span>{liveCountLabel}</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function ScopedDirDrawer({
  open,
  onOpenChange,
  title,
  liveCountLabel,
  isLoading,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  liveCountLabel: string;
  isLoading: boolean;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-hidden p-0">
        <SheetHeader className="shrink-0 border-b">
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
          {open && children}
        </div>

        <SheetFooter className="shrink-0">
          <Button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-busy={isLoading}
            className="min-h-11 w-full gap-2 md:min-h-9"
          >
            {isLoading && <Spinner className="size-4" aria-hidden="true" />}
            <span>{liveCountLabel}</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
