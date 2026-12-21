import {
  refusalFor,
  type UploadRefusal,
  type UploadType,
} from "~/utils/upload-rules";

const UPLOAD_URL = "/upload";

export type UploadOutcome = { key: string } | { refusal: UploadRefusal | "failed" };

// 用 XMLHttpRequest 而不是 fetch：只有它能报告上传进度
export function uploadPicture(
  type: UploadType,
  file: Blob,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<UploadOutcome> {
  return new Promise((resolve) => {
    const form = new FormData();
    form.append("type", type);
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", UPLOAD_URL);
    if (signal?.aborted) {
      resolve({ refusal: "failed" });
      return;
    }
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onerror = () => resolve({ refusal: "failed" });
    xhr.onabort = () => resolve({ refusal: "failed" });
    xhr.onload = () => {
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // 响应不是 JSON，按未知错误处理
      }
      if (xhr.status < 400 && typeof body?.data?.key === "string") {
        resolve({ key: body.data.key });
        return;
      }
      resolve({ refusal: refusalFor(body?.code) ?? "failed" });
    };
    xhr.send(form);
  });
}
