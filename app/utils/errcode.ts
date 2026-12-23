import { json } from "./httputils";
import i18next from "~/i18next.server";

export async function errBadRequest(req: Request, code: number) {
  const t = await i18next.getFixedT(req, "err_code");
  return json(
    {
      code,
      msg: t(code.toString()),
    },
    {
      status: 400,
    }
  );
}

export async function errTooLarge(req: Request, code: number) {
  const t = await i18next.getFixedT(req, "err_code");
  return json({ code, msg: t(code.toString()) }, { status: 413 });
}

export async function errInternalServer(req: Request, code: number) {
  const t = await i18next.getFixedT(req, "err_code");
  return json(
    {
      code,
      msg: t(code.toString()),
    },
    {
      status: 500,
    }
  );
}

export async function errNotFound(req: Request, code: number) {
  const t = await i18next.getFixedT(req, "err_code");
  return json(
    {
      code,
      msg: t(code.toString()),
    },
    {
      status: 404,
    }
  );
}
