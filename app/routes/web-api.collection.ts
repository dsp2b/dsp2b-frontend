import type { ActionFunctionArgs } from "react-router";
import { saveCollection } from "~/services/collection-save.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest } from "~/utils/errcode";

// 新建蓝图集：编辑页、发布页的蓝图集选择器和收藏弹窗都用它
export async function action({ request }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  if (request.method !== "POST") {
    return errBadRequest(request, -1);
  }
  return saveCollection(request);
}
