// 图片上传的规则，浏览器和服务端共用：大小、数量、格式和错误码只在这里定义一次

export const MAX_UPLOAD_BYTES = 1024 * 1024 * 4;
export const MAX_PICTURES = 10;
export const UPLOAD_RATE_LIMIT = { count: 20, windowSeconds: 300 } as const;

export type UploadType = "blueprint" | "avatar";
export const UPLOAD_TYPES: readonly UploadType[] = ["blueprint", "avatar"];

export type ImageFormat = "jpg" | "png" | "gif";
// 文件名后缀或 MIME 类型对得上就放行预检；真正的内容由 sniffImage 判断
const FORMAT_SUFFIX: Record<ImageFormat, readonly string[]> = {
  jpg: ["jpg", "jpeg"],
  png: ["png"],
  gif: ["gif"],
};
const FORMAT_MIME: Record<ImageFormat, readonly string[]> = {
  jpg: ["image/jpeg", "image/jpg"],
  png: ["image/png"],
  gif: ["image/gif"],
};

export type UploadRefusal =
  | "not_logged_in"
  | "too_frequent"
  | "type_invalid"
  | "too_large";

// 与 app/code/user.ts 里的枚举值相同（ErrUser.UserNotLogin、ErrUser.UploadTooMany、
// ErrBuleprint.PicTypeInvalid、ErrBuleprint.PicTooLarge）。枚举不能被 node --test 加载，
// 所以这里写数值，由测试核对两处一致。
export const UPLOAD_REFUSAL_CODE: Record<UploadRefusal, number> = {
  not_logged_in: 1014,
  too_frequent: 1011,
  type_invalid: 2011,
  too_large: 2012,
};

export function refusalFor(code: unknown): UploadRefusal | null {
  const hit = (Object.keys(UPLOAD_REFUSAL_CODE) as UploadRefusal[]).find(
    (reason) => UPLOAD_REFUSAL_CODE[reason] === code
  );
  return hit ?? null;
}

export type UploadCheckInput = {
  name?: string;
  size: number;
  type?: string;
};

export type UploadCheck =
  | { ok: true }
  | { ok: false; reason: Exclude<UploadRefusal, "not_logged_in" | "too_frequent"> };

function suffixOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

export function checkFile({ name = "", size, type = "" }: UploadCheckInput): UploadCheck {
  // 大小先于类型：两个都不对时，大小是用户一定能改的那一个
  if (!Number.isFinite(size) || size > MAX_UPLOAD_BYTES) {
    return { ok: false, reason: "too_large" };
  }
  const suffix = suffixOf(name);
  const mime = type.split(";")[0].trim().toLowerCase();
  const known = (Object.keys(FORMAT_SUFFIX) as ImageFormat[]).some(
    (format) =>
      FORMAT_SUFFIX[format].indexOf(suffix) !== -1 ||
      FORMAT_MIME[format].indexOf(mime) !== -1
  );
  return known ? { ok: true } : { ok: false, reason: "type_invalid" };
}

// 按文件开头的字节判断真实格式；文件名和浏览器给的类型都不可信
export function sniffImage(bytes: ArrayLike<number>): ImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (bytes.length >= 6) {
    const head = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
    if (head === "GIF87a" || head === "GIF89a") {
      return "gif";
    }
  }
  return null;
}

// 文件对外访问路径：/<bucket>/<key>，由 routes/dsp2b.$.tsx 从本地卷读取
export function pictureUrl(key?: string | null): string {
  if (!key) {
    return "";
  }
  return "/dsp2b/" + key;
}

export type UploadQueueEntry = {
  id: string;
  key?: string;
};

// 并行上传完成一项后，按放入队列的顺序把已完成的 key 拼回 value，并清掉队头已落位的项
export function settleUploadQueue(
  queue: UploadQueueEntry[],
  currentKeys: readonly string[],
  id: string,
  key: string
): string[] {
  const entry = queue.find((e) => e.id === id);
  if (entry) {
    entry.key = key;
  }
  const settled = queue.filter((e) => e.key).map((e) => e.key as string);
  const next = [
    ...currentKeys.filter((k) => !settled.includes(k)),
    ...settled,
  ];
  while (queue.length > 0 && queue[0].key) {
    queue.shift();
  }
  return next;
}
