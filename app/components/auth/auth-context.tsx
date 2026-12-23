import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { UserContext } from "~/context-manager";
import { notify } from "~/components/layout/notify";
import { safeReturnTo } from "~/utils/return-to";
import type { AuthMode, RequireLoginReason } from "./auth-card";
import {
  type PendingAction,
  consumeOAuthSuccessCookie,
  consumePendingActionForPath,
  savePendingAction,
  writeLastAuthMethod,
} from "./pending-action";

const LazyAuthDialog = lazy(() =>
  import("./auth-dialog").then((m) => ({ default: m.AuthDialog }))
);

export type PendingActionHandler<P = unknown> = (payload: P) => void;

export type RequireLoginFn = (
  action?: PendingAction | null,
  reason?: RequireLoginReason
) => void;

interface AuthContextValue {
  requireLogin: RequireLoginFn;
  openAuthDialog: (options?: {
    mode?: AuthMode;
    reason?: RequireLoginReason;
    action?: PendingAction | null;
  }) => void;
  preloadAuthNamespace: () => void;
  registerPendingHandler: (
    kind: string,
    handler: PendingActionHandler<any>
  ) => () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  locale,
  children,
}: {
  locale: string;
  children: ReactNode;
}) {
  const { user } = useContext(UserContext);
  const location = useLocation();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  // 不传 "auth" 命名空间，避免每个未登录页面在首屏自动请求 auth.json
  const { i18n } = useTranslation(undefined, { useSuspense: false });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<AuthMode>("login");
  const [dialogReason, setDialogReason] = useState<
    RequireLoginReason | undefined
  >(undefined);
  const [activeAction, setActiveAction] = useState<PendingAction | null>(null);

  const handlersRef = useRef<Map<string, PendingActionHandler<any>>>(new Map());
  const waitingAfterLoginRef = useRef<PendingAction | null>(null);
  // 登录返回后要继续的操作，对应的组件可能还没水合（列表靠后的卡片分批水合），等它登记时再执行
  const unclaimedRef = useRef<PendingAction | null>(null);

  const preloadAuthNamespace = useCallback(() => {
    void import("./auth-dialog");
    if (!i18n.hasLoadedNamespace("auth")) {
      void i18n.loadNamespaces("auth");
    }
  }, [i18n]);

  const executeAction = useCallback(
    (action: PendingAction): boolean => {
      if (action.kind === "publish") {
        navigate(`/${locale}/create/blueprint`);
        return true;
      }
      const handler = handlersRef.current.get(action.kind);
      if (handler) {
        handler(action.payload);
        return true;
      }
      return false;
    },
    [locale, navigate]
  );

  const registerPendingHandler = useCallback(
    (kind: string, handler: PendingActionHandler<any>) => {
      handlersRef.current.set(kind, handler);
      const unclaimed = unclaimedRef.current;
      if (unclaimed?.kind === kind) {
        unclaimedRef.current = null;
        handler(unclaimed.payload);
      }
      return () => {
        if (handlersRef.current.get(kind) === handler) {
          handlersRef.current.delete(kind);
        }
      };
    },
    []
  );

  const openAuthDialog = useCallback(
    (options?: {
      mode?: AuthMode;
      reason?: RequireLoginReason;
      action?: PendingAction | null;
    }) => {
      preloadAuthNamespace();
      setDialogMode(options?.mode ?? "login");
      setDialogReason(options?.reason);
      setActiveAction(options?.action ?? null);
      setDialogOpen(true);
    },
    [preloadAuthNamespace]
  );

  const requireLogin = useCallback<RequireLoginFn>(
    (action, reason) => {
      if (user) {
        if (action) {
          executeAction(action);
        }
        return;
      }
      openAuthDialog({ mode: "login", reason, action: action ?? null });
    },
    [user, executeAction, openAuthDialog]
  );

  const handleOpenChange = useCallback((open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      setActiveAction(null);
      setDialogReason(undefined);
    }
  }, []);

  const currentReturnTo = useMemo(() => {
    if (activeAction?.kind === "publish") {
      return `/${locale}/create/blueprint`;
    }
    return safeReturnTo(
      `${location.pathname}${location.search}${location.hash}`
    );
  }, [activeAction, locale, location.pathname, location.search, location.hash]);

  const handleBeforeOAuth = useCallback(() => {
    if (activeAction && activeAction.kind !== "publish") {
      savePendingAction(
        window.sessionStorage,
        activeAction,
        location.pathname
      );
    }
  }, [activeAction, location.pathname]);

  const handleDialogSuccess = useCallback(
    (info: { mode: AuthMode; method: "password" }) => {
      const pending = activeAction;
      setDialogOpen(false);
      setActiveAction(null);
      setDialogReason(undefined);

      const tAuth = i18n.getFixedT(locale, "auth");
      const toastKey =
        info.mode === "reset"
          ? "toast_reset_done"
          : info.mode === "register"
            ? "toast_registered"
            : "toast_logged_in";
      notify.success(tAuth(toastKey));

      if (pending) {
        waitingAfterLoginRef.current = pending;
      }
      // 刷新根 loader（更新 UserContext）与当前页面 loader，不整页刷新
      revalidator.revalidate();
    },
    [activeAction, i18n, locale, revalidator]
  );

  // 密码登录成功后等待 user 与 loader 刷新完成，再执行一次待办操作
  useEffect(() => {
    if (!user || revalidator.state !== "idle") return;
    const pending = waitingAfterLoginRef.current;
    if (!pending) return;
    waitingAfterLoginRef.current = null;
    executeAction(pending);
  }, [user, revalidator.state, executeAction]);

  // 第三方登录返回后记录“上次用过”，并在回到同一页面时执行一次 sessionStorage 里的待办操作
  useEffect(() => {
    if (!user) return;
    const oauthMethod = consumeOAuthSuccessCookie();
    if (oauthMethod) {
      writeLastAuthMethod(window.localStorage, oauthMethod);
    }
    const stored = consumePendingActionForPath(
      window.sessionStorage,
      location.pathname
    );
    if (stored && !executeAction(stored)) {
      unclaimedRef.current = stored;
    }
    // 离开这个页面就不再继续
    return () => {
      unclaimedRef.current = null;
    };
  }, [user, location.pathname, executeAction]);

  const value = useMemo<AuthContextValue>(
    () => ({
      requireLogin,
      openAuthDialog,
      preloadAuthNamespace,
      registerPendingHandler,
    }),
    [requireLogin, openAuthDialog, preloadAuthNamespace, registerPendingHandler]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {dialogOpen && (
        <Suspense fallback={null}>
          <LazyAuthDialog
            open={dialogOpen}
            onOpenChange={handleOpenChange}
            mode={dialogMode}
            onModeChange={setDialogMode}
            locale={locale}
            reason={dialogReason}
            returnTo={currentReturnTo}
            onSuccess={handleDialogSuccess}
            onBeforeOAuth={handleBeforeOAuth}
          />
        </Suspense>
      )}
    </AuthContext.Provider>
  );
}

export function useRequireLogin(): RequireLoginFn {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useRequireLogin must be used within AuthProvider");
  }
  return ctx.requireLogin;
}

export function useAuthDialog() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuthDialog must be used within AuthProvider");
  }
  return {
    openAuthDialog: ctx.openAuthDialog,
    preloadAuthNamespace: ctx.preloadAuthNamespace,
  };
}

export function usePendingAction<P = unknown>(
  kind: string,
  handler: PendingActionHandler<P>
) {
  const ctx = useContext(AuthContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!ctx) return;
    return ctx.registerPendingHandler(kind, (payload: P) => {
      handlerRef.current(payload);
    });
  }, [ctx, kind]);
}
