// 限流统计窗口始终向过去回看
export function windowStartFromSeconds(
  seconds: number,
  now: number = Date.now()
): Date {
  return new Date(now - Math.max(0, seconds) * 1000);
}

// 窗口内已有 count 次记录时，允许上限为 limit（最多执行 limit 次）
export function isRateLimited(count: number, limit: number): boolean {
  return count >= limit;
}
