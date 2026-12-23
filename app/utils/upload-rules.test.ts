import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MAX_PICTURES,
  MAX_UPLOAD_BYTES,
  UPLOAD_RATE_LIMIT,
  UPLOAD_REFUSAL_CODE,
  checkFile,
  refusalFor,
  pictureUrl,
  settleUploadQueue,
  sniffImage,
  type UploadQueueEntry,
} from "./upload-rules.ts";

const MB = 1024 * 1024;

// 从 app/code/user.ts 的源码算出枚举值：node --test 不能加载 enum，
// 又要保证这里的错误码与接口实际返回的一致
function readEnumValues(name: string): Record<string, number> {
  const src = readFileSync(path.join("app", "code", "user.ts"), "utf8");
  const body = src.match(new RegExp(`export enum ${name} \\{([\\s\\S]*?)\\}`))![1];
  const values: Record<string, number> = {};
  let next = 0;
  for (const raw of body.split(",")) {
    const m = raw.trim().match(/^(\w+)(?:\s*=\s*(\d+))?/);
    if (!m) continue;
    next = m[2] === undefined ? next + 1 : Number(m[2]);
    values[m[1]] = next;
  }
  return values;
}

test("limits exist once: 4 MB, 10 pictures, 20 uploads per 5 minutes", () => {
  assert.equal(MAX_UPLOAD_BYTES, 4 * MB);
  assert.equal(MAX_PICTURES, 10);
  assert.deepEqual(UPLOAD_RATE_LIMIT, { count: 20, windowSeconds: 300 });
});

test("checkFile accepts the four supported kinds", () => {
  for (const [name, type] of [
    ["a.jpg", "image/jpeg"],
    ["a.JPEG", "image/jpeg"],
    ["a.png", "image/png"],
    ["a.gif", "image/gif"],
    ["a.jpeg", ""],
    ["no-extension", "image/png"],
  ] as const) {
    assert.deepEqual(checkFile({ name, size: 1000, type }), { ok: true }, name);
  }
});

test("checkFile refuses other kinds by type and by name", () => {
  for (const [name, type] of [
    ["a.txt", "text/plain"],
    ["a.txt", ""],
    ["notes", "application/pdf"],
    ["a.webp", "image/webp"],
    ["a.bmp", "image/bmp"],
    ["a.svg", "image/svg+xml"],
  ] as const) {
    assert.deepEqual(
      checkFile({ name, size: 1000, type }),
      { ok: false, reason: "type_invalid" },
      name
    );
  }
});

test("checkFile refuses above 4 MB and accepts exactly 4 MB", () => {
  assert.deepEqual(checkFile({ name: "a.png", size: MAX_UPLOAD_BYTES, type: "image/png" }), { ok: true });
  assert.deepEqual(
    checkFile({ name: "a.png", size: MAX_UPLOAD_BYTES + 1, type: "image/png" }),
    { ok: false, reason: "too_large" }
  );
  assert.deepEqual(checkFile({ name: "a.png", size: 9 * MB, type: "" }), { ok: false, reason: "too_large" });
});

// 太大又类型不对时先报大小：这是用户一定能改的那一个
test("a file that is both too large and of the wrong kind reports the size", () => {
  assert.deepEqual(checkFile({ name: "a.txt", size: 5 * MB, type: "text/plain" }), {
    ok: false,
    reason: "too_large",
  });
});

test("sniffImage recognises JPEG, PNG and GIF from their first bytes", () => {
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])), "jpg");
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xdb])), "jpg");
  assert.equal(
    sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])),
    "png"
  );
  assert.equal(sniffImage(new TextEncoder().encode("GIF89a")), "gif");
  assert.equal(sniffImage(new TextEncoder().encode("GIF87a")), "gif");
});

