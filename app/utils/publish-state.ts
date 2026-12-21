// 发布与编辑页的纯状态机（前后端/单测共用，不依赖浏览器或 React）
import type { BlueprintPurpose } from "./blueprint-purpose.ts";
import type { BlueprintField } from "./blueprint-input.ts";
import type { BlueprintArea, DetectedItem, ItemRole } from "./detect.ts";
import type { CoverBuilding, CoverIcons } from "./cover.ts";

// 与输入框的 maxLength 和服务端校验一致；游戏里的蓝图名可以更长
const MAX_TITLE_CHARS = 40;
const CANONICAL_TRAITS = ["xianshu", "yita_yiwu", "heihe"] as const;
const ALL_ROLES: readonly ItemRole[] = ["main", "byproduct", "surplus", "input"];

export type PublishItem = {
  key: string;
  item_id: number;
  role: ItemRole | null;
  rate: number | null;
  legacyCount?: number;
};

export type DetectedSnapshot = {
  purpose: BlueprintPurpose | null;
  traits: string[];
  items: DetectedItem[];
  area: BlueprintArea | null;
};

export type ParsedMeta = {
  shortDesc?: string | null;
  desc?: string | null;
  buildings?: CoverBuilding[] | null;
  icons?: CoverIcons | null;
};

export type StoredBlueprint = {
  id: string;
  code: string;
  title: string;
  description: string;
  purpose: BlueprintPurpose | null;
  traits: string[];
  items: PublishItem[];
  pics: string[];
  noLayout: boolean;
  layoutUrl: string | null;
  collections: string[];
  original: boolean;
  buildings: CoverBuilding[];
  icons: CoverIcons | null;
  area: BlueprintArea | null;
  updatetime: string;
};

export type PublishPhase = "empty" | "parsing" | "error" | "ready";

export type PublishState = {
  isEdit: boolean;
  stored: StoredBlueprint | null;
  phase: PublishPhase;
  code: string;
  codeEditing: boolean;
  parseSeq: number;
  parseError: string | null;
  detected: DetectedSnapshot | null;
  detectedFor: string | null;
  redetectedNotice: boolean;
  title: string;
  titleTouched: boolean;
  description: string;
  descriptionTouched: boolean;
  purpose: BlueprintPurpose | null;
  traits: string[];
  items: PublishItem[];
  itemsDirty: boolean;
  pics: string[];
  noLayout: boolean;
  layoutUrl: string | null;
  collections: string[];
  original: boolean;
  buildings: CoverBuilding[];
  icons: CoverIcons | null;
  area: BlueprintArea | null;
  saving: boolean;
  saved: boolean;
  fieldErrors: Partial<Record<BlueprintField, string>>;
  formError: string | null;
};

export type PublishAction =
  | { type: "paste"; code: string }
  | { type: "openCodeEditor" }
  | { type: "cancelCodeEditor" }
  | { type: "parseStarted"; seq: number }
  | {
      type: "parsed";
      seq: number;
      detected: DetectedSnapshot;
      codeHash: string;
      meta?: ParsedMeta;
    }
  | { type: "parseFailed"; seq: number; error: string }
  | { type: "editTitle"; value: string }
  | { type: "editDescription"; value: string }
  | { type: "editPurpose"; value: BlueprintPurpose | null }
  | { type: "toggleTrait"; trait: string }
  | { type: "editItemRole"; key: string; role: ItemRole }
  | { type: "editItemRate"; key: string; rate: number | null }
  | { type: "addItem"; item_id: number; role?: ItemRole; rate?: number | null }
  | { type: "removeItem"; key: string }
  | { type: "editPics"; pics: string[] }
  | { type: "editCollections"; collections: string[] }
  | { type: "editOriginal"; original: boolean }
  | { type: "restoreDetected" }
  | { type: "removeLayout" }
  | { type: "useLayout" }
  | { type: "saveStarted" }
  | { type: "saved" }
  | {
      type: "saveFailed";
      fieldErrors?: Partial<Record<BlueprintField, string>>;
      formError?: string | null;
    };

function normalizeRate(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined) return null;
  if (!Number.isFinite(rate)) return null;
  const abs = Math.abs(rate);
  return abs === 0 ? 0 : abs;
}

function normalizeTraits(traits: readonly string[]): string[] {
  const set = new Set(traits);
  return CANONICAL_TRAITS.filter((k) => set.has(k));
}

