import { message } from "antd";

export type UploadResponse = {
  key: string;
};

const UPLOAD_URL = "/upload";

// 服务端拒绝时返回 {code,msg}，msg 已按请求的语言翻译；其他情况没有可用文字
function serverMessage(xhr: XMLHttpRequest): string {
  try {
    const body = JSON.parse(xhr.responseText);
    if (xhr.status >= 400 && typeof body?.msg === "string" && body.msg) {
      return body.msg;
    }
  } catch {
    // 响应不是 JSON
  }
  return "";
}

/**
 * 上传图片到服务端（本地文件存储）
 * 直接以 multipart/form-data 提交文件，由服务端 action 落盘
 */
export function upload(
  type: "blueprint" | "avatar",
  file: any,
  t: (key: string) => string,
  req: any
) {
  const formData = new FormData();
  formData.append("type", type);
  formData.append("file", file);

  const fail = (xhr: XMLHttpRequest) => {
    const msg = serverMessage(xhr);
    message.warning(msg || t("file_upload_failed"));
    if (req.onError) {
      req.onError({
        status: xhr.status,
        name: "上传错误",
        message: msg || "error",
      });
    }
  };

  const xhr = new XMLHttpRequest();
  xhr.open("POST", UPLOAD_URL);
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) {
      return;
    }
    if (req.onProgress) {
      req.onProgress({
        percent: Math.round((e.loaded / e.total) * 100),
      });
    }
  };
  xhr.onerror = () => {
    message.warning(t("file_upload_failed"));
    if (req.onError) {
      req.onError({
        status: xhr.status,
        name: "上传错误",
        message: "error",
      });
    }
  };
  xhr.onload = () => {
    let key = "";
    if (xhr.status < 400) {
      try {
        const body = JSON.parse(xhr.responseText);
        key = body?.data?.key || "";
      } catch (e) {
        console.error(e);
      }
    }
    if (!key) {
      fail(xhr);
      return;
    }
    message.success(t("file_upload_success"));
    if (req.onSuccess) {
      req.onSuccess({
        url: key,
      });
    }
  };
  xhr.send(formData);
}
