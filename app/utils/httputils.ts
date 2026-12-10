import { CodeError } from "./errcode";
import i18next from "~/i18next.server";

export function json<T>(data: T, init?: number | ResponseInit): Response {
  const responseInit = typeof init === "number" ? { status: init } : init;
  return Response.json(data, responseInit);
}

export async function handleResp(req: Request, data: any) {
  if (data instanceof CodeError) {
    const t = await i18next.getFixedT(req, "err_code");
    return json({
      code: data.code,
      msg: t(data.code.toString()),
    });
  }
  return data;
}

export async function success(data?: any) {
  return json({
    code: 0,
    msg: "success",
    data,
  });
}
