// 蓝图发布与编辑的输入校验与规范化（纯函数，前后端共用）

// @ts-expect-error -- node 原生跑 TS 需要 with { type: "json" }，vite 构建不需要
import itemProtoSet from "../services/itemProtoSet.json" with { type: "json" };
import type { BlueprintPurpose } from "./blueprint-purpose.ts";
import { SYSTEM_TAG_KEYS } from "./blueprint-tag.ts";
import type { DetectedItem, ItemRole } from "./detect.ts";

export const MAX_TITLE_CHARS = 40;
export const MAX_DESCRIPTION_BYTES = 100 * 1024;
export const MAX_CODE_BYTES = 16 * 1024 * 1024;
export const MAX_PICS = 10;
export const MAX_ITEMS = 200;

const VALID_PURPOSES = new Set<BlueprintPurpose>([
  "production",
  "mall",
  "power",
  "mining",
  "dyson",
  "defense",
  "logistics",
]);

const VALID_TRAITS = new Set<string>(SYSTEM_TAG_KEYS);
const VALID_ROLES = new Set<ItemRole>(["main", "byproduct", "surplus", "input"]);

const UPLOAD_PIC_KEY_RE =
  /^images\/blueprint\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|gif)$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

const KNOWN_ITEM_IDS = new Set<number>(
  (itemProtoSet.DataArray as Array<{ ID: number }>).map((entry) => Number(entry.ID))
);

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

export function isCodeTooLarge(code: string): boolean {
  return (
    code.length > MAX_CODE_BYTES ||
    (code.length * 3 > MAX_CODE_BYTES && utf8ByteLength(code) > MAX_CODE_BYTES)
  );
}

export type BlueprintField =
  | "title"
  | "description"
  | "code"
  | "pics"
  | "purpose"
  | "traits"
  | "items"
  | "noLayout"
  | "collections"
  | "_form";

export type BlueprintInputErrorKey =
  | "title_invalid"
  | "description_invalid"
  | "code_required"
  | "code_too_large"
  | "pics_too_many"
  | "pic_invalid"
  | "purpose_invalid"
  | "traits_invalid"
  | "items_too_many"
  | "item_unknown"
  | "item_role_invalid"
  | "item_rate_invalid"
  | "item_duplicate"
  | "no_layout_invalid"
  | "collections_invalid";

export type BlueprintFieldErrors = Partial<Record<BlueprintField, BlueprintInputErrorKey>>;

export type BlueprintItemInput = {
  item_id: number;
  role: ItemRole;
  rate: number | null;
};

export type StoredProductRow = {
  item_id: number;
  role: ItemRole;
  rate: number | null;
  count: number;
};

export type ParsedBlueprintBody = {
  title: string;
  description: string;
  code: string;
  pics: string[];
  purpose: BlueprintPurpose | null | undefined;
  traits: string[] | undefined;
  items: BlueprintItemInput[] | undefined;
  noLayout: boolean;
  noLayoutProvided: boolean;
  collections: string[];
  detectedFor: string | null;
  original: boolean | undefined;
  updatetime: Date | null;
};

export type ParseBlueprintInputOptions = {
  existingPics?: readonly string[];
};

export type ParseBlueprintInputResult =
  | { ok: true; value: ParsedBlueprintBody }
  | { ok: false; fieldErrors: BlueprintFieldErrors };

// 与 app/code/user.ts 中 ErrBuleprint 数值保持一致；node --test 不能直接加载 TS enum
export const BLUEPRINT_INPUT_ERR_CODE: Record<BlueprintInputErrorKey, number> = {
  title_invalid: 2002,
  description_invalid: 2003,
  code_required: 2013,
  code_too_large: 2014,
  pics_too_many: 2005,
  pic_invalid: 2015,
  purpose_invalid: 2016,
  traits_invalid: 2017,
  items_too_many: 2018,
  item_unknown: 2019,
  item_role_invalid: 2020,
  item_rate_invalid: 2021,
  item_duplicate: 2022,
  no_layout_invalid: 2025,
  collections_invalid: 2007,
};

export function isKnownItemId(itemId: number): boolean {
  return Number.isInteger(itemId) && KNOWN_ITEM_IDS.has(itemId);
}

export function isAllowedPicKey(
  key: string,
  existingPics?: ReadonlySet<string>
): boolean {
  if (UPLOAD_PIC_KEY_RE.test(key)) {
    return true;
  }
  return existingPics ? existingPics.has(key) : false;
}

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

function roundSigned(n: number | null): number {
  if (n === null) return 0;
  return normalizeZero(Math.round(n));
}

