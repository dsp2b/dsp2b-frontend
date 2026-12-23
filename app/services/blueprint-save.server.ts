import type { Prisma } from "@prisma/client";
import type { TFunction } from "i18next";
import { ErrBuleprint, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import {
  iconMap,
  normalizeBuildings,
  parseBlueprint,
  type BlueprintHeader,
  type Building,
  type Icons,
} from "~/services/blueprint.server";
import { lockCollectionRow } from "~/services/collection-lock.server";
import { ensureSystemTagRows, recountTagUsage } from "~/services/tag.server";
import {
  BLUEPRINT_INPUT_ERR_CODE,
  MAX_CODE_BYTES,
  detectedItemToStoredProduct,
  extractOutputTagsId,
  parseBlueprintInput,
  sameStoredProducts,
  sameTraits,
  toStoredProduct,
  type BlueprintField,
  type BlueprintFieldErrors,
  type StoredProductRow,
} from "~/utils/blueprint-input";
import { SYSTEM_TAG_KEYS } from "~/utils/blueprint-tag";
import {
  defaultStorageRoot,
  enqueueCover,
  hashBlueprintCode,
} from "~/utils/cover-queue";
import { detectBlueprint, type ParsedBlueprintInput } from "~/utils/detect";
import {
  errBadRequest,
  errInternalServer,
  errTooLarge,
} from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { readJsonObject } from "~/utils/read-json";
import { layoutUrl } from "~/utils/storage.server";
import { notifyCollectionUpdate } from "~/utils/utils.server";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const COLLECTION_MAX_BLUEPRINTS = 100;
// 除代码外还有说明（最多 100 KB）、物品和图片地址，多留 1 MB
const MAX_SAVE_BODY_BYTES = MAX_CODE_BYTES + 1024 * 1024;

const FIELD_ORDER: readonly BlueprintField[] = [
  "title",
  "description",
  "code",
  "pics",
  "purpose",
  "traits",
  "items",
  "noLayout",
  "collections",
  "_form",
];

type GoParsedPayload = ParsedBlueprintInput & {
  blueprint?: Partial<BlueprintHeader> | null;
  buildings?: Building[] | null;
};

export type SaveBlueprintUser = {
  id: string;
};

export type SaveBlueprintParams = {
  request: Request;
  user: SaveBlueprintUser;
  id?: string | null;
  input: unknown;
};

export type SaveBlueprintSuccess = {
  ok: true;
  id: string;
  redetected: boolean;
  enqueued: boolean;
};

export type SaveBlueprintFailure = {
  ok: false;
  status: number;
  code: number;
  msg: string;
  fieldErrors: Partial<Record<BlueprintField, string>>;
};

export type SaveBlueprintResult = SaveBlueprintSuccess | SaveBlueprintFailure;

class BlueprintConflictError extends Error {
  constructor() {
    super("blueprint modified concurrently");
  }
}

class CollectionFullError extends Error {
  constructor() {
    super("collection full");
  }
}

class CollectionInvalidError extends Error {
  constructor() {
    super("collection missing");
  }
}

function singleError(
  t: TFunction,
  status: number,
  field: BlueprintField,
  code: number
): SaveBlueprintFailure {
  const msg = t(String(code));
  return {
    ok: false,
    status,
    code,
    msg,
    fieldErrors: { [field]: msg },
  };
}

function mapFieldErrors(
  t: TFunction,
  errors: BlueprintFieldErrors
): SaveBlueprintFailure {
  const fieldErrors: Partial<Record<BlueprintField, string>> = {};
  let primaryCode = -1;
  let primaryMsg = "";

  for (const field of FIELD_ORDER) {
    const key = errors[field];
    if (!key) continue;
    const code = BLUEPRINT_INPUT_ERR_CODE[key];
    const msg = t(String(code));
    fieldErrors[field] = msg;
    if (primaryCode === -1) {
      primaryCode = code;
      primaryMsg = msg;
    }
  }

  return {
    ok: false,
    status: 400,
    code: primaryCode,
    msg: primaryMsg || t("-1"),
    fieldErrors,
  };
}

function buildIconsJson(header?: Partial<BlueprintHeader> | null): string | null {
  if (!header || !header.Layout) {
    return null;
  }
  const icons: Icons = {
    Layout: header.Layout,
    Icon0: header.Icon0 ? iconMap.get(header.Icon0) : undefined,
    Icon1: header.Icon1 ? iconMap.get(header.Icon1) : undefined,
    Icon2: header.Icon2 ? iconMap.get(header.Icon2) : undefined,
    Icon3: header.Icon3 ? iconMap.get(header.Icon3) : undefined,
    Icon4: header.Icon4 ? iconMap.get(header.Icon4) : undefined,
    Icon5: header.Icon5 ? iconMap.get(header.Icon5) : undefined,
  };
  if (
    !icons.Icon0 &&
    !icons.Icon1 &&
    !icons.Icon2 &&
    !icons.Icon3 &&
    !icons.Icon4 &&
    !icons.Icon5
  ) {
    return null;
  }
  return JSON.stringify(icons);
}

async function callGoParser(code: string): Promise<
  | { ok: true; data: GoParsedPayload }
  | { ok: false; reason: "unavailable" | "invalid" }
> {
  let resp: Response;
  try {
    resp = await parseBlueprint(code);
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  if (resp.status >= 500) {
    return { ok: false, reason: "unavailable" };
  }
  if (!resp.ok) {
    return { ok: false, reason: "invalid" };
  }

  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  if (
    !body ||
    typeof body !== "object" ||
    (body as { code?: unknown }).code !== 0 ||
    !(body as { data?: unknown }).data ||
    typeof (body as { data?: unknown }).data !== "object"
  ) {
    return { ok: false, reason: "invalid" };
  }

  return { ok: true, data: (body as { data: GoParsedPayload }).data };
}

export async function saveBlueprint(
  params: SaveBlueprintParams
): Promise<SaveBlueprintResult> {
  const { request, user, id, input } = params;
  const t = await i18next.getFixedT(request, "err_code");

  // 1. 编辑时先读取旧蓝图与当前用户自己的蓝图集关联
  let oldBlueprint: Prisma.blueprintGetPayload<{
    include: { blueprint_product: true };
  }> | null = null;
  let oldCollectionIds: string[] = [];

  if (id) {
    if (!OBJECT_ID_RE.test(id)) {
      return singleError(t, 404, "_form", ErrBuleprint.NotFound);
    }
    oldBlueprint = await prisma.blueprint.findUnique({
      where: { id },
      include: { blueprint_product: true },
    });
    if (!oldBlueprint || oldBlueprint.status !== 1 || oldBlueprint.user_id !== user.id) {
      return singleError(t, 404, "_form", ErrBuleprint.NotFound);
    }
    const existingCols = await prisma.blueprint_collection.findMany({
      where: {
        blueprint_id: oldBlueprint.id,
        collection: { user_id: user.id },
      },
      select: { collection_id: true },
    });
    oldCollectionIds = Array.from(new Set(existingCols.map((c) => c.collection_id)));
  }

  // 2. 输入校验（允许保留该蓝图已存的历史图片 key）
  const parsedInput = parseBlueprintInput(input, {
    existingPics: oldBlueprint?.pic_list ?? [],
  });
  if (!parsedInput.ok) {
    return mapFieldErrors(t, parsedInput.fieldErrors);
  }
  const value = parsedInput.value;

  // 乐观锁：若调用方带了加载时的 updatetime，先比对一次避免白跑 Go 解析
  if (
    oldBlueprint &&
    value.updatetime &&
    oldBlueprint.updatetime.getTime() !== value.updatetime.getTime()
  ) {
    return singleError(t, 409, "_form", ErrBuleprint.ConflictModified);
  }

  // 3. 校验蓝图集归属与单集 100 张上限
  const oldCollectionSet = new Set(oldCollectionIds);
  const newCollectionSet = new Set(value.collections);
  const addedCollections = value.collections.filter((cid) => !oldCollectionSet.has(cid));
  const removedCollections = oldCollectionIds.filter((cid) => !newCollectionSet.has(cid));

  if (value.collections.length > 0) {
    if (value.collections.some((cid) => !OBJECT_ID_RE.test(cid))) {
      return singleError(t, 400, "collections", ErrBuleprint.CollectionInvalid);
    }
    const owned = await prisma.collection.findMany({
      where: {
        user_id: user.id,
        id: { in: value.collections },
      },
      select: { id: true },
    });
    if (owned.length !== value.collections.length) {
      return singleError(t, 400, "collections", ErrBuleprint.CollectionInvalid);
    }
    for (const cid of addedCollections) {
      const count = await prisma.blueprint_collection.count({
        where: { collection_id: cid },
      });
      if (count >= COLLECTION_MAX_BLUEPRINTS) {
        return singleError(t, 400, "collections", ErrBuleprint.CollectionCountLimit);
      }
    }
  }

  const isCreate = !oldBlueprint;
  const codeChanged = oldBlueprint !== null && value.code !== oldBlueprint.blueprint;
  const oldUserTags = (oldBlueprint?.tag ?? []).filter((k) => k.startsWith("u:"));
  const oldSystemTags = (oldBlueprint?.tag ?? []).filter((k) => !k.startsWith("u:"));

  // 4. Go 解析必须在事务之前完成；代码未变时不调用 Go 服务
  let redetected = false;
  let nextTag: string[] = [];
  let nextNoLayout: boolean | null = value.noLayout;

  let createData: Prisma.blueprintUncheckedCreateInput | null = null;
  let updateData: Prisma.blueprintUncheckedUpdateInput | null = null;
  let shouldRewriteProducts = false;
  let nextStoredItems: StoredProductRow[] = [];

  if (!oldBlueprint) {
    const goRes = await callGoParser(value.code);
    if (!goRes.ok) {
      return goRes.reason === "unavailable"
        ? singleError(t, 503, "code", ErrBuleprint.ParseServiceUnavailable)
        : singleError(t, 400, "code", ErrBuleprint.BlueprintInvalid);
    }
    const goData = goRes.data;
    const detected = detectBlueprint({
      title: value.title,
      description: value.description,
      parsed: goData,
    });
    const detectedStoredItems = detected.items.map(detectedItemToStoredProduct);

    const nextPurpose = value.purpose !== undefined ? value.purpose : detected.purpose;
    const nextSystemTags = value.traits !== undefined ? value.traits : detected.traits;
    nextStoredItems =
      value.items !== undefined
        ? value.items.map(toStoredProduct)
        : detectedStoredItems;

    const edited =
      nextPurpose !== detected.purpose ||
      !sameTraits(nextSystemTags, detected.traits) ||
      !sameStoredProducts(nextStoredItems, detectedStoredItems);

    nextTag = Array.from(new Set(nextSystemTags));
    nextNoLayout = value.noLayout;
    shouldRewriteProducts = true;

    createData = {
      title: value.title,
      description: value.description,
      blueprint: value.code,
      tags_id: extractOutputTagsId(nextStoredItems),
      tag: nextTag,
      pic_list: value.pics,
      original: value.original ? 1 : 2,
      user_id: user.id,
      game_version: goData.blueprint?.GameVersion ?? "",
      buildings: JSON.stringify(normalizeBuildings(goData.buildings ?? [])),
      stack: goData.stack ? JSON.stringify(goData.stack) : null,
      icons: buildIconsJson(goData.blueprint),
      purpose: nextPurpose,
      area_width: detected.area ? detected.area.width : null,
      area_height: detected.area ? detected.area.height : null,
      area_count: detected.area ? detected.area.count : null,
      edited,
      no_layout: nextNoLayout,
    };
  } else if (!codeChanged) {
    // 代码未变：不调 Go 服务；未提交或未改动的识别字段原样保留
    const currentPurpose = oldBlueprint.purpose ?? null;
    const nextPurpose = value.purpose !== undefined ? value.purpose : currentPurpose;
    const purposeChanged = nextPurpose !== currentPurpose;

    const nextSystemTags = value.traits !== undefined ? value.traits : oldSystemTags;
    const traitsChanged =
      value.traits !== undefined && !sameTraits(nextSystemTags, oldSystemTags);
    nextTag = Array.from(new Set([...nextSystemTags, ...oldUserTags]));

    let itemsChanged = false;
    let nextTagsId = oldBlueprint.tags_id;
    if (value.items !== undefined) {
      const candidateItems = value.items.map(toStoredProduct);
      const oldHasMissingRole = oldBlueprint.blueprint_product.some((p) => !p.role);
      if (
        oldHasMissingRole ||
        !sameStoredProducts(candidateItems, oldBlueprint.blueprint_product)
      ) {
        itemsChanged = true;
        shouldRewriteProducts = true;
        nextStoredItems = candidateItems;
        nextTagsId = extractOutputTagsId(candidateItems);
      }
    }

    const nextEdited =
      purposeChanged || traitsChanged || itemsChanged ? true : oldBlueprint.edited;
    nextNoLayout = value.noLayoutProvided
      ? value.noLayout
      : (oldBlueprint.no_layout ?? null);

    updateData = {
      title: value.title,
      description: value.description,
      pic_list: value.pics,
      original:
        value.original !== undefined
          ? value.original
            ? 1
            : 2
          : oldBlueprint.original,
      purpose: nextPurpose,
      tag: nextTag,
      tags_id: nextTagsId,
      edited: nextEdited,
      no_layout: nextNoLayout,
      updatetime: new Date(),
    };
  } else {
    // 代码已变：重新解析并识别；除非作者已看过新代码的识别结果（detectedFor === sha256(code)）
    const goRes = await callGoParser(value.code);
    if (!goRes.ok) {
      return goRes.reason === "unavailable"
        ? singleError(t, 503, "code", ErrBuleprint.ParseServiceUnavailable)
        : singleError(t, 400, "code", ErrBuleprint.BlueprintInvalid);
    }
    const goData = goRes.data;
    const detected = detectBlueprint({
      title: value.title,
      description: value.description,
      parsed: goData,
    });
    const detectedStoredItems = detected.items.map(detectedItemToStoredProduct);
    const codeHash = hashBlueprintCode(value.code);
    const authorSawNewDetection =
      value.detectedFor !== null && value.detectedFor === codeHash;

    let nextPurpose: string | null;
    let nextSystemTags: string[];
    let nextEdited: boolean;

    if (authorSawNewDetection) {
      nextPurpose = value.purpose !== undefined ? value.purpose : detected.purpose;
      nextSystemTags = value.traits !== undefined ? value.traits : detected.traits;
      nextStoredItems =
        value.items !== undefined
          ? value.items.map(toStoredProduct)
          : detectedStoredItems;
      nextEdited =
        nextPurpose !== detected.purpose ||
        !sameTraits(nextSystemTags, detected.traits) ||
        !sameStoredProducts(nextStoredItems, detectedStoredItems);
      redetected = false;
    } else {
      nextPurpose = detected.purpose;
      nextSystemTags = detected.traits;
      nextStoredItems = detectedStoredItems;
      nextEdited = false;
      redetected = true;
    }

    nextTag = Array.from(new Set([...nextSystemTags, ...oldUserTags]));
    nextNoLayout = value.noLayoutProvided
      ? value.noLayout
      : (oldBlueprint.no_layout ?? null);
    shouldRewriteProducts = true;

    updateData = {
      title: value.title,
      description: value.description,
      blueprint: value.code,
      pic_list: value.pics,
      original:
        value.original !== undefined
          ? value.original
            ? 1
            : 2
          : oldBlueprint.original,
      game_version: goData.blueprint?.GameVersion ?? "",
      buildings: JSON.stringify(normalizeBuildings(goData.buildings ?? [])),
      stack: goData.stack ? JSON.stringify(goData.stack) : null,
      icons: buildIconsJson(goData.blueprint),
      purpose: nextPurpose,
      area_width: detected.area ? detected.area.width : null,
      area_height: detected.area ? detected.area.height : null,
      area_count: detected.area ? detected.area.count : null,
      tag: nextTag,
      tags_id: extractOutputTagsId(nextStoredItems),
      edited: nextEdited,
      no_layout: nextNoLayout,
      updatetime: new Date(),
    };
  }

  // 5. 单事务落库，出错不留半截数据
  let savedId: string;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        savedId = await prisma.$transaction(
          async (tx) => {
            let bpId: string;
            if (isCreate) {
              const created = await tx.blueprint.create({
                data: createData!,
                select: { id: true },
              });
              bpId = created.id;
            } else {
              // 事务内再核对一次 updatetime，防止解析期间被其他请求并发修改
              const latest = await tx.blueprint.findUnique({
                where: { id: oldBlueprint!.id },
                select: { updatetime: true },
              });
              if (
                !latest ||
                latest.updatetime.getTime() !== oldBlueprint!.updatetime.getTime()
              ) {
                throw new BlueprintConflictError();
              }
              await tx.blueprint.update({
                where: { id: oldBlueprint!.id },
                data: updateData!,
              });
              bpId = oldBlueprint!.id;
            }

            if (shouldRewriteProducts) {
              if (!isCreate) {
                await tx.blueprint_product.deleteMany({
                  where: { blueprint_id: bpId },
                });
              }
              if (nextStoredItems.length > 0) {
                await tx.blueprint_product.createMany({
                  data: nextStoredItems.map((item) => ({
                    blueprint_id: bpId,
                    item_id: item.item_id,
                    role: item.role,
                    rate: item.rate,
                    count: item.count,
                  })),
                });
              }
            }

            if (removedCollections.length > 0) {
              await tx.blueprint_collection.deleteMany({
                where: {
                  blueprint_id: bpId,
                  collection_id: { in: removedCollections },
                },
              });
            }
            if (addedCollections.length > 0) {
              // 事务内占住目标蓝图集并再次校验上限，避免并发保存越过 100 张限制
              for (const cid of addedCollections) {
                const locked = await lockCollectionRow(tx, cid);
                if (!locked) {
                  throw new CollectionInvalidError();
                }
                const existingLink = await tx.blueprint_collection.findFirst({
                  where: { blueprint_id: bpId, collection_id: cid },
                  select: { id: true },
                });
                if (existingLink) continue;
                const count = await tx.blueprint_collection.count({
                  where: { collection_id: cid },
                });
                if (count >= COLLECTION_MAX_BLUEPRINTS) {
                  throw new CollectionFullError();
                }
                await tx.blueprint_collection.create({
                  data: { blueprint_id: bpId, collection_id: cid },
                });
              }
            }

            return bpId;
          },
          { timeout: 60 * 1000 }
        );
        break;
      } catch (err) {
        if (
          addedCollections.length > 0 &&
          (err as { code?: string } | null)?.code === "P2034" &&
          attempt < 5
        ) {
          await new Promise((resolve) =>
            setTimeout(resolve, attempt * 20 * (0.5 + Math.random()))
          );
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    if (err instanceof CollectionFullError) {
      return singleError(t, 400, "collections", ErrBuleprint.CollectionCountLimit);
    }
    if (err instanceof CollectionInvalidError) {
      return singleError(t, 400, "collections", ErrBuleprint.CollectionInvalid);
    }
    // P2034：两个保存同时写同一张蓝图，MongoDB 让后到的失败，同样是“已被修改”
    if (
      err instanceof BlueprintConflictError ||
      (!isCreate && (err as { code?: string } | null)?.code === "P2034")
    ) {
      return singleError(t, 409, "_form", ErrBuleprint.ConflictModified);
    }
    throw err;
  }

  // 6. 事务后副作用：标签计数、蓝图集通知、封面渲染入队
  const touchedTags = Array.from(
    new Set([...(oldBlueprint?.tag ?? []), ...nextTag])
  );
  if (touchedTags.some((k) => SYSTEM_TAG_KEYS.includes(k))) {
    await ensureSystemTagRows();
  }
  if (touchedTags.length > 0) {
    await recountTagUsage(touchedTags);
  }

  const toRepack = new Set([...addedCollections, ...removedCollections]);
  // 下载包里有标题、说明和代码：改了就通知所有包含它的蓝图集，包括别人的
  if (
    oldBlueprint &&
    (codeChanged ||
      value.title !== oldBlueprint.title ||
      value.description !== (oldBlueprint.description ?? ""))
  ) {
    const links = await prisma.blueprint_collection.findMany({
      where: { blueprint_id: savedId },
      select: { collection_id: true },
    });
    for (const link of links) {
      toRepack.add(link.collection_id);
    }
  }
  for (const cid of toRepack) {
    notifyCollectionUpdate(cid, savedId);
  }

  // noLayout 为 true 时不删已有布局图文件，只靠标记控制展示，方便“改用布局图”立刻生效
  let enqueued = false;
  if (nextNoLayout !== true) {
    const codeIsNew = isCreate || codeChanged;
    if (codeIsNew) {
      await enqueueCover(savedId, value.code);
      enqueued = true;
    } else {
      const existingLayout = await layoutUrl(savedId, defaultStorageRoot());
      if (!existingLayout) {
        await enqueueCover(savedId, value.code);
        enqueued = true;
      }
    }
  }

  return {
    ok: true,
    id: savedId,
    redetected,
    enqueued,
  };
}

/** 发布（不带 id）或更新蓝图，返回 JSON 响应。调用方先检查同源 */
export async function handleSaveBlueprint(
  request: Request,
  id?: string
): Promise<Response> {
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  const body = await readJsonObject(request, MAX_SAVE_BODY_BYTES);
  if (!body.ok) {
    return body.reason === "too_large"
      ? errTooLarge(request, ErrBuleprint.BlueprintTooLarge)
      : errBadRequest(request, -1);
  }
  try {
    const result = await saveBlueprint({
      request,
      user: { id: user.id },
      id: id ?? null,
      input: body.value,
    });
    return json(result, { status: result.ok ? 200 : result.status });
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
}
