import * as React from "react"

// 当前实际生效的主题：看 <html> 和 <body> 上有没有深色 class，并跟着变化。
// 服务端渲染时没有 DOM，固定按浅色算，挂载后自动更正。
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  for (const el of [document.documentElement, document.body]) {
    observer.observe(el, { attributes: true, attributeFilter: ["class"] })
  }
  return () => observer.disconnect()
}

function getSnapshot() {
  return document.documentElement.classList.contains("dark") ||
    document.body.classList.contains("dark")
    ? "dark"
    : "light"
}

const getServerSnapshot = () => "light" as const

export function useResolvedTheme(): "light" | "dark" {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