function detectedItemsToPublishItems(items: readonly DetectedItem[]): PublishItem[] {
  return items.map((item, idx) => ({
    key: `d:${item.item_id}:${item.role}:${idx}`,
    item_id: item.item_id,
    role: item.role,
    rate: normalizeRate(item.rate),
  }));
}

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const item of b) {
    if (!setA.has(item)) return false;
  }
  return true;
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameNormalizedItems(
  a: readonly { item_id: number; role: ItemRole | null; rate: number | null }[],
  b: readonly { item_id: number; role: ItemRole | null; rate: number | null }[]
): boolean {
  if (a.length !== b.length) return false;
  const mapA = new Map<string, number | null>();
  for (let i = 0; i < a.length; i++) {
    const row = a[i];
    const k = row.role ? `${row.item_id}:${row.role}` : `null:${row.item_id}:${i}`;
    if (mapA.has(k)) return false;
    mapA.set(k, normalizeRate(row.rate));
  }
  for (let i = 0; i < b.length; i++) {
    const row = b[i];
    const k = row.role ? `${row.item_id}:${row.role}` : `null:${row.item_id}:${i}`;
    if (!mapA.has(k)) return false;
    const rateA = mapA.get(k) ?? null;
    const rateB = normalizeRate(row.rate);
    if (rateA === null || rateB === null) {
      if (rateA !== rateB) return false;
    } else if (Math.abs(rateA - rateB) > 1e-6) {
      return false;
    }
  }
  return true;
}

function clearFieldError(
  errors: Partial<Record<BlueprintField, string>>,
  field: BlueprintField
): Partial<Record<BlueprintField, string>> {
  if (!(field in errors)) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
}

export function createInitialPublishState(
  stored?: StoredBlueprint | null
): PublishState {
  if (stored) {
    return {
      isEdit: true,
      stored,
      phase: "ready",
      code: stored.code,
      codeEditing: false,
      parseSeq: 0,
      parseError: null,
      detected: null,
      detectedFor: null,
      redetectedNotice: false,
      title: stored.title,
      titleTouched: true,
      description: stored.description,
      descriptionTouched: true,
      purpose: stored.purpose,
      traits: normalizeTraits(stored.traits),
      items: stored.items.map((it) => ({ ...it })),
      itemsDirty: false,
      pics: [...stored.pics],
      noLayout: stored.noLayout,
      layoutUrl: stored.layoutUrl,
      collections: [...stored.collections],
      original: stored.original,
      buildings: [...stored.buildings],
      icons: stored.icons,
      area: stored.area,
      saving: false,
      saved: false,
      fieldErrors: {},
      formError: null,
    };
  }
  return {
    isEdit: false,
    stored: null,
    phase: "empty",
    code: "",
    codeEditing: true,
    parseSeq: 0,
    parseError: null,
    detected: null,
    detectedFor: null,
    redetectedNotice: false,
    title: "",
    titleTouched: false,
    description: "",
    descriptionTouched: false,
    purpose: null,
    traits: [],
    items: [],
    itemsDirty: false,
    pics: [],
    noLayout: false,
    layoutUrl: null,
    collections: [],
    original: false,
    buildings: [],
    icons: null,
    area: null,
    saving: false,
    saved: false,
    fieldErrors: {},
    formError: null,
  };
}

let addedItemCounter = 0;

