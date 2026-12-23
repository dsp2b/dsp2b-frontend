import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

import { Spinner } from "~/components/ui/spinner"

function Switch({
  className,
  size = "default",
  busy = false,
  disabled = false,
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
  // 进行中（例如正在保存）：不可点，滑块换成转圈
  busy?: boolean
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn(
        // after 把可点区域撑大：桌面上下各 8px，手机上下各 14px，凑够 44px
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all outline-none after:absolute after:-inset-x-3 after:-inset-y-2 max-md:after:-inset-y-3.5 not-data-checked:not-aria-invalid:hover:opacity-80 data-checked:hover:not-disabled:bg-primary-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50 data-busy:cursor-wait data-busy:opacity-100!",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none grid place-items-center rounded-full bg-background transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-checked:bg-primary-foreground dark:data-unchecked:bg-foreground"
      >
        {busy && <Spinner aria-hidden="true" className="size-3 text-foreground" />}
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
