import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { parseBlueprint } from "~/services/blueprint.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest, errInternalServer } from "~/utils/errcode";
import { jsonData } from "~/utils/utils.server";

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
        const data = await jsonData<{ blueprint: string }>(request);
        return await parseBlueprint(data.blueprint);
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