export function publishReducer(
  state: PublishState,
  action: PublishAction
): PublishState {
  switch (action.type) {
    case "paste": {
      const nextSeq = state.parseSeq + 1;
      const nextCode = action.code;
      const fieldErrors = clearFieldError(state.fieldErrors, "code");

      // 编辑模式下换回原始已保存的代码：直接还原已保存的用途、特点、物品与布局图
      if (state.stored && nextCode === state.stored.code) {
        return {
          ...state,
          code: nextCode,
          codeEditing: false,
          phase: "ready",
          parseSeq: nextSeq,
          parseError: null,
          detected: null,
          detectedFor: null,
          redetectedNotice: false,
          purpose: state.stored.purpose,
          traits: normalizeTraits(state.stored.traits),
          items: state.stored.items.map((it) => ({ ...it })),
          itemsDirty: false,
          layoutUrl: state.stored.layoutUrl,
          buildings: [...state.stored.buildings],
          icons: state.stored.icons,
          area: state.stored.area,
          fieldErrors,
          formError: null,
        };
      }

      if (nextCode.trim().length === 0) {
        return {
          ...state,
          code: nextCode,
          codeEditing: true,
          phase: "empty",
          parseSeq: nextSeq,
          parseError: null,
          detected: null,
          detectedFor: null,
          redetectedNotice: false,
          fieldErrors,
          formError: null,
        };
      }

      return {
        ...state,
        code: nextCode,
        parseSeq: nextSeq,
        parseError: null,
        fieldErrors,
        formError: null,
      };
    }

    case "openCodeEditor":
      return {
        ...state,
        codeEditing: true,
        parseError: null,
      };

    case "cancelCodeEditor":
      if (state.phase === "ready") {
        return { ...state, codeEditing: false };
      }
      return state;

    case "parseStarted":
      return {
        ...state,
        parseSeq: action.seq,
        phase: "parsing",
        parseError: null,
        fieldErrors: clearFieldError(state.fieldErrors, "code"),
      };

    case "parsed": {
      if (action.seq !== state.parseSeq) {
        return state;
      }
      const nextTraits = normalizeTraits(action.detected.traits);
      const nextItems = detectedItemsToPublishItems(action.detected.items);
      const nextDetected: DetectedSnapshot = {
        purpose: action.detected.purpose,
        traits: nextTraits,
        items: action.detected.items.map((it) => ({
          item_id: it.item_id,
          role: it.role,
          rate: normalizeRate(it.rate),
        })),
        area: action.detected.area,
      };

      // 手动输入过或编辑已有蓝图时，绝不覆盖标题与说明
      const nextTitle =
        !state.isEdit && !state.titleTouched && action.meta?.shortDesc
          ? Array.from(action.meta.shortDesc.trim())
              .slice(0, MAX_TITLE_CHARS)
              .join("")
          : state.title;

      const nextDescription =
        !state.isEdit && !state.descriptionTouched && action.meta?.desc
          ? action.meta.desc
          : state.description;

      const isCodeChangedInEdit =
        state.isEdit && state.stored !== null && state.code !== state.stored.code;

      return {
        ...state,
        phase: "ready",
        codeEditing: false,
        parseError: null,
        detected: nextDetected,
        detectedFor: action.codeHash,
        redetectedNotice: isCodeChangedInEdit,
        title: nextTitle,
        description: nextDescription,
        purpose: nextDetected.purpose,
        traits: [...nextTraits],
        items: nextItems,
        itemsDirty: false,
        buildings: action.meta?.buildings ? [...action.meta.buildings] : [],
        icons: action.meta?.icons ?? null,
        area: nextDetected.area,
        // 编辑时换了代码，旧布局图已不再匹配，保存后重新生成
        layoutUrl: isCodeChangedInEdit ? null : state.layoutUrl,
        fieldErrors: clearFieldError(
          clearFieldError(
            clearFieldError(
              clearFieldError(state.fieldErrors, "code"),
              "items"
            ),
            "purpose"
          ),
          "traits"
        ),
        formError: null,
      };
    }

    case "parseFailed": {
      if (action.seq !== state.parseSeq) {
        return state;
      }
      return {
        ...state,
        phase: "error",
        codeEditing: true,
        parseError: action.error,
      };
    }

    case "editTitle":
      return {
        ...state,
        title: action.value,
        titleTouched: true,
        fieldErrors: clearFieldError(state.fieldErrors, "title"),
      };

    case "editDescription":
      return {
        ...state,
        description: action.value,
        descriptionTouched: true,
        fieldErrors: clearFieldError(state.fieldErrors, "description"),
      };

    case "editPurpose":
      return {
        ...state,
        purpose: action.value,
        fieldErrors: clearFieldError(state.fieldErrors, "purpose"),
      };

    case "toggleTrait": {
      const exists = state.traits.includes(action.trait);
      const next = exists
        ? state.traits.filter((t) => t !== action.trait)
        : normalizeTraits([...state.traits, action.trait]);
      return {
        ...state,
        traits: next,
        fieldErrors: clearFieldError(state.fieldErrors, "traits"),
      };
    }

    case "editItemRole": {
      const nextItems = state.items.map((item) =>
        item.key === action.key ? { ...item, role: action.role } : item
      );
      return {
        ...state,
        items: nextItems,
        itemsDirty: true,
        fieldErrors: clearFieldError(state.fieldErrors, "items"),
      };
    }

    case "editItemRate": {
      const nextRate = normalizeRate(action.rate);
      const nextItems = state.items.map((item) =>
        item.key === action.key ? { ...item, rate: nextRate } : item
      );
      return {
        ...state,
        items: nextItems,
        itemsDirty: true,
        fieldErrors: clearFieldError(state.fieldErrors, "items"),
      };
    }

    case "addItem": {
      let targetRole: ItemRole | null = action.role ?? null;
      if (targetRole) {
        const dup = state.items.some(
          (it) => it.item_id === action.item_id && it.role === targetRole
        );
        if (dup) return state;
      } else {
        targetRole =
          ALL_ROLES.find(
            (r) =>
              !state.items.some(
                (it) => it.item_id === action.item_id && it.role === r
              )
          ) ?? null;
        if (!targetRole) return state;
      }
      const nextItem: PublishItem = {
        key: `add:${action.item_id}:${++addedItemCounter}`,
        item_id: action.item_id,
        role: targetRole,
        rate: action.rate !== undefined ? normalizeRate(action.rate) : 0,
      };
      return {
        ...state,
        items: [...state.items, nextItem],
        itemsDirty: true,
        fieldErrors: clearFieldError(state.fieldErrors, "items"),
      };
    }

    case "removeItem":
      return {
        ...state,
        items: state.items.filter((item) => item.key !== action.key),
        itemsDirty: true,
        fieldErrors: clearFieldError(state.fieldErrors, "items"),
      };

    case "editPics":
      return {
        ...state,
        pics: [...action.pics],
        fieldErrors: clearFieldError(state.fieldErrors, "pics"),
      };

    case "editCollections":
      return {
        ...state,
        collections: [...action.collections],
        fieldErrors: clearFieldError(state.fieldErrors, "collections"),
      };

    case "editOriginal":
      return {
        ...state,
        original: action.original,
      };

    case "restoreDetected": {
      if (!state.detected) return state;
      return {
        ...state,
        purpose: state.detected.purpose,
        traits: [...state.detected.traits],
        items: detectedItemsToPublishItems(state.detected.items),
        itemsDirty: false,
        fieldErrors: clearFieldError(
          clearFieldError(
            clearFieldError(state.fieldErrors, "purpose"),
            "traits"
          ),
          "items"
        ),
      };
    }

    case "removeLayout":
      return {
        ...state,
        noLayout: true,
        fieldErrors: clearFieldError(state.fieldErrors, "noLayout"),
      };

    case "useLayout":
      return {
        ...state,
        noLayout: false,
        fieldErrors: clearFieldError(state.fieldErrors, "noLayout"),
      };

    case "saveStarted":
      return {
        ...state,
        saving: true,
        fieldErrors: {},
        formError: null,
      };

    case "saved":
      return {
        ...state,
        saving: false,
        saved: true,
        fieldErrors: {},
        formError: null,
      };

    case "saveFailed":
      return {
        ...state,
        saving: false,
        fieldErrors: action.fieldErrors ?? {},
        formError: action.formError ?? null,
      };
  }
}

