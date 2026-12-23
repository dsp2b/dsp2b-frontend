import { useSyncExternalStore } from "react";

// 与 app.css 中的 --breakpoint-md: 51.3125rem（16px 根字号下 821px）保持同一单位与数值
export const DESKTOP_QUERY = "(min-width: 51.3125rem)";

function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

const getDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;
const getServerDesktop = () => true;

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribeDesktop, getDesktop, getServerDesktop);
}
