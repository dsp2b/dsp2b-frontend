import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { Prisma } from "@prisma/client";
import { ErrBuleprint } from "~/code/user";
import prisma from "~/db.server";
import { parseBlueprint } from "~/services/blueprint.server";
import { handleSaveBlueprint } from "~/services/blueprint-save.server";
import { ensureSystemTagRows, listTagDefs } from "~/services/tag.server";
import { MAX_CODE_BYTES, isCodeTooLarge } from "~/utils/blueprint-input";
import { checkSameOrigin } from "~/utils/csrf.server";
import { detectBlueprint, type ParsedBlueprintInput } from "~/utils/detect";
import { errBadRequest, errInternalServer, errTooLarge } from "~/utils/errcode";
import { hashBlueprintCode } from "~/utils/cover-queue";
import { listWhere, parseListQuery } from "~/utils/list-query";
import { json } from "~/utils/httputils";
import { readJsonObject } from "~/utils/read-json";

// 除代码外还带标题和说明（最多 100 KB，JSON 转义后会变长），多留 1 MB
const MAX_PARSE_BODY_BYTES = MAX_CODE_BYTES + 1024 * 1024;

async function fetchRecipePanel() {
  return fetch(process.env.RPC_URL! + "/blueprint/recipe_panel", {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (url.searchParams.get("action") === "recipe_panel") {
    return fetchRecipePanel();
  }
  // 文字标签面板：系统标签 + 热门用户标签。顺手保证系统标签的字典行存在（幂等）
  if (url.searchParams.get("action") === "tag_panel") {
    await ensureSystemTagRows();
    return json({ code: 0, data: await listTagDefs() });
  }
  // 筛选面板实时计数：与列表共用 listWhere()，确保数字严格一致
  if (url.searchParams.get("action") === "count") {
    try {
      const query = parseListQuery(url.searchParams, "home");
      const where = listWhere(query, "home") as Prisma.blueprintWhereInput;
      const total = await prisma.blueprint.count({ where });
      return json({ code: 0, data: { total } });
    } catch (e) {
      console.error(e);
      return errInternalServer(request, -2);
    }
  }
  return errBadRequest(request, -1);
}

export async function action({ request }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  try {
    if (request.method === "POST") {
      const url = new URL(request.url);
      const act = url.searchParams.get("action");
      if (act === "parse") {
        const raw = await readJsonObject(request, MAX_PARSE_BODY_BYTES);
        if (!raw.ok) {
          return raw.reason === "too_large"
            ? errTooLarge(request, ErrBuleprint.BlueprintTooLarge)
            : errBadRequest(request, -1);
        }
        const data = raw.value;
        if (typeof data.blueprint !== "string" || data.blueprint.trim().length === 0) {
          return errBadRequest(request, -1);
        }
        if (isCodeTooLarge(data.blueprint)) {
          return errTooLarge(request, ErrBuleprint.BlueprintTooLarge);
        }
        const resp = await parseBlueprint(data.blueprint);
        if (!resp.ok) {
          return resp;
        }
        const text = await resp.text();
        let body: Record<string, unknown>;
        try {
          body = JSON.parse(text);
        } catch {
          return new Response(text, {
            status: resp.status,
            headers: {
              "content-type": resp.headers.get("content-type") || "application/json",
            },
          });
        }
        if (
          !body ||
          typeof body !== "object" ||
          body.code !== 0 ||
          !body.data ||
          typeof body.data !== "object"
        ) {
          return new Response(text, {
            status: resp.status,
            headers: {
              "content-type": resp.headers.get("content-type") || "application/json",
            },
          });
        }
        const parsed = body.data as Record<string, unknown>;
        const detected = detectBlueprint({
          title: typeof data.title === "string" ? data.title : undefined,
          description:
            typeof data.description === "string" ? data.description : undefined,
          parsed: parsed as ParsedBlueprintInput,
        });
        return json(
          {
            ...body,
            data: {
              ...parsed,
              detected,
              // 保存时带回，表明作者看到的是这段代码的识别结果
              code_hash: hashBlueprintCode(data.blueprint),
            },
          },
          { status: resp.status }
        );
      }
      if (act === "save") {
        return await handleSaveBlueprint(request);
      }
      if (act === "recipe_panel") {
        return await fetchRecipePanel();
      }
    }
    return errBadRequest(request, -1);
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
}
