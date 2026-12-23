// React 默认把超过 12.8KB 的 Suspense 内容放到 HTML 末尾的隐藏块，再由脚本搬回原位。
// 列表数据在渲染前已全部取到，拆开只会让分页条先出现再被顶下去，
// 不运行脚本的爬虫也看不到这些卡片，所以整页按原顺序输出。
export const SSR_STREAM_OPTIONS = {
  progressiveChunkSize: Number.POSITIVE_INFINITY,
};
