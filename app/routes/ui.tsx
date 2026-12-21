import { useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router"
import { toast } from "sonner"
import {
  CircleCheckIcon,
  CopyIcon,
  DownloadIcon,
  GlobeIcon,
  InfoIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { UserContext } from "~/context-manager"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog"
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card"
import { Checkbox } from "~/components/ui/checkbox"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "~/components/ui/combobox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty"
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "~/components/ui/input-group"
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "~/components/ui/pagination"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "~/components/ui/popover"
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select"
import { Separator } from "~/components/ui/separator"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet"
import { Skeleton } from "~/components/ui/skeleton"
import { Toaster } from "~/components/ui/sonner"
import { Spinner } from "~/components/ui/spinner"
import { Switch } from "~/components/ui/switch"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { Textarea } from "~/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "~/components/ui/tooltip"
import { Label } from "~/components/ui/label"
import { json } from "~/utils/httputils"
import {
  RESOLVED_THEME_COOKIE,
  THEME_CLASS,
  THEME_COOKIE,
  parseThemePreference,
  resolveTheme,
  serializeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "~/utils/theme"

// 只在开发环境或 UI_CHECK=1 时开放，线上返回 404
export const loader = () => {
  if (process.env.NODE_ENV === "production" && process.env.UI_CHECK !== "1") {
    throw new Response("Not Found", { status: 404 })
  }
  return json({})
}

export const handle = { i18n: ["common", "ui"] }

// 悬停和聚焦的真实样式靠 :hover / :focus-visible；静态示意时把同一组类直接写上
const HOVER: Record<string, string> = {
  default: "bg-primary-hover",
  outline: "bg-muted border-primary",
  secondary: "bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_8%)]",
  ghost: "bg-muted",
  destructive: "bg-muted",
  link: "underline",
}
const FOCUS = "border-ring ring-3 ring-ring/50"
const INPUT_HOVER = "border-ring"
const INPUT_FOCUS = "border-ring ring-3 ring-ring/50"

type ButtonVariant = NonNullable<ComponentProps<typeof Button>["variant"]>

const AVATAR_SIZES = ["xs", "sm", "default", "lg", "xl"] as const

// 每个控件都要有的六种状态
const STATES = ["default", "hover", "focus", "disabled", "invalid", "busy"] as const
type StateName = (typeof STATES)[number]

type TriggerProps = Partial<ComponentProps<typeof TabsTrigger>>

// 一组标签页；first、second 是加在前两个标签上的状态属性
function TabDemo({
  check,
  variant = "default",
  first,
  second,
}: {
  check: string
  variant?: "default" | "line"
  first?: TriggerProps
  second?: TriggerProps
}) {
  const { t } = useTranslation("ui")
  return (
    <Tabs defaultValue="blueprints" data-check={check} className="w-full min-w-0">
      <TabsList variant={variant} aria-label={variant === "line" ? t("tabs_line") : t("tabs_default")}>
        <TabsTrigger value="blueprints" {...first}>
          {t("tabs_blueprints")}
        </TabsTrigger>
        <TabsTrigger value="collections" {...second}>
          {t("tabs_collections")}
        </TabsTrigger>
        <TabsTrigger value="drafts" disabled>
          {t("tabs_drafts")}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="blueprints" className="text-muted-foreground">
        {t("tabs_content")}
      </TabsContent>
      <TabsContent value="collections" className="text-muted-foreground">
        {t("tabs_content")}
      </TabsContent>
    </Tabs>
  )
}

function Section({ title, check, children }: { title: ReactNode; check: string; children: ReactNode }) {
  return (
    <section
      data-check={check}
      className="grid gap-4 border-t border-border pt-6 lg:grid-cols-[180px_minmax(0,1fr)]"
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>}
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  )
}

// 一个状态一个格子：上面是控件，下面是状态名
function State({ name, check, children }: { name: ReactNode; check: string; children: ReactNode }) {
  return (
    <div data-check={check} className="flex min-w-0 flex-col items-center gap-1.5">
      {children}
      <span className="text-center text-xs text-muted-foreground">{name}</span>
    </div>
  )
}

function isBlank(value: unknown) {
  return String(value ?? "").trim().length === 0
}

export default function UI() {
  const { t } = useTranslation("ui")
  const { lng } = useParams()
  const user = useContext(UserContext)
  // 服务端已经按 cookie 定好了主题，从这里接着切，刷新时不会闪
  const rootTheme: ResolvedTheme = user.darkMode === "dark" ? "dark" : "light"
  const [preference, setPreference] = useState<ThemePreference>(() =>
    parseThemePreference(user.styleMode)
  )
  // 跟随系统时沿用 root.tsx 的结果（它会监听系统偏好）；在本页切到跟随时自己读一次
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [compress, setCompress] = useState(true)
  const [menuSort, setMenuSort] = useState("new")
  const [notify, setNotify] = useState(true)
  const anchor = useComboboxAnchor()

  const theme =
    preference === "system"
      ? (systemTheme ?? rootTheme)
      : resolveTheme(preference, false)

  // 跟随系统：系统切换深浅色时立即跟着变
  useEffect(() => {
    if (preference !== "system") return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const apply = () => setSystemTheme(resolveTheme("system", media.matches))
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [preference])

  const choosePreference = (next: ThemePreference) => {
    setPreference(next)
    if (next === "system") {
      setSystemTheme(
        resolveTheme("system", window.matchMedia("(prefers-color-scheme: dark)").matches)
      )
    }
  }

  useEffect(() => {
    // root.tsx 把 class 放在 <body>，别的入口可能放在 <html>，两处一起改才不会互相覆盖
    for (const el of [document.documentElement, document.body]) {
      el.classList.toggle(THEME_CLASS, theme === "dark")
    }
    document.cookie = `${THEME_COOKIE}=${serializeThemePreference(preference)};path=/`
    document.cookie = `${RESOLVED_THEME_COOKIE}=${theme};path=/`
  }, [theme, preference])

  useEffect(() => {
    // 隐藏旧版 antd 的顶栏和页脚，否则量不出组件自身的溢出
    document.body.classList.add("ui-check")
    return () => document.body.classList.remove("ui-check")
  }, [])

  const roles = [
    { value: "main", label: t("option_main") },
    { value: "by", label: t("option_by") },
    { value: "mid", label: t("option_mid") },
    { value: "need", label: t("option_need") },
  ]
  const roleItems = roles.map((r) => (
    <SelectItem key={r.value} value={r.value}>
      {r.label}
    </SelectItem>
  ))
  const collections = [t("collection_1"), t("collection_2"), t("collection_3")]
  const otherLng = lng === "en" ? "zh-CN" : "en"
  const stateLabels: Record<StateName, string> = {
    default: t("state_default"),
    hover: t("state_hover"),
    focus: t("state_focus"),
    disabled: t("state_disabled"),
    invalid: t("state_invalid"),
    busy: t("state_busy"),
  }
  const variantLabels: Record<ButtonVariant, string> = {
    default: t("variant_default"),
    outline: t("variant_outline"),
    secondary: t("variant_secondary"),
    ghost: t("variant_ghost"),
    destructive: t("variant_destructive"),
    link: t("variant_link"),
  }
  // 每种按钮样式用一句站点里真实会出现的文字
  const buttons: Array<[variant: ButtonVariant, label: string, icon?: ReactNode]> = [
    ["default", t("btn_copy"), <CopyIcon key="i" data-icon="inline-start" />],
    ["outline", t("btn_cancel")],
    ["secondary", t("btn_draft")],
    ["ghost", t("btn_more")],
    ["destructive", t("btn_delete"), <TrashIcon key="i" data-icon="inline-start" />],
    ["link", t("btn_view_all")],
  ]
  // 变量名与 app.css 里的语义颜色一一对应
  const colours: Array<[token: string, label: string]> = [
    ["background", t("color_background")],
    ["foreground", t("color_foreground")],
    ["card", t("color_card")],
    ["popover", t("color_popover")],
    ["primary", t("color_primary")],
    ["primary-hover", t("color_primary_hover")],
    ["secondary", t("color_secondary")],
    ["muted", t("color_muted")],
    ["accent", t("color_accent")],
    ["destructive", t("color_destructive")],
    ["warning", t("color_warning")],
    ["success", t("color_success")],
    ["border", t("color_border")],
    ["input", t("color_input")],
    ["ring", t("color_ring")],
  ]

  return (
    <TooltipProvider>
      <main className="ui-root mx-auto flex min-h-dvh w-full min-w-0 max-w-6xl flex-col gap-8 p-4 md:p-6">
        <Toaster position="top-center" />
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">{t("title")}</h1>
            <p className="text-muted-foreground">{t("intro")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t("theme")}</span>
              <ToggleGroup
                variant="outline"
                spacing={0}
                aria-label={t("theme")}
                value={[preference]}
                onValueChange={(value) => {
                  const next = (value as ThemePreference[])[0]
                  if (next) choosePreference(next)
                }}
              >
                <ToggleGroupItem value="system">{t("theme_system")}</ToggleGroupItem>
                <ToggleGroupItem value="light">{t("theme_light")}</ToggleGroupItem>
                <ToggleGroupItem value="dark">{t("theme_dark")}</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t("language")}</span>
              <Button
                data-check="language"
                variant="outline"
                nativeButton={false}
                render={<Link to={`/${otherLng}/ui`} />}
              >
                <GlobeIcon data-icon="inline-start" />
                {t("switch_language")}
              </Button>
            </div>
          </div>
        </header>

        <Section title={t("section_colors")} check="colors">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-3">
            {colours.map(([token, label]) => (
              <div key={token} data-check={`color-${token}`}>
                <div className="h-12 rounded-md border border-border" style={{ background: `var(--${token})` }} />
                <p className="mt-1 text-sm">--{token}</p>
                <p className="text-xs text-muted-foreground">{t(label)}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("section_buttons")} check="button">
          <p className="text-sm text-muted-foreground">{t("state_preview_note")}</p>
          {buttons.map(([variant, label, icon]) => (
            <Row key={variant} label={variantLabels[variant]}>
              <State name={t("state_default")} check={`button-${variant}-default`}>
                <Button variant={variant}>
                  {icon}
                  {t(label)}
                </Button>
              </State>
              <State name={t("state_hover")} check={`button-${variant}-hover`}>
                <Button variant={variant} tabIndex={-1} className={HOVER[variant]}>
                  {icon}
                  {t(label)}
                </Button>
              </State>
              <State name={t("state_focus")} check={`button-${variant}-focus`}>
                <Button variant={variant} tabIndex={-1} className={FOCUS}>
                  {icon}
                  {t(label)}
                </Button>
              </State>
              <State name={t("state_disabled")} check={`button-${variant}-disabled`}>
                <Button variant={variant} disabled>
                  {icon}
                  {t(label)}
                </Button>
              </State>
              <State name={t("state_invalid")} check={`button-${variant}-invalid`}>
                <Button variant={variant} aria-invalid="true">
                  {icon}
                  {t(label)}
                </Button>
              </State>
              <State name={t("state_busy")} check={`button-${variant}-busy`}>
                <Button variant={variant} busy>
                  {t("btn_busy")}
                </Button>
              </State>
            </Row>
          ))}
          <Row>
            <State name="lg" check="button-size-lg">
              <Button size="lg">{t("btn_publish")}</Button>
            </State>
            <State name="sm" check="button-size-sm">
              <Button variant="outline" size="sm">
                {t("btn_cancel")}
              </Button>
            </State>
            <State name="icon" check="button-size-icon">
              <Button variant="outline" size="icon" aria-label={t("btn_save")}>
                <StarIcon />
              </Button>
            </State>
          </Row>
        </Section>

        <Section title={t("section_inputs")} check="input">
          <div className="grid w-full max-w-xl gap-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <State name={t("state_default")} check="input-default">
                <Input className="w-full" placeholder={t("input_title_placeholder")} />
              </State>
              <State name={t("state_hover")} check="input-hover">
                <Input className={`w-full ${INPUT_HOVER}`} tabIndex={-1} placeholder={t("input_title_placeholder")} />
              </State>
              <State name={t("state_focus")} check="input-focus">
                <Input className={`w-full ${INPUT_FOCUS}`} tabIndex={-1} placeholder={t("input_title_placeholder")} />
              </State>
              <State name={t("state_disabled")} check="input-disabled">
                <Input className="w-full" disabled defaultValue={t("input_title_placeholder")} />
              </State>
              <State name={t("state_invalid")} check="input-invalid">
                <Input className="w-full" aria-invalid="true" defaultValue="1800" />
              </State>
              <State name={t("state_busy")} check="input-busy">
                <Input className="w-full" busy defaultValue="1800" />
              </State>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <State name={t("notes_default")} check="textarea-default">
                <Textarea className="w-full" rows={2} placeholder={t("input_markdown")} />
              </State>
              <State name={t("state_hover")} check="textarea-hover">
                <Textarea className={`w-full ${INPUT_HOVER}`} rows={2} tabIndex={-1} placeholder={t("input_markdown")} />
              </State>
              <State name={t("state_focus")} check="textarea-focus">
                <Textarea className={`w-full ${INPUT_FOCUS}`} rows={2} tabIndex={-1} placeholder={t("input_markdown")} />
              </State>
              <State name={t("notes_disabled")} check="textarea-disabled">
                <Textarea className="w-full" rows={2} disabled defaultValue={t("input_markdown")} />
              </State>
              <State name={t("notes_invalid")} check="textarea-invalid">
                <Textarea className="w-full" rows={2} aria-invalid="true" defaultValue={t("input_markdown")} />
              </State>
              <State name={t("state_busy")} check="textarea-busy">
                <Textarea className="w-full" rows={2} busy defaultValue={t("input_markdown")} />
              </State>
            </div>
          </div>
          <div data-check="label" className="flex w-full max-w-xl flex-col gap-2">
            <Label htmlFor="ui-plain-input">{t("input_title")}</Label>
            <Input id="ui-plain-input" placeholder={t("input_title_placeholder")} />
          </div>
          <div className="grid w-full max-w-xl gap-5">
            <div data-check="input-group-icon">
              <InputGroup>
                <InputGroupInput placeholder={t("input_search")} aria-label={t("input_with_icon")} />
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-button">
              <InputGroup>
                <InputGroupInput placeholder={t("input_title_placeholder")} aria-label={t("input_with_button")} />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton>{t("search")}</InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-unit">
              <InputGroup>
                <InputGroupInput
                  inputMode="numeric"
                  defaultValue="2400"
                  aria-label={t("input_with_unit")}
                  className="text-right font-num font-bold tabular-nums"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{t("input_per_min")}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-hover">
              <InputGroup className={INPUT_HOVER}>
                <InputGroupInput placeholder={t("input_search")} aria-label={t("input_with_icon")} tabIndex={-1} />
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-focus">
              <InputGroup className={INPUT_FOCUS}>
                <InputGroupInput placeholder={t("input_search")} aria-label={t("input_with_icon")} tabIndex={-1} />
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-invalid">
              <InputGroup>
                <InputGroupInput aria-invalid="true" defaultValue="abc" aria-label={t("input_rate")} />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{t("input_per_min")}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-disabled">
              <InputGroup>
                <InputGroupInput disabled defaultValue={t("input_search")} aria-label={t("input_with_icon")} />
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div data-check="input-group-busy">
              <InputGroup>
                <InputGroupInput busy defaultValue="1800" aria-label={t("input_rate")} />
                <InputGroupAddon align="inline-end">
                  <Spinner />
                </InputGroupAddon>
              </InputGroup>
            </div>
          </div>
        </Section>

        <Section title={t("section_selection")} check="selection">
          <Row label={t("select_label")}>
            <State name={t("state_default")} check="select-default">
              <Select items={roles} defaultValue="main">
                <SelectTrigger className="w-40" aria-label={t("select_label")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
            <State name={t("state_hover")} check="select-hover">
              <Select items={roles} defaultValue="main">
                <SelectTrigger className={`w-40 ${INPUT_HOVER}`} tabIndex={-1} aria-label={t("select_label")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
            <State name={t("state_focus")} check="select-focus">
              <Select items={roles} defaultValue="main">
                <SelectTrigger className={`w-40 ${INPUT_FOCUS}`} tabIndex={-1} aria-label={t("select_label")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
            <State name={t("state_disabled")} check="select-disabled">
              <Select items={roles} defaultValue="main" disabled>
                <SelectTrigger className="w-40" aria-label={t("select_label")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
            <State name={t("state_invalid")} check="select-invalid">
              <Select items={roles} defaultValue={null}>
                <SelectTrigger className="w-40" aria-invalid="true" aria-label={t("select_label")}>
                  <SelectValue placeholder={t("select_placeholder")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
            <State name={t("state_busy")} check="select-busy">
              <Select items={roles} defaultValue="main" disabled>
                <SelectTrigger className="w-40" busy aria-label={t("select_label")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>{roleItems}</SelectGroup>
                </SelectContent>
              </Select>
            </State>
          </Row>
          <Row label={t("checkbox_label")}>
            <State name={t("state_default")} check="checkbox-default">
              <Checkbox />
            </State>
            <State name={t("state_hover")} check="checkbox-hover">
              <Checkbox className="border-ring" />
            </State>
            <State name={t("state_focus")} check="checkbox-focus">
              <Checkbox className={FOCUS} />
            </State>
            <State name={t("state_checked")} check="checkbox-checked">
              <Checkbox defaultChecked />
            </State>
            <State name={t("checkbox_indeterminate")} check="checkbox-indeterminate">
              <Checkbox indeterminate />
            </State>
            <State name={t("state_disabled")} check="checkbox-disabled">
              <Checkbox defaultChecked disabled />
            </State>
            <State name={t("state_invalid")} check="checkbox-invalid">
              <Checkbox aria-invalid="true" />
            </State>
            <State name={t("state_busy")} check="checkbox-busy">
              <Checkbox defaultChecked busy />
            </State>
          </Row>
          <Row label={t("radio_label")}>
            {STATES.map((state) => (
              <FieldSet key={state} className="w-full max-w-xl" data-check={`radio-${state}`}>
                <FieldLegend>{stateLabels[state]}</FieldLegend>
                <RadioGroup
                  defaultValue="new"
                  disabled={state === "disabled"}
                  aria-invalid={state === "invalid"}
                >
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      value="new"
                      className={state === "hover" ? "border-ring" : state === "focus" ? FOCUS : undefined}
                      busy={state === "busy"}
                    />
                    <FieldLabel>{t("radio_new")}</FieldLabel>
                  </Field>
                  <Field orientation="horizontal">
                    <RadioGroupItem value="popular" disabled={state === "busy"} />
                    <FieldLabel>{t("radio_popular")}</FieldLabel>
                  </Field>
                </RadioGroup>
              </FieldSet>
            ))}
          </Row>
          <Row label={t("switch_label")}>
            <State name={stateLabels.default} check="switch-default">
              <Switch aria-label={t("state_off")} />
            </State>
            <State name={t("state_on")} check="switch-on">
              <Switch defaultChecked />
            </State>
            <State name={t("state_hover")} check="switch-hover">
              <Switch className="opacity-80" />
            </State>
            <State name={t("state_focus")} check="switch-focus">
              <Switch className={FOCUS} />
            </State>
            <State name={t("switch_disabled_off")} check="switch-disabled">
              <Switch disabled />
            </State>
            <State name={t("switch_disabled_on")} check="switch-disabled-on">
              <Switch defaultChecked disabled />
            </State>
            <State name={t("state_invalid")} check="switch-invalid">
              <Switch aria-invalid="true" />
            </State>
            <State name={t("state_busy")} check="switch-busy">
              <Switch defaultChecked busy />
            </State>
          </Row>
          <Row label={t("toggle_group")}>
            {STATES.map((state) => (
              <State key={state} name={stateLabels[state]} check={`toggle-group-${state}`}>
                <ToggleGroup
                  variant="outline"
                  spacing={0}
                  defaultValue={["cards"]}
                  disabled={state === "disabled"}
                  aria-label={t("toggle_group")}
                >
                  <ToggleGroupItem
                    value="cards"
                    busy={state === "busy"}
                    className={state === "hover" ? "bg-muted text-foreground" : state === "focus" ? FOCUS : undefined}
                  >
                    {t("toggle_cards")}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="list" aria-invalid={state === "invalid"}>
                    {t("toggle_list")}
                  </ToggleGroupItem>
                </ToggleGroup>
              </State>
            ))}
            <State name={t("state_checked")} check="toggle-group-multiple">
              <ToggleGroup variant="outline" defaultValue={["a"]} aria-label={t("field_products")}>
                <ToggleGroupItem value="a">A</ToggleGroupItem>
                <ToggleGroupItem value="b">B</ToggleGroupItem>
                <ToggleGroupItem value="c" disabled>
                  C
                </ToggleGroupItem>
              </ToggleGroup>
            </State>
          </Row>
          <Row>
            <TabDemo check="tabs-default" />
            <TabDemo check="tabs-hover" first={{ className: "text-foreground" }} />
            <TabDemo check="tabs-focus" first={{ className: FOCUS }} />
            <TabDemo check="tabs-disabled" first={{ disabled: true }} />
            <TabDemo check="tabs-invalid" second={{ "aria-invalid": true }} />
            <TabDemo check="tabs-busy" first={{ busy: true }} />
            <TabDemo check="tabs-line" variant="line" />
          </Row>
        </Section>

        <Section title={t("section_fields")} check="field">
          <form
            className="grid max-w-xl gap-5"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              setSubmitting(true)
              window.setTimeout(() => {
                setSubmitting(false)
                toast.info(t("toast_info"))
              }, 1500)
            }}
          >
            <FieldGroup>
              <Field
                data-check="field-valid"
                name="ui-title"
                validate={(value) => (isBlank(value) ? t("field_title_required") : "")}
              >
                <FieldLabel>{t("field_title")}</FieldLabel>
                <Input placeholder={t("input_title_placeholder")} />
                <FieldDescription>{t("field_title_desc")}</FieldDescription>
                <FieldError />
              </Field>
              <Field
                data-check="field-textarea"
                name="ui-notes"
                validationMode="onBlur"
                validate={(value) => (String(value ?? "").length <= 20 ? "" : t("field_textarea_error"))}
              >
                <FieldLabel>{t("field_textarea")}</FieldLabel>
                <FieldControl render={<Textarea rows={3} placeholder={t("input_markdown")} />} />
                <FieldDescription>{t("field_textarea_desc")}</FieldDescription>
                <FieldError />
              </Field>
              <Field data-check="field-invalid" invalid>
                <FieldLabel>{t("field_products")}</FieldLabel>
                <Input />
                <FieldDescription>{t("field_products_hint")}</FieldDescription>
                <FieldError>{t("field_products_error")}</FieldError>
              </Field>
              <Field data-check="field-disabled" disabled>
                <FieldLabel>{t("input_title")}</FieldLabel>
                <Input defaultValue={t("input_title")} />
                <FieldDescription>{t("input_hint")}</FieldDescription>
              </Field>
              <Field data-check="field-busy">
                <FieldLabel>{t("input_rate")}</FieldLabel>
                <Input busy defaultValue="1800" />
              </Field>
              <Field data-check="field-checkbox" orientation="horizontal">
                <Checkbox defaultChecked />
                <FieldLabel>{t("checkbox_label")}</FieldLabel>
              </Field>
              <Field data-check="field-switch" orientation="horizontal">
                <Switch checked={notify} onCheckedChange={setNotify} />
                <FieldLabel>{t("switch_label")}</FieldLabel>
              </Field>
              <Field data-check="field-select" name="ui-role">
                <FieldLabel>{t("select_label")}</FieldLabel>
                <Select items={roles} defaultValue="main">
                  <SelectTrigger className="w-full" aria-label={t("select_label")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>{roleItems}</SelectContent>
                </Select>
                <FieldDescription>{t("input_hint")}</FieldDescription>
              </Field>
              <Field data-check="field-combobox">
                <FieldLabel>{t("combobox_label")}</FieldLabel>
                <Combobox multiple items={collections} defaultValue={[collections[1]]}>
                  <ComboboxChips ref={anchor}>
                    <ComboboxValue>
                      {(value: string[]) => (
                        <>
                          {value.map((item) => (
                            <ComboboxChip key={item}>{item}</ComboboxChip>
                          ))}
                          <ComboboxChipsInput placeholder={t("combobox_placeholder")} />
                        </>
                      )}
                    </ComboboxValue>
                  </ComboboxChips>
                  <ComboboxContent anchor={anchor}>
                    <ComboboxEmpty>{t("combobox_empty")}</ComboboxEmpty>
                    <ComboboxList>
                      {(item: string) => (
                        <ComboboxItem key={item} value={item}>
                          {item}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
                <FieldDescription>{t("combobox_placeholder")}</FieldDescription>
              </Field>
              <Button data-check="field-submit" type="submit" className="justify-self-start" busy={submitting}>
                {t("field_submit")}
              </Button>
            </FieldGroup>
          </form>
        </Section>

        <Section title={t("section_overlays")} check="overlay">
          <Row>
            <Dialog>
              <DialogTrigger data-check="dialog" render={<Button variant="outline" />}>
                {t("dialog_open")}
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t("dialog_title")}</DialogTitle>
                  <DialogDescription>{t("dialog_desc")}</DialogDescription>
                </DialogHeader>
                <div className="text-sm">{t("dialog_body")}</div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>{t("btn_cancel")}</DialogClose>
                  <Button>{t("dialog_continue")}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <AlertDialog>
              <AlertDialogTrigger data-check="alert-dialog" render={<Button variant="destructive" />}>
                {t("alert_dialog_open")}
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("alert_dialog_title")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("alert_dialog_desc")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("btn_cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive">{t("alert_dialog_confirm")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Sheet>
              <SheetTrigger data-check="sheet" render={<Button variant="outline" />}>
                {t("sheet_open")}
              </SheetTrigger>
              <SheetContent data-check="sheet-content">
                <SheetHeader>
                  <SheetTitle>{t("sheet_title")}</SheetTitle>
                  <SheetDescription>{t("sheet_desc")}</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-3 px-4 text-sm">
                  <p>{t("sheet_body")}</p>
                  <Input aria-label={t("input_title")} />
                  <Select items={roles} defaultValue="main">
                    <SelectTrigger className="w-full" aria-label={t("select_label")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>{roleItems}</SelectContent>
                  </Select>
                </div>
                <SheetFooter>
                  <SheetClose render={<Button />}>{t("sheet_apply")}</SheetClose>
                </SheetFooter>
              </SheetContent>
            </Sheet>
            <DropdownMenu>
              <DropdownMenuTrigger data-check="menu" render={<Button variant="outline" />}>
                {t("menu_open")}
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-48">
                <DropdownMenuGroup>
                  <DropdownMenuItem>
                    <CopyIcon />
                    {t("btn_copy")}
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <DownloadIcon />
                    {t("menu_save_file")}
                  </DropdownMenuItem>
                  <DropdownMenuItem>{t("menu_share")}</DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <InfoIcon />
                      {t("menu_submenu")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {collections.map((c) => (
                        <DropdownMenuItem key={c}>{c}</DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem checked={compress} onCheckedChange={setCompress}>
                  {t("compress")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={menuSort} onValueChange={setMenuSort}>
                  <DropdownMenuRadioItem value="new">{t("radio_new")}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="popular">{t("radio_popular")}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t("menu_edit")}</DropdownMenuLabel>
                  <DropdownMenuItem variant="destructive">
                    <TrashIcon />
                    {t("btn_delete")}
                    <DropdownMenuShortcut>Del</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <State name={t("tooltip_open")} check="tooltip">
              <Tooltip>
                <TooltipTrigger render={<Button variant="outline" size="icon" />}>
                  <CopyIcon />
                </TooltipTrigger>
                <TooltipContent>{t("tooltip_text")}</TooltipContent>
              </Tooltip>
            </State>
            <Popover>
              <PopoverTrigger data-check="popover" render={<Button variant="outline" />}>
                {t("popover_open")}
              </PopoverTrigger>
              <PopoverContent>
                <PopoverTitle>{t("popover_title")}</PopoverTitle>
                <PopoverDescription>{t("popover_desc")}</PopoverDescription>
              </PopoverContent>
            </Popover>
            <State name={t("toast_open_success")} check="toast-success">
              <Button onClick={() => toast.success(t("toast_success"))}>
                <CircleCheckIcon data-icon="inline-start" />
                {t("toast_success")}
              </Button>
            </State>
            <State name={t("toast_open_info")} check="toast-info">
              <Button variant="outline" onClick={() => toast.info(t("toast_info"))}>
                <InfoIcon data-icon="inline-start" />
                {t("toast_info")}
              </Button>
            </State>
            <State name={t("toast_open_warning")} check="toast-warning">
              <Button variant="outline" onClick={() => toast.warning(t("toast_warning"))}>
                <TriangleAlertIcon data-icon="inline-start" />
                {t("toast_warning")}
              </Button>
            </State>
            <State name={t("toast_open_error")} check="toast-error">
              <Button variant="destructive" onClick={() => toast.error(t("toast_error"))}>
                <TrashIcon data-icon="inline-start" />
                {t("toast_error")}
              </Button>
            </State>
          </Row>
        </Section>

        <Section title={t("section_states")} check="state">
          <Row>
            <div data-check="alert-default" className="w-full">
              <Alert>
                <InfoIcon />
                <AlertTitle>{t("alert_default_title")}</AlertTitle>
                <AlertDescription>{t("alert_default_desc")}</AlertDescription>
              </Alert>
            </div>
            <div data-check="alert-info" className="w-full">
              <Alert variant="info">
                <InfoIcon />
                <AlertTitle>{t("alert_info_title")}</AlertTitle>
                <AlertDescription>{t("alert_info_desc")}</AlertDescription>
              </Alert>
            </div>
            <div data-check="alert-success" className="w-full">
              <Alert variant="success">
                <CircleCheckIcon />
                <AlertTitle>{t("alert_success_title")}</AlertTitle>
                <AlertDescription>{t("alert_success_desc")}</AlertDescription>
              </Alert>
            </div>
            <div data-check="alert-warning" className="w-full">
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertTitle>{t("alert_warning_title")}</AlertTitle>
                <AlertDescription>{t("alert_warning_desc")}</AlertDescription>
              </Alert>
            </div>
            <div data-check="alert-destructive" className="w-full">
              <Alert variant="destructive">
                <TriangleAlertIcon />
                <AlertTitle>{t("alert_destructive_title")}</AlertTitle>
                <AlertDescription>{t("alert_destructive_desc")}</AlertDescription>
                <AlertAction>
                  <Button variant="outline" size="sm" onClick={() => toast.info(t("toast_info"))}>
                    {t("alert_retry")}
                  </Button>
                </AlertAction>
              </Alert>
            </div>
          </Row>
          <Row>
            <div data-check="skeleton" className="flex w-full max-w-sm flex-col gap-3" role="status" aria-label={t("skeleton_aria")}>
              <Skeleton className="aspect-3/2 w-full rounded-lg" />
              <Skeleton className="h-5 w-3/5" />
              <Skeleton className="h-6 w-4/5" />
              <span className="text-xs text-muted-foreground">{t("skeleton_note")}</span>
            </div>
            <div data-check="spinner" className="flex items-center gap-3">
              <Spinner />
              <Spinner className="size-6" />
              <span className="text-sm text-muted-foreground">{t("spinner_note")}</span>
            </div>
          </Row>
          <div data-check="empty" className="mx-auto w-full max-w-md">
            <Empty className="border border-border">
              <EmptyHeader>
                <SearchIcon className="size-10 text-muted-foreground" />
                <EmptyTitle>{t("empty_title")}</EmptyTitle>
                <EmptyDescription>{t("empty_desc")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button>{t("btn_publish")}</Button>
              </EmptyContent>
            </Empty>
          </div>
        </Section>

        <Section title={t("section_display")} check="display">
          <Row>
            <Badge data-check="badge-default">{t("badge_default")}</Badge>
            <Badge data-check="badge-secondary" variant="secondary">
              {t("badge_secondary")}
            </Badge>
            <Badge data-check="badge-destructive" variant="destructive">
              {t("badge_destructive")}
            </Badge>
            <Badge data-check="badge-outline" variant="outline">
              {t("badge_outline")}
            </Badge>
            <Badge data-check="badge-ghost" variant="ghost">
              {t("badge_ghost")}
            </Badge>
            <Badge data-check="badge-link" variant="link">
              {t("badge_link")}
            </Badge>
          </Row>
          <Row>
            <Card data-check="card" className="w-full max-w-sm">
              <CardHeader>
                <CardTitle>{t("card_title")}</CardTitle>
                <CardDescription>{t("card_desc")}</CardDescription>
                <CardAction>
                  <Button variant="ghost" size="icon-sm" aria-label={t("card_action")}>
                    <StarIcon />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="text-muted-foreground">{t("card_content")}</CardContent>
              <CardFooter>
                <span className="text-xs text-muted-foreground">{t("card_footer")}</span>
              </CardFooter>
            </Card>
            <Card data-check="card-sm" size="sm" className="w-full max-w-xs">
              <CardHeader>
                <CardTitle>{t("card_title")}</CardTitle>
              </CardHeader>
              <CardContent className="text-muted-foreground">{t("card_desc")}</CardContent>
            </Card>
          </Row>
          <Row label={`${t("avatar_image")} · ${t("avatar_sizes")}`}>
            {AVATAR_SIZES.map((size) => (
              <Avatar key={size} size={size} data-check={`avatar-${size}`}>
                <AvatarImage src="/images/icons/item_recipe/nanotube.png" alt={t("avatar_image")} />
                <AvatarFallback>{t("avatar_fallback")}</AvatarFallback>
              </Avatar>
            ))}
          </Row>
          <Row label={t("avatar_broken")}>
            {AVATAR_SIZES.filter((size) => size !== "xs").map((size) => (
              <Avatar key={size} size={size} data-check={`avatar-broken-${size}`}>
                <AvatarImage src="/images/does-not-exist.png" alt="" />
                <AvatarFallback>{t("avatar_fallback")}</AvatarFallback>
              </Avatar>
            ))}
          </Row>
          <Row>
            <div data-check="separator" className="flex h-8 w-full max-w-xs items-center gap-3">
              <span className="text-xs text-muted-foreground">A</span>
              <Separator className="flex-1" />
              <span className="text-xs text-muted-foreground">B</span>
              <Separator orientation="vertical" className="h-full" />
              <span className="text-xs text-muted-foreground">C</span>
            </div>
            <State name={t("separator_with_text")} check="separator-text">
              <div className="flex w-full max-w-xs items-center gap-3 text-xs text-muted-foreground">
                <Separator className="flex-1" />
                <span>{t("separator_or")}</span>
                <Separator className="flex-1" />
              </div>
            </State>
          </Row>
          <div data-check="table" className="w-full overflow-hidden rounded-lg ring-1 ring-border">
            <Table>
              <TableCaption>{t("table_caption")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("table_blueprint")}</TableHead>
                  <TableHead>{t("table_product")}</TableHead>
                  <TableHead className="text-right">{t("table_rate")}</TableHead>
                  <TableHead className="text-right">{t("table_copies")}</TableHead>
                  <TableHead>{t("table_actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">{t("table_row_1")}</TableCell>
                  <TableCell>{t("card_title")}</TableCell>
                  <TableCell className="text-right font-num font-bold tabular-nums">1,800</TableCell>
                  <TableCell className="text-right font-num tabular-nums">1,204</TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" aria-label={t("table_copy")}>
                      <CopyIcon />
                    </Button>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">{t("table_row_2")}</TableCell>
                  <TableCell>{t("option_need")}</TableCell>
                  <TableCell className="text-right font-num font-bold tabular-nums">960</TableCell>
                  <TableCell className="text-right font-num tabular-nums">388</TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" aria-label={t("table_copy")}>
                      <CopyIcon />
                    </Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <State name={t("pagination_note")} check="pagination">
            <Pagination className="w-auto">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious href="#" />
                </PaginationItem>
                <PaginationItem>
                  <PaginationLink href="#" isActive>
                    1
                  </PaginationLink>
                </PaginationItem>
                <PaginationItem>
                  <PaginationLink href="#">2</PaginationLink>
                </PaginationItem>
                <PaginationItem>
                  <PaginationEllipsis />
                </PaginationItem>
                <PaginationItem>
                  <PaginationLink href="#">9</PaginationLink>
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext href="#" />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </State>
        </Section>
      </main>
    </TooltipProvider>
  )
}
