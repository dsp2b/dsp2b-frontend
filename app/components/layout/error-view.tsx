import { isRouteErrorResponse } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";

type ErrorKind = "not_found" | "forbidden" | "server";

function classifyError(error: unknown): { kind: ErrorKind; status?: number } {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      return { kind: "not_found", status: 404 };
    }
    if (error.status === 401 || error.status === 403) {
      return { kind: "forbidden", status: error.status };
    }
    return { kind: "server", status: error.status };
  }
  return { kind: "server" };
}

export function ErrorView({
  error,
  locale,
}: {
  error: unknown;
  locale: string;
}) {
  const { t } = useTranslation("shell");
  const { kind, status } = classifyError(error);

  const isZh = locale.toLowerCase().startsWith("zh");

  const fallback = {
    not_found: {
      title: isZh ? "找不到这个页面" : "Page not found",
      desc: isZh
        ? "链接可能已失效，或内容已被删除。"
        : "The link may be broken or the content may have been removed.",
    },
    forbidden: {
      title: isZh ? "没有权限查看" : "Access denied",
      desc: isZh
        ? "你没有查看此页面的权限，请先登录对应账号。"
        : "You do not have permission to view this page.",
    },
    server: {
      title: isZh ? "服务暂时出了点问题" : "Something went wrong",
      desc: isZh
        ? "处理请求时发生异常，请稍后重试。"
        : "The server ran into a problem. Please try again later.",
    },
  };

  // shell 命名空间在根级错误边界可能未加载，兜底文案保证不裸露键名
  const title = t(`error_${kind}_title`, { defaultValue: fallback[kind].title });
  const description = t(`error_${kind}_desc`, {
    defaultValue: fallback[kind].desc,
  });
  const backLabel = t("error_back_home", {
    defaultValue: isZh ? "返回首页" : "Back to home",
  });
  const retryLabel = t("error_retry", {
    defaultValue: isZh ? "重试" : "Retry",
  });

  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <Empty className="max-w-md border border-border bg-card">
        <EmptyHeader>
          {status && (
            <span className="font-num text-3xl font-bold text-muted-foreground">
              {status}
            </span>
          )}
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center gap-2">
          <Button
            nativeButton={false}
            render={<a href={`/${locale}`} />}
          >
            {backLabel}
          </Button>
          {kind === "server" && (
            <Button
              variant="outline"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.location.reload();
                }
              }}
            >
              {retryLabel}
            </Button>
          )}
        </EmptyContent>
      </Empty>
    </div>
  );
}
