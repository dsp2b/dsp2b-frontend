export function json<T>(data: T, init?: number | ResponseInit): Response {
  const responseInit = typeof init === "number" ? { status: init } : init;
  return Response.json(data, responseInit);
}

export async function success(data?: any) {
  return json({
    code: 0,
    msg: "success",
    data,
  });
}
