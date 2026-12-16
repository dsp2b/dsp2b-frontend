const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Same-origin CSRF guard for resource routes (React Router only runs
 * throwIfPotentialCSRFAttack on document and single-fetch .data requests).
 */
export function checkSameOrigin(request: Request): Response | null {
  if (!MUTATION_METHODS.has(request.method.toUpperCase())) {
    return null;
  }
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    return null;
  }
  if (originHeader === "null") {
    return Response.json({ code: 403, msg: "Forbidden" }, { status: 403 });
  }
  try {
    const originUrl = new URL(originHeader);
    const requestUrl = new URL(request.url);
    if (originUrl.origin !== requestUrl.origin) {
      return Response.json({ code: 403, msg: "Forbidden" }, { status: 403 });
    }
  } catch {
    return Response.json({ code: 403, msg: "Forbidden" }, { status: 403 });
  }
  return null;
}
