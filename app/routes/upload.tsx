import { json } from "~/utils/httputils";
import { ActionFunction } from "react-router";
import { randomUUID } from "node:crypto";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import { LimitSvc } from "~/services/limit.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { putObject } from "~/utils/storage.server";
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_RATE_LIMIT,
  UPLOAD_REFUSAL_CODE,
  UPLOAD_TYPES,
  sniffImage,
  type UploadType,
} from "~/utils/upload-rules";

// 请求体比文件上限多留一点，给 multipart 的边界和其他字段
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

// 每种拒绝都有自己的状态码和代码，说明文字按请求的语言取自 err_code
async function refuse(request: Request, status: number, code: number) {
  const t = await i18next.getFixedT(request, "err_code");
  return json({ code, msg: t(code.toString()) }, { status });
}

export const action: ActionFunction = async ({ request }) => {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return refuse(request, 401, UPLOAD_REFUSAL_CODE.not_logged_in);
  }
  // 声明的长度已经超过上限时不读请求体
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_BODY_BYTES) {
    return refuse(request, 413, UPLOAD_REFUSAL_CODE.too_large);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // 不是 multipart，或者传输中断
    return refuse(request, 400, -1);
  }
  const type = form.get("type") || "blueprint";
  if (typeof type !== "string" || UPLOAD_TYPES.indexOf(type as UploadType) === -1) {
    return refuse(request, 400, -1);
  }
  const file = form.get("file");
  if (!file || typeof file === "string") {
    return refuse(request, 400, -1);
  }
  const upload = file as File;
  if (upload.size > MAX_UPLOAD_BYTES) {
    return refuse(request, 413, UPLOAD_REFUSAL_CODE.too_large);
  }

  // 文件名和浏览器给的类型都不可信：服务端只按开头的字节判断真实格式，并用它做后缀
  const buf = Buffer.from(await upload.arrayBuffer());
  const format = sniffImage(buf);
  if (!format) {
    return refuse(request, 415, UPLOAD_REFUSAL_CODE.type_invalid);
  }

  const [result, err] = await LimitSvc.limit(
    request,
    user.id,
    "upload",
    upload.name,
    LimitSvc.second(UPLOAD_RATE_LIMIT.windowSeconds),
    UPLOAD_RATE_LIMIT.count,
    async () => {
      const key = "images/" + type + "/" + randomUUID() + "." + format;
      await putObject(key, buf);
      return json({ code: 0, data: { key } });
    }
  );
  if (err) {
    return refuse(request, 429, UPLOAD_REFUSAL_CODE.too_frequent);
  }
  return result;
};
