export const COLLECTION_PUBLIC = 1 as const;
export const COLLECTION_PRIVATE = 2 as const;
export type CollectionVisibility = 1 | 2;

const MAX_TITLE_LENGTH = 40;
const MIN_TITLE_LENGTH = 2;
const MAX_DESCRIPTION_LENGTH = 102400;

export interface RawCollectionInput {
  title?: unknown;
  description?: unknown;
  parent?: unknown;
  parent_id?: unknown;
  public?: unknown;
}

export interface CollectionNode {
  id: string;
  user_id: string;
  parent_id?: string | null;
}

export interface ParseCollectionContext {
  userId: string;
  currentId?: string;
  // 编辑时已保存的可见性；请求未带 public 字段时沿用它，避免把私有蓝图集误改成公开
  storedPublic?: number | null;
  collections?: readonly CollectionNode[];
}

export interface ParsedCollectionInput {
  title: string;
  description: string;
  public: CollectionVisibility;
  parent_id: string | null;
}

export type CollectionInputError =
  | "title_invalid"
  | "description_invalid"
  | "visibility_invalid"
  | "parent_invalid"
  | "has_cycle";

export type ParseCollectionResult =
  | { ok: true; data: ParsedCollectionInput }
  | { ok: false; error: CollectionInputError };

function parseVisibility(
  rawPublic: unknown,
  storedPublic?: number | null
): CollectionVisibility | null {
  if (rawPublic === undefined || rawPublic === null || rawPublic === "") {
    return storedPublic === COLLECTION_PRIVATE
      ? COLLECTION_PRIVATE
      : COLLECTION_PUBLIC;
  }
  if (rawPublic === COLLECTION_PUBLIC || rawPublic === "1") {
    return COLLECTION_PUBLIC;
  }
  if (rawPublic === COLLECTION_PRIVATE || rawPublic === "2") {
    return COLLECTION_PRIVATE;
  }
  return null;
}

export function parseCollectionInput(
  raw: RawCollectionInput,
  ctx: ParseCollectionContext
): ParseCollectionResult {
  if (typeof raw.title !== "string") {
    return { ok: false, error: "title_invalid" };
  }
  const title = raw.title.trim();
  if (title.length < MIN_TITLE_LENGTH || title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: "title_invalid" };
  }

  let description = "";
  if (raw.description !== undefined && raw.description !== null) {
    if (
      typeof raw.description !== "string" ||
      raw.description.length > MAX_DESCRIPTION_LENGTH
    ) {
      return { ok: false, error: "description_invalid" };
    }
    description = raw.description;
  }

  const visibility = parseVisibility(raw.public, ctx.storedPublic);
  if (visibility === null) {
    return { ok: false, error: "visibility_invalid" };
  }

  const rawParent = raw.parent !== undefined ? raw.parent : raw.parent_id;
  let parentId: string | null = null;
  if (rawParent !== undefined && rawParent !== null && rawParent !== "") {
    if (typeof rawParent !== "string") {
      return { ok: false, error: "parent_invalid" };
    }
    const trimmed = rawParent.trim();
    parentId = trimmed === "" ? null : trimmed;
  }

  if (parentId !== null) {
    if (ctx.currentId && parentId === ctx.currentId) {
      return { ok: false, error: "has_cycle" };
    }

    const byId = new Map<string, CollectionNode>();
    for (const node of ctx.collections ?? []) {
      byId.set(node.id, node);
    }

    const parentNode = byId.get(parentId);
    if (!parentNode || parentNode.user_id !== ctx.userId) {
      return { ok: false, error: "parent_invalid" };
    }

    // 沿父链向上检查，防止把蓝图集挂到自身子孙下形成闭环
    const visited = new Set<string>();
    let cursor: CollectionNode | undefined = parentNode;
    while (cursor) {
      if (ctx.currentId && cursor.id === ctx.currentId) {
        return { ok: false, error: "has_cycle" };
      }
      if (visited.has(cursor.id)) {
        return { ok: false, error: "has_cycle" };
      }
      visited.add(cursor.id);
      if (!cursor.parent_id) {
        break;
      }
      const next = byId.get(cursor.parent_id);
      if (next && next.user_id !== ctx.userId) {
        return { ok: false, error: "parent_invalid" };
      }
      cursor = next;
    }
  }

  return {
    ok: true,
    data: {
      title,
      description,
      public: visibility,
      parent_id: parentId,
    },
  };
}
