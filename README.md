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

## 帮助我们翻译

[Crowdin](https://crowdin.com/project/dsp2b) 是一个在线的多语言翻译平台。如果您有兴趣帮助我们翻译 DSP2B 的相关内容，您可以在 Crowdin 上找到 DSP2B 项目，并开始进行翻译工作。

### 开启所见即所得模式

访问：[https://www.dsp2b.com/ach-UG](https://www.dsp2b.com/ach-UG) 即可开启所见即所得模式
