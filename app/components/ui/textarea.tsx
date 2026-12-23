import * as React from "react"
import { cn } from "cn"

function Textarea({
  className,
  busy = false,
  disabled = false,
  ...props
}: React.ComponentProps<"textarea"> & {
  // 进行中：暂时不可编辑，读屏软件会播报“忙碌”
  busy?: boolean
}) {
  return (
    <textarea
      data-slot="textarea"
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-base transition-colors outline-none hover:not-aria-invalid:border-ring placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
