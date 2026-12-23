/**
 * 正在进行的跳转如果只是同一个列表翻页，返回目标页码；换了筛选、排序等其他条件返回 null。
 * 翻页时保留原来的内容并在页码上显示进度，换条件时才换成占位。
 */
export function pagingTarget(currentSearch: string, nextSearch: string): number | null {
  const current = new URLSearchParams(currentSearch);
  const next = new URLSearchParams(nextSearch);
  const page = Number(next.get("page") ?? 1);
  current.delete("page");
  next.delete("page");
  current.sort();
  next.sort();
  if (current.toString() !== next.toString()) return null;
  return Number.isInteger(page) && page > 0 ? page : 1;
}