// 作者输入的数量恒为非负数；落库时原料沿用负数记法
export function toStoredProduct(item: BlueprintItemInput): StoredProductRow {
  if (item.rate === null) {
    return {
      item_id: item.item_id,
      role: item.role,
      rate: null,
      count: 0,
    };
  }
  const absRate = Math.abs(item.rate);
  const signedRate = item.role === "input" ? normalizeZero(-absRate) : normalizeZero(absRate);
  return {
    item_id: item.item_id,
    role: item.role,
    rate: signedRate,
    count: roundSigned(signedRate),
  };
}

// detectBlueprint() 返回的原料 rate 已为负数，统一规整成落库结构
export function detectedItemToStoredProduct(item: DetectedItem): StoredProductRow {
  if (item.rate === null) {
    return {
      item_id: item.item_id,
      role: item.role,
      rate: null,
      count: 0,
    };
  }
  const absRate = Math.abs(item.rate);
  const signedRate = item.role === "input" ? normalizeZero(-absRate) : normalizeZero(absRate);
  return {
    item_id: item.item_id,
    role: item.role,
    rate: signedRate,
    count: roundSigned(signedRate),
  };
}

export function extractOutputTagsId(items: readonly StoredProductRow[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of items) {
    if (item.role === "main" || item.role === "byproduct") {
      if (!seen.has(item.item_id)) {
        seen.add(item.item_id);
        out.push(item.item_id);
      }
    }
  }
  return out;
}

export function sameTraits(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const key of setA) {
    if (!setB.has(key)) return false;
  }
  return true;
}

export function sameStoredProducts(
  a: readonly { item_id: number; role?: string | null; rate?: number | null; count?: number }[],
  b: readonly { item_id: number; role?: string | null; rate?: number | null; count?: number }[]
): boolean {
  if (a.length !== b.length) return false;
  const mapA = new Map<string, number | null>();
  for (const row of a) {
    if (!row.role) return false;
    const key = `${row.item_id}:${row.role}`;
    if (mapA.has(key)) return false;
    mapA.set(key, row.rate ?? null);
  }
  for (const row of b) {
    if (!row.role) return false;
    const key = `${row.item_id}:${row.role}`;
    if (!mapA.has(key)) return false;
    const rateA = mapA.get(key) ?? null;
    const rateB = row.rate ?? null;
    if (rateA === null || rateB === null) {
      if (rateA !== rateB) return false;
    } else if (Math.abs(rateA - rateB) > 1e-6) {
      return false;
    }
  }
  return true;
}

