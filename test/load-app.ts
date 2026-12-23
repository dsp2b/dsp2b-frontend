import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { createServer, type ViteDevServer } from "vite";

// 用 Vite 加载真正的路由和服务模块（~/ 别名、tsx、JSON），让测试直接调用 loader / action。
// 会连数据库的测试只认 DSP2B_TEST_DATABASE_URL，绝不退回 DATABASE_URL
export const TEST_DB_URL = process.env.DSP2B_TEST_DATABASE_URL;
export const SKIP_WITHOUT_DB = !TEST_DB_URL && "未设置 DSP2B_TEST_DATABASE_URL";

export type App = {
  load: <T = any>(file: string) => Promise<T>;
  /** 到目前为止真正执行过的 app 模块；懒加载、还没用到的不在内 */
  loaded: () => string[];
  close: () => Promise<void>;
};

export async function loadApp(): Promise<App> {
  // 没有测试库时给一个连不上的地址，保证不会碰到环境里的 DATABASE_URL
  process.env.DATABASE_URL = TEST_DB_URL ?? "mongodb://127.0.0.1:1/none";
  process.env.SESSION_SECRET = "test-secret";
  process.env.RPC_URL = "http://rpc.test";
  process.env.EMAIL_HOST = "127.0.0.1";
  const server: ViteDevServer = await createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
  });
  return {
    load: (file) => server.ssrLoadModule(`/app/${file}`) as Promise<any>,
    loaded: () => {
      const root = `${server.config.root}/app/`;
      const files = new Set<string>();
      for (const node of server.environments.ssr.moduleGraph.idToModuleMap.values()) {
        if (node.file?.startsWith(root) && node.transformResult) {
          files.add(node.file.slice(root.length));
        }
      }
      return [...files].sort();
    },
    close: () => server.close(),
  };
}

export type RpcCall = { method: string; path: string; body: any };

// 替换全局 fetch：记录发往 Go 服务的请求，其余地址一律报错
export function stubRpc(reply: (call: RpcCall) => Response) {
  const original = globalThis.fetch;
  const calls: RpcCall[] = [];
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== "rpc.test") throw new Error(`测试里不该请求 ${url}`);
    const call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
  return {
    calls,
    // 收到打包通知的蓝图集，排好序
    notified: () =>
      calls
        .map((c) => /^\/collection\/(\w+)\/notify$/.exec(c.path)?.[1])
        .filter((id): id is string => Boolean(id))
        .sort(),
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

export const ok = (data: unknown = {}) =>
  Response.json({ code: 0, msg: "success", data });

export const newId = () => randomBytes(12).toString("hex");

// 建一批互不影响的测试数据，cleanup 只删自己建的
export async function seeder(app: App) {
  const prisma: PrismaClient = (await app.load("db.server.tsx")).default;
  const { authenticator } = await app.load("services/auth.server.ts");
  const users: string[] = [];
  const mark = randomBytes(5).toString("hex");
  let seq = 0;
  return {
    prisma,
    mark,
    async user(password = "") {
      const row = await prisma.user.create({
        data: { username: `t${mark}${seq++}`, password },
      });
      users.push(row.id);
      const setCookie: string = await authenticator.commitUserSession(
        new Request("http://site.test/"),
        { id: row.id, username: row.username, avatar: "" }
      );
      return { id: row.id, username: row.username, cookie: setCookie.split(";")[0] };
    },
    track(userId: string) {
      users.push(userId);
    },
    blueprint(userId: string, data: Record<string, unknown> = {}) {
      return prisma.blueprint.create({
        data: {
          user_id: userId,
          title: "测试蓝图",
          description: "说明",
          blueprint: "BLUEPRINT:old",
          game_version: "",
          buildings: "[]",
          ...data,
        },
      });
    },
    async collection(userId: string, blueprints: string[] = [], data = {}) {
      const row = await prisma.collection.create({
        data: { user_id: userId, title: `c${mark}${seq++}`, ...data },
      });
      for (const blueprint_id of blueprints) {
        await prisma.blueprint_collection.create({
          data: { blueprint_id, collection_id: row.id },
        });
      }
      return row;
    },
    async cleanup() {
      const mine = { user_id: { in: users } };
      const [bps, cols] = await Promise.all([
        prisma.blueprint.findMany({ where: mine, select: { id: true } }),
        prisma.collection.findMany({ where: mine, select: { id: true } }),
      ]);
      const blueprint_id = { in: bps.map((b) => b.id) };
      const collection_id = { in: cols.map((c) => c.id) };
      await prisma.blueprint_collection.deleteMany({
        where: { OR: [{ blueprint_id }, { collection_id }] },
      });
      await prisma.blueprint_product.deleteMany({ where: { blueprint_id } });
      await prisma.blueprint.deleteMany({ where: mine });
      await prisma.collection.deleteMany({ where: mine });
      await prisma.oauth.deleteMany({ where: mine });
      await prisma.limit_record.deleteMany({ where: mine });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.$disconnect();
    },
  };
}

export function post(path: string, body: unknown, headers: Record<string, string> = {}, method = "POST") {
  return new Request(`http://site.test${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
