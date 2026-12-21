import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

// 本地文件存储
// 目录布局为 <ROOT>/<BUCKET>/<key>，与对外 URL /<BUCKET>/<key> 一一对应
// 存储只有本地磁盘一种实现，路径与桶名固定，不再需要运行时配置
const BUCKET = "dsp2b";
const ROOT = "/data";
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const DEFAULT_LAYOUT_CONCURRENCY = 16;

export function bucketDir(root: string = ROOT): string {
  return path.join(root, BUCKET);
}

/**
 * 把对象 key 解析成磁盘绝对路径，并阻止路径穿越
 */
export function resolveKey(key: string, root: string = ROOT): string {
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
  root: string = ROOT
): Promise<void> {
  const file = resolveKey(key, root);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  // 先写临时文件再 rename，避免读到半截文件
  const tmp = file + ".tmp-" + process.pid + "-" + Date.now();
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

export async function statObject(
  key: string,
  root: string = ROOT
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
  root: string = ROOT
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
  root: string = ROOT
): fs.ReadStream {
  return fs.createReadStream(resolveKey(key, root));
}

export function layoutKey(id: string): string {
  if (!OBJECT_ID_RE.test(id)) {
    throw new Error("invalid blueprint id");
  }
  return `layout/${id.slice(-2)}/${id}.webp`;
}

// /dsp2b/* 带 immutable 一年缓存，用文件 mtime 作为版本参数让重新生成的布局图立刻生效
export function formatLayoutUrl(key: string, mtimeMs: number): string {
  return `/${BUCKET}/${key}?v=${Math.trunc(mtimeMs).toString(36)}`;
}

export async function layoutUrl(
  id: string,
  root: string = ROOT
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
  const root = options?.root ?? ROOT;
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
