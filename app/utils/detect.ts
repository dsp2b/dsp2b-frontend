// 汇总蓝图识别结果（用途、特点、物品分类、占地），供服务端解析接口和单测直接调用。
import { detectPurpose, type BlueprintPurpose } from "./blueprint-purpose.ts";
import { detectSystemTags } from "./blueprint-tag.ts";
import type { StackInfo } from "./blueprint-xianshu.ts";

export type ItemRole = "main" | "byproduct" | "surplus" | "input";

const VALID_ROLES = new Set<ItemRole>(["main", "byproduct", "surplus", "input"]);

export type DetectedItem = {
  item_id: number;
  role: ItemRole;
  rate: number | null;
};

export type BlueprintArea = {
  width: number;
  height: number;
  count: number;
};

export type DetectedBlueprint = {
  purpose: BlueprintPurpose | null;
  traits: string[];
  items: DetectedItem[];
  area: BlueprintArea | null;
};

export type ParsedBlueprintInput = {
  blueprint?: {
    ShortDesc?: string | null;
    Desc?: string | null;
  } | null;
  buildings?: readonly {
    item_id: number;
    count: number;
    recipe_ids?: number[];
  }[] | null;
  items?: readonly {
    item_id: number;
    name?: string;
    icon_path?: string;
    can_build?: boolean;
    role?: string | null;
    rate?: number | null;
  }[] | null;
  area?: {
    width: number;
    height: number;
    count: number;
  } | null;
  stack?: StackInfo | null;
  mixed_belt?: boolean | null;
};

export type DetectBlueprintInput = {
  title?: string | null;
  description?: string | null;
  parsed?: ParsedBlueprintInput | null;
};

type SanitizedItem = DetectedItem & { can_build?: boolean };

function sanitizeItems(raw: ParsedBlueprintInput["items"]): SanitizedItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: SanitizedItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    if (
      typeof entry.item_id !== "number" ||
      !Number.isInteger(entry.item_id) ||
      entry.item_id <= 0
    ) {
      continue;
    }
    if (typeof entry.role !== "string" || !VALID_ROLES.has(entry.role as ItemRole)) {
      continue;
    }
    if (
      entry.rate !== null &&
      entry.rate !== undefined &&
      (typeof entry.rate !== "number" || !Number.isFinite(entry.rate))
    ) {
      continue;
    }
    items.push({
      item_id: entry.item_id,
      role: entry.role as ItemRole,
      rate: entry.rate ?? null,
      can_build: entry.can_build === true,
    });
  }
  return items;
}

function sanitizeArea(raw: ParsedBlueprintInput["area"]): BlueprintArea | null {
  if (!raw || typeof raw !== "object") return null;
  const { width, height, count } = raw;
  if (
    typeof width !== "number" ||
    !Number.isFinite(width) ||
    typeof height !== "number" ||
    !Number.isFinite(height) ||
    typeof count !== "number" ||
    !Number.isFinite(count)
  ) {
    return null;
  }
  return { width, height, count };
}

export function detectBlueprint(input: DetectBlueprintInput): DetectedBlueprint {
  const parsed = input.parsed ?? null;
  const buildings = Array.isArray(parsed?.buildings) ? [...parsed.buildings] : [];
  const validItems = sanitizeItems(parsed?.items);
  const title = input.title || parsed?.blueprint?.ShortDesc || "";
  const description = input.description || parsed?.blueprint?.Desc || "";

  const purpose = detectPurpose({ buildings, items: validItems });
  const traits = detectSystemTags({
    title,
    description,
    buildings,
    stack: parsed?.stack,
    items: validItems,
    mixed_belt: parsed?.mixed_belt,
  });

  return {
    purpose,
    traits,
    items: (validItems ?? []).map(({ item_id, role, rate }) => ({
      item_id,
      role,
      rate,
    })),
    area: sanitizeArea(parsed?.area),
  };
}
