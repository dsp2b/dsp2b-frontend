# DSP2B
> 戴森球计划 蓝图社区

## 运行

```bash
pnpm install
# 复制环境变量, 如果你不开发后端的话, 直接复制 .env.production 即可
cp .env.example .env
# dev
pnpm run dev
# build
pnpm run build
# 本地跑生产服务（容器里 schema 由 deploy/helm 的 initContainer 推，本地手动跑一次即可）
pnpm run migrate && pnpm start
```

## 布局图渲染 Worker

布局图由独立的后台进程 `scripts/cover-worker.ts` 通过真实 3D 预览工具渲染，默认读取 `/data/cover-jobs` 队列并写入 `/data/dsp2b/layout/`（可通过 `COVER_JOBS_DIR`、`STORAGE_ROOT`、`EDITOR_URL`、`CHROMIUM_PATH` 覆盖）。

```bash
# 常驻运行（处理新发布/更新蓝图的渲染任务）
pnpm run cover-worker

# 处理当前队列后退出
node scripts/cover-worker.ts --once

# 批量补全旧蓝图布局图（从新到旧，断点续跑，新任务优先，可用 --limit 限制张数）
node scripts/cover-worker.ts --backfill --limit 50

# 查看队列统计与最近失败记录
node scripts/cover-worker.ts --status
```

线上补全旧蓝图：把 `deploy/helm/values.yaml` 的 `coverWorker.backfill` 设为 `true` 再部署，常驻进程会在空闲时逐张补图，画多久歇多久。只有没上传图、也没停用布局图的蓝图才画。同时只有一个进程能干活（锁在 MongoDB 的 `worker_lock` 里），另开的会一直等。补完后要重新扫描一遍，删除 `/data/cover-jobs/backfill-cursor.json`。

失败达到 3 次、建筑占比低于 1%（`too sparse`）或代码超过 300 KB（`too large`，内存不够画）的记录存放在 `/data/cover-jobs/failed/<blueprint_id>.json`。

## 帮助我们翻译

[Crowdin](https://crowdin.com/project/dsp2b) 是一个在线的多语言翻译平台。如果您有兴趣帮助我们翻译 DSP2B 的相关内容，您可以在 Crowdin 上找到 DSP2B 项目，并开始进行翻译工作。

### 开启所见即所得模式

访问：[https://www.dsp2b.com/ach-UG](https://www.dsp2b.com/ach-UG) 即可开启所见即所得模式
