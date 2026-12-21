// 限流统计窗口始终向过去回看
export function windowStartFromSeconds(
  seconds: number,
  now: number = Date.now()
): Date {
  return new Date(now - Math.max(0, seconds) * 1000);
}

// 兼容直接传入未来时间戳的调用方（如 upload.tsx:48），将其镜像为向过去回看相同跨度
export function normalizeWindowStart(
  since: Date,
  now: number = Date.now()
): Date {
  const ts = since.getTime();
  if (ts > now) {
    return new Date(2 * now - ts);
  }
  return since;
}

// 窗口内已有 count 次记录时，允许上限为 limit（最多执行 limit 次）
export function isRateLimited(count: number, limit: number): boolean {
  return count >= limit;
}