test("sniffImage rejects everything else, including renamed files and truncated headers", () => {
  const cases: [string, Uint8Array][] = [
    ["text", new TextEncoder().encode("hello, this is not an image")],
    ["bmp", new TextEncoder().encode("BM6\x00\x00\x00")],
    ["webp", new TextEncoder().encode("RIFF\x00\x00\x00\x00WEBPVP8 ")],
    ["png header cut short", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a])],
    ["jpeg 2 bytes", new Uint8Array([0xff, 0xd8])],
    ["gif 5 bytes", new TextEncoder().encode("GIF89")],
    ["empty", new Uint8Array(0)],
  ];
  for (const [label, bytes] of cases) {
    assert.equal(sniffImage(bytes), null, label);
  }
});

test("the content decides, not the name: a .jpg holding PNG bytes is a png", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
  assert.equal(sniffImage(png.subarray(0, 12)), "png");
});

test("each refusal has its own code and they match the enum in app/code/user.ts", () => {
  const ErrUser = readEnumValues("ErrUser");
  const ErrBuleprint = readEnumValues("ErrBuleprint");
  assert.equal(UPLOAD_REFUSAL_CODE.not_logged_in, ErrUser.UserNotLogin);
  assert.equal(UPLOAD_REFUSAL_CODE.too_frequent, ErrUser.UploadTooMany);
  assert.equal(UPLOAD_REFUSAL_CODE.type_invalid, ErrBuleprint.PicTypeInvalid);
  assert.equal(UPLOAD_REFUSAL_CODE.too_large, ErrBuleprint.PicTooLarge);
  assert.equal(new Set(Object.values(UPLOAD_REFUSAL_CODE)).size, 4);
});

test("every refusal code has a message that says what to do, in both languages", () => {
  const keys = Object.values(UPLOAD_REFUSAL_CODE).map(String);
  for (const lng of ["zh-CN", "en"]) {
    const dict = JSON.parse(
      readFileSync(path.join("public", "locales", lng, "err_code.json"), "utf8")
    ) as Record<string, string>;
    for (const key of keys) {
      const msg = dict[key];
      assert.ok(typeof msg === "string" && msg.trim().length > 0, `${lng} 缺少 ${key}`);
      assert.notEqual(msg, dict["-1"], `${lng} 的 ${key} 不能是通用的参数错误`);
    }
  }
});

test("refusalFor maps a server code back to a reason", () => {
  assert.equal(refusalFor(UPLOAD_REFUSAL_CODE.not_logged_in), "not_logged_in");
  assert.equal(refusalFor(UPLOAD_REFUSAL_CODE.too_frequent), "too_frequent");
  assert.equal(refusalFor(UPLOAD_REFUSAL_CODE.type_invalid), "type_invalid");
  assert.equal(refusalFor(UPLOAD_REFUSAL_CODE.too_large), "too_large");
  assert.equal(refusalFor(0), null);
  assert.equal(refusalFor(-1), null);
  assert.equal(refusalFor(9999), null);
});

test("pictureUrl is /dsp2b/<key> and empty for nothing", () => {
  assert.equal(pictureUrl("images/blueprint/abc.png"), "/dsp2b/images/blueprint/abc.png");
  assert.equal(pictureUrl(""), "");
  assert.equal(pictureUrl(null), "");
  assert.equal(pictureUrl(undefined), "");
});

test("settleUploadQueue 乱序完成时仍按放入顺序排列，全部落位后清空队列", () => {
  const queue: UploadQueueEntry[] = [{ id: "a" }, { id: "b" }, { id: "c" }];
  let keys: string[] = ["existing"];

  // B 先完成，暂放末尾，队列保留 B 占位
  keys = settleUploadQueue(queue, keys, "b", "key-b");
  assert.deepEqual(keys, ["existing", "key-b"]);
  assert.equal(queue.length, 3);

  // C 再完成，排在 B 之后
  keys = settleUploadQueue(queue, keys, "c", "key-c");
  assert.deepEqual(keys, ["existing", "key-b", "key-c"]);
  assert.equal(queue.length, 3);

  // A 最后完成，最终顺序回到 [existing, key-a, key-b, key-c]，队列清空
  keys = settleUploadQueue(queue, keys, "a", "key-a");
  assert.deepEqual(keys, ["existing", "key-a", "key-b", "key-c"]);
  assert.deepEqual(queue, []);
});
