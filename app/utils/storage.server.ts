import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

// 本地文件存储
// 目录布局为 <ROOT>/<BUCKET>/<key>，与对外 URL /<BUCKET>/<key> 一一对应
// 默认读取环境变量 STORAGE_ROOT，未设置时使用 /data
const BUCKET = "dsp2b";
const DEFAULT_ROOT = "/data";
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const DEFAULT_LAYOUT_CONCURRENCY = 16;

function defaultRoot(): string {
  return process.env.STORAGE_ROOT || DEFAULT_ROOT;
}

export function bucketDir(root: string = defaultRoot()): string {
  return path.join(root, BUCKET);
}

/**
 * 把对象 key 解析成磁盘绝对路径，并阻止路径穿越
 */
export function resolveKey(key: string, root: string = defaultRoot()): string {
  if (!key) {
    throw new Error("empty key");
  }
  const base = bucketDir(root);
  const full = path.resolve(base, path.normalize(key));
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new Error("invalid key");
  }
  return full;
}

const CONTENT_TYPES: { [ext: string]: string } = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".zip": "application/zip",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

export function contentTypeOf(key: string): string {
  return CONTENT_TYPES[path.extname(key).toLowerCase()] || "application/octet-stream";
}

export async function putObject(
  key: string,
  data: Buffer,
  root: string = defaultRoot()
): Promise<void> {
  const file = resolveKey(key, root);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  // 先写带随机后缀的临时文件再 rename，避免并发写入同一 key 时冲突或读到半截文件
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

export async function statObject(
  key: string,
  root: string = defaultRoot()
): Promise<{ size: number; mtime: Date } | null> {
  try {
    const st = await fsp.stat(resolveKey(key, root));
    if (!st.isFile()) {
      return null;
    }
    return { size: st.size, mtime: st.mtime };
  } catch (e: any) {
    if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) {
      return null;
    }
    throw e;
  }
}

export async function removeObject(
  key: string,
  root: string = defaultRoot()
): Promise<void> {
  try {
    await fsp.unlink(resolveKey(key, root));
  } catch (e: any) {
    if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) {
      return;
    }
    throw e;
  }
}

export function createObjectStream(
  key: string,
  root: string = defaultRoot()
): fs.ReadStream {
  return fs.createReadStream(resolveKey(key, root));
}

export function layoutKey(id: string): string {
  if (!OBJECT_ID_RE.test(id)) {
    throw new Error("invalid blueprint id");
  }
  return `layout/${id.slice(-2)}/${id}.webp`;
}

// 用文件 mtime 作为版本参数，内容更新后地址跟着变，绕开浏览器和 CDN 里的旧缓存
export function formatLayoutUrl(key: string, mtimeMs: number): string {
  return `/${BUCKET}/${key}?v=${Math.trunc(mtimeMs).toString(36)}`;
}

// 蓝图集下载包：重新打包后文件名不变、内容会变
const PACKAGE_PREFIX = "blueprint/collection/";

export function isMutableKey(key: string): boolean {
  return path.posix.normalize(key).startsWith(PACKAGE_PREFIX);
}

// 文件名里有蓝图集标题，# 和 ? 等字符要编码。文件不存在时返回空串，页面显示“正在打包”
export async function packageUrl(
  key: string | null | undefined,
  root: string = defaultRoot()
): Promise<string> {
  const st = key ? await statObject(key, root) : null;
  if (!key || !st) {
    return "";
  }
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  return formatLayoutUrl(encoded, st.mtime.getTime());
}

export async function layoutUrl(
  id: string,
  root: string = defaultRoot()
): Promise<string | null> {
  const key = layoutKey(id);
  const st = await statObject(key, root);
  if (!st) {
    return null;
  }
  return formatLayoutUrl(key, st.mtime.getTime());
}

export async function layoutUrls(
  ids: readonly string[],
  options?: { concurrency?: number; root?: string }
): Promise<Map<string, string | null>> {
  const unique = Array.from(new Set(ids));
  const result = new Map<string, string | null>();
  if (unique.length === 0) {
    return result;
  }
  const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_LAYOUT_CONCURRENCY);
  const root = options?.root ?? defaultRoot();
  let next = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, unique.length) },
    async () => {
      while (next < unique.length) {
        const id = unique[next++];
        result.set(id, await layoutUrl(id, root));
      }
    }
  );
  await Promise.all(workers);
  return result;
}
