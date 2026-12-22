import * as React from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useTranslation } from "react-i18next"
import { cn } from "cn"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { useResolvedTheme } from "~/lib/use-resolved-theme"
import { markToasterReady } from "~/components/layout/notify"

// 轻提示只用于操作结果。颜色全部取自主题变量
function Toaster({ className, ...props }: ToasterProps) {
  const { t } = useTranslation("ui")
  const theme = useResolvedTheme()

  React.useEffect(() => {
    markToasterReady()
  }, [])
  return (
    <Sonner
      data-slot="toaster"
      theme={theme}
      className={cn("toaster group", className)}
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-primary" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--normal-bg-hover": "var(--accent)",
          "--normal-border-hover": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          description: "text-muted-foreground!",
        },
        closeButtonAriaLabel: t("close_toast"),
      }}
      containerAriaLabel={t("notifications")}
      {...props}
    />
  )
}

export { Toaster }