export function isChanged(
  detected: DetectedSnapshot | null,
  current: Pick<PublishState, "purpose" | "traits" | "items">
): boolean {
  if (!detected) return false;
  if (detected.purpose !== current.purpose) return true;
  if (!sameStringSet(detected.traits, current.traits)) return true;
  if (!sameNormalizedItems(detected.items, current.items)) return true;
  return false;
}

export function hasUnsavedChanges(state: PublishState): boolean {
  if (state.saved) return false;
  if (!state.stored) {
    return (
      state.code.trim().length > 0 ||
      state.title.trim().length > 0 ||
      state.description.trim().length > 0 ||
      state.pics.length > 0 ||
      state.collections.length > 0
    );
  }
  const s = state.stored;
  if (state.code !== s.code) return true;
  if (state.title !== s.title) return true;
  if (state.description !== s.description) return true;
  if (state.purpose !== s.purpose) return true;
  if (!sameStringSet(state.traits, s.traits)) return true;
  if (!sameNormalizedItems(state.items, s.items)) return true;
  if (!sameStringList(state.pics, s.pics)) return true;
  if (state.noLayout !== s.noLayout) return true;
  if (!sameStringSet(state.collections, s.collections)) return true;
  if (state.original !== s.original) return true;
  return false;
}

export function buildSavePayload(state: PublishState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: state.title,
    description: state.description,
    code: state.code,
    pics: state.pics,
    noLayout: state.noLayout,
    collections: state.collections,
    original: state.original,
  };

  if (state.stored?.updatetime) {
    payload.updatetime = state.stored.updatetime;
  }

  if (state.detectedFor) {
    payload.detectedFor = state.detectedFor;
  }

  const codeUnchangedInEdit =
    state.isEdit && state.stored !== null && state.code === state.stored.code;

  if (!codeUnchangedInEdit) {
    payload.purpose = state.purpose;
    payload.traits = state.traits;
    payload.items = state.items.map((item) => ({
      item_id: item.item_id,
      role: item.role,
      rate: item.rate,
    }));
  } else {
    // 代码未变时：仅在作者修改过或所有物品都具备有效类型时提交，避免破坏未回填的旧蓝图
    if (state.purpose !== state.stored!.purpose) {
      payload.purpose = state.purpose;
    }
    if (!sameStringSet(state.traits, state.stored!.traits)) {
      payload.traits = state.traits;
    }
    const hasLegacyMissingRole = state.items.some((item) => item.role === null);
    if (state.itemsDirty || (!hasLegacyMissingRole && !sameNormalizedItems(state.items, state.stored!.items))) {
      payload.items = state.items.map((item) => ({
        item_id: item.item_id,
        role: item.role,
        rate: item.rate,
      }));
    }
  }

  return payload;
}