function parseOptionalDate(raw: unknown): Date | null {
  if (raw === undefined || raw === null || raw === "") {
    return null;
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === "string" || typeof raw === "number") {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function parseBlueprintInput(
  body: unknown,
  options?: ParseBlueprintInputOptions
): ParseBlueprintInputResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      fieldErrors: {
        title: "title_invalid",
        code: "code_required",
      },
    };
  }

  const raw = body as Record<string, unknown>;
  const fieldErrors: BlueprintFieldErrors = {};

  // 1. title：裁剪后 1–40 字符
  let title = "";
  if (typeof raw.title !== "string") {
    fieldErrors.title = "title_invalid";
  } else {
    title = raw.title.trim();
    const len = Array.from(title).length;
    if (len < 1 || len > MAX_TITLE_CHARS) {
      fieldErrors.title = "title_invalid";
    }
  }

  // 2. description：最多 100 KB（UTF-8）
  let description = "";
  if (raw.description !== undefined && raw.description !== null) {
    if (typeof raw.description !== "string") {
      fieldErrors.description = "description_invalid";
    } else if (utf8ByteLength(raw.description) > MAX_DESCRIPTION_BYTES) {
      fieldErrors.description = "description_invalid";
    } else {
      description = raw.description;
    }
  }

  // 3. code：非空且不超过 16 MB；保留原文，避免与已存代码比对时因裁剪产生假变更
  let code = "";
  if (typeof raw.code !== "string" || raw.code.trim().length === 0) {
    fieldErrors.code = "code_required";
  } else if (
    isCodeTooLarge(raw.code)
  ) {
    fieldErrors.code = "code_too_large";
  } else {
    code = raw.code;
  }

  // 4. pics：最多 10 张，只接受上传接口生成的 key 或该蓝图已保存的 key
  const existingPicSet = options?.existingPics ? new Set(options.existingPics) : undefined;
  let pics: string[] = [];
  if (raw.pics !== undefined && raw.pics !== null) {
    if (!Array.isArray(raw.pics)) {
      fieldErrors.pics = "pic_invalid";
    } else if (raw.pics.length > MAX_PICS) {
      fieldErrors.pics = "pics_too_many";
    } else {
      const nextPics: string[] = [];
      let picOk = true;
      for (const entry of raw.pics) {
        if (typeof entry !== "string" || !isAllowedPicKey(entry, existingPicSet)) {
          fieldErrors.pics = "pic_invalid";
          picOk = false;
          break;
        }
        nextPics.push(entry);
      }
      if (picOk) {
        pics = nextPics;
      }
    }
  }

  // 5. purpose：7 种合法值、null 或省略
  let purpose: BlueprintPurpose | null | undefined = undefined;
  if (raw.purpose !== undefined) {
    if (raw.purpose === null) {
      purpose = null;
    } else if (
      typeof raw.purpose === "string" &&
      VALID_PURPOSES.has(raw.purpose as BlueprintPurpose)
    ) {
      purpose = raw.purpose as BlueprintPurpose;
    } else {
      fieldErrors.purpose = "purpose_invalid";
    }
  }

  // 6. traits：系统特点键的子集，或省略
  let traits: string[] | undefined = undefined;
  if (raw.traits !== undefined) {
    if (!Array.isArray(raw.traits)) {
      fieldErrors.traits = "traits_invalid";
    } else {
      const seen = new Set<string>();
      let traitsOk = true;
      for (const entry of raw.traits) {
        if (typeof entry !== "string" || !VALID_TRAITS.has(entry)) {
          fieldErrors.traits = "traits_invalid";
          traitsOk = false;
          break;
        }
        seen.add(entry);
      }
      if (traitsOk) {
        traits = SYSTEM_TAG_KEYS.filter((k) => seen.has(k));
      }
    }
  }

  // 7. items：最多 200 项，已知物品、合法类型、非负有限数字或 null，同物品同类型不重复
  let items: BlueprintItemInput[] | undefined = undefined;
  if (raw.items !== undefined) {
    if (!Array.isArray(raw.items)) {
      fieldErrors.items = "item_unknown";
    } else if (raw.items.length > MAX_ITEMS) {
      fieldErrors.items = "items_too_many";
    } else {
      const parsedItems: BlueprintItemInput[] = [];
      const seenPairs = new Set<string>();
      let itemsOk = true;
      for (const entry of raw.items) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          fieldErrors.items = "item_unknown";
          itemsOk = false;
          break;
        }
        const rec = entry as Record<string, unknown>;
        if (typeof rec.item_id !== "number" || !isKnownItemId(rec.item_id)) {
          fieldErrors.items = "item_unknown";
          itemsOk = false;
          break;
        }
        if (typeof rec.role !== "string" || !VALID_ROLES.has(rec.role as ItemRole)) {
          fieldErrors.items = "item_role_invalid";
          itemsOk = false;
          break;
        }
        let rate: number | null;
        if (rec.rate === null || rec.rate === undefined) {
          rate = null;
        } else if (
          typeof rec.rate === "number" &&
          Number.isFinite(rec.rate) &&
          rec.rate >= 0
        ) {
          rate = normalizeZero(rec.rate);
        } else {
          fieldErrors.items = "item_rate_invalid";
          itemsOk = false;
          break;
        }
        const pairKey = `${rec.item_id}:${rec.role}`;
        if (seenPairs.has(pairKey)) {
          fieldErrors.items = "item_duplicate";
          itemsOk = false;
          break;
        }
        seenPairs.add(pairKey);
        parsedItems.push({
          item_id: rec.item_id,
          role: rec.role as ItemRole,
          rate,
        });
      }
      if (itemsOk) {
        items = parsedItems;
      }
    }
  }

  // 8. noLayout：布尔值（省略时默认 false，并记录是否显式传入）
  let noLayout = false;
  const noLayoutProvided = raw.noLayout !== undefined;
  if (noLayoutProvided) {
    if (typeof raw.noLayout !== "boolean") {
      fieldErrors.noLayout = "no_layout_invalid";
    } else {
      noLayout = raw.noLayout;
    }
  }

  // 9. collections：去重后的非空字符串列表
  let collections: string[] = [];
  if (raw.collections !== undefined && raw.collections !== null) {
    if (!Array.isArray(raw.collections)) {
      fieldErrors.collections = "collections_invalid";
    } else {
      const seen = new Set<string>();
      let colsOk = true;
      for (const entry of raw.collections) {
        if (typeof entry !== "string" || entry.trim().length === 0) {
          fieldErrors.collections = "collections_invalid";
          colsOk = false;
          break;
        }
        seen.add(entry.trim());
      }
      if (colsOk) {
        collections = Array.from(seen);
      }
    }
  }

  // 10. detectedFor：用于确认作者已看到新代码的识别结果
  let detectedFor: string | null = null;
  if (typeof raw.detectedFor === "string") {
    const trimmed = raw.detectedFor.trim().toLowerCase();
    if (SHA256_HEX_RE.test(trimmed)) {
      detectedFor = trimmed;
    }
  }

  // 11. original（可选布尔）与 updatetime（乐观锁）
  const original = typeof raw.original === "boolean" ? raw.original : undefined;
  const updatetime = parseOptionalDate(raw.updatetime);

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    value: {
      title,
      description,
      code,
      pics,
      purpose,
      traits,
      items,
      noLayout,
      noLayoutProvided,
      collections,
      detectedFor,
      original,
      updatetime,
    },
  };
}
