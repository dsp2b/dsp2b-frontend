ARG BASEIMAGE=node:26-bookworm-slim

FROM ${BASEIMAGE}

EXPOSE 3000

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

# 启用 pnpm（Node 镜像自带 corepack 时优先使用，否则回退到 npm 全局安装）
RUN (corepack enable && corepack prepare pnpm@12.23.0 --activate) || npm install -g pnpm@12.23.0

WORKDIR /www

COPY . .

CMD [ "node", "./server.mjs" ]
