import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"

import { Spinner } from "~/components/ui/spinner"

function Checkbox({
  className,
  busy = false,
  disabled = false,
  ...props
}: CheckboxPrimitive.Root.Props & {
  // 进行中（例如正在保存）：不可点，勾换成转圈
  busy?: boolean
}) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn(
        // after 把可点区域撑大：桌面上下各 10px，手机凑够 44px（after 从边框内侧算起，要扣掉 1px 边框）
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input transition-colors outline-none after:absolute after:-inset-x-3 after:-inset-y-2.5 max-md:after:-inset-[15px] not-data-checked:not-aria-invalid:hover:border-ring data-checked:hover:not-disabled:bg-primary-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-busy:cursor-wait data-busy:opacity-100! aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground dark:data-checked:bg-primary",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        {busy ? <Spinner aria-hidden="true" className="size-3" /> : <CheckIcon />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
