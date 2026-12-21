import test from "node:test";
import assert from "node:assert/strict";
import {
  COLLECTION_PRIVATE,
  COLLECTION_PUBLIC,
  parseCollectionInput,
  type CollectionNode,
} from "./collection-input.ts";

const USER_A = "65a1b2c3d4e5f60718293a01";
const USER_B = "65a1b2c3d4e5f60718293a02";
const COL_ROOT = "65a1b2c3d4e5f60718293b01";
const COL_CHILD = "65a1b2c3d4e5f60718293b02";
const COL_GRANDCHILD = "65a1b2c3d4e5f60718293b03";
const COL_SIBLING = "65a1b2c3d4e5f60718293b04";
const COL_OTHER_USER = "65a1b2c3d4e5f60718293b05";

const SAMPLE_COLLECTIONS: CollectionNode[] = [
  { id: COL_ROOT, user_id: USER_A, parent_id: null },
  { id: COL_CHILD, user_id: USER_A, parent_id: COL_ROOT },
  { id: COL_GRANDCHILD, user_id: USER_A, parent_id: COL_CHILD },
  { id: COL_SIBLING, user_id: USER_A, parent_id: null },
  { id: COL_OTHER_USER, user_id: USER_B, parent_id: null },
];

test("keeps stored private visibility when public field is omitted on edit", () => {
  const res = parseCollectionInput(
    { title: "重命名后的私有蓝图集" },
    {
      userId: USER_A,
      currentId: COL_ROOT,
      storedPublic: COLLECTION_PRIVATE,
      collections: SAMPLE_COLLECTIONS,
    }
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.public, COLLECTION_PRIVATE);
    assert.equal(res.data.title, "重命名后的私有蓝图集");
  }
});

test("defaults visibility to public on create and validates explicit visibility", () => {
  const created = parseCollectionInput(
    { title: "新建蓝图集" },
    { userId: USER_A, collections: SAMPLE_COLLECTIONS }
  );
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.data.public, COLLECTION_PUBLIC);
  }

  const explicitPrivate = parseCollectionInput(
    { title: "私有蓝图集", public: "2" },
    { userId: USER_A, collections: SAMPLE_COLLECTIONS }
  );
  assert.equal(explicitPrivate.ok, true);
  if (explicitPrivate.ok) {
    assert.equal(explicitPrivate.data.public, COLLECTION_PRIVATE);
  }

  for (const bad of [0, 3, "3", "abc", true, 1.5]) {
    const res = parseCollectionInput(
      { title: "有效标题", public: bad },
      { userId: USER_A, collections: SAMPLE_COLLECTIONS }
    );
    assert.deepEqual(res, { ok: false, error: "visibility_invalid" });
  }
});

test("validates title and description bounds", () => {
  for (const badTitle of ["", "a", " ", "x".repeat(41), 123, null]) {
    const res = parseCollectionInput(
      { title: badTitle },
      { userId: USER_A, collections: SAMPLE_COLLECTIONS }
    );
    assert.deepEqual(res, { ok: false, error: "title_invalid" });
  }

  const tooLongDesc = parseCollectionInput(
    { title: "有效标题", description: "a".repeat(102401) },
    { userId: USER_A, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(tooLongDesc, { ok: false, error: "description_invalid" });

  const nonStringDesc = parseCollectionInput(
    { title: "有效标题", description: { bad: true } },
    { userId: USER_A, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(nonStringDesc, { ok: false, error: "description_invalid" });
});

test("rejects missing parent, other user's parent, self-parent, and descendant cycles", () => {
  const missing = parseCollectionInput(
    { title: "有效标题", parent: "65a1b2c3d4e5f60718293b99" },
    { userId: USER_A, currentId: COL_ROOT, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(missing, { ok: false, error: "parent_invalid" });

  const otherUser = parseCollectionInput(
    { title: "有效标题", parent: COL_OTHER_USER },
    { userId: USER_A, currentId: COL_ROOT, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(otherUser, { ok: false, error: "parent_invalid" });

  const selfParent = parseCollectionInput(
    { title: "有效标题", parent: COL_ROOT },
    { userId: USER_A, currentId: COL_ROOT, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(selfParent, { ok: false, error: "has_cycle" });

  const directChild = parseCollectionInput(
    { title: "有效标题", parent: COL_CHILD },
    { userId: USER_A, currentId: COL_ROOT, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(directChild, { ok: false, error: "has_cycle" });

  const deepDescendant = parseCollectionInput(
    { title: "有效标题", parent: COL_GRANDCHILD },
    { userId: USER_A, currentId: COL_ROOT, collections: SAMPLE_COLLECTIONS }
  );
  assert.deepEqual(deepDescendant, { ok: false, error: "has_cycle" });
});

test("allows valid parent owned by the same user and accepts null/empty parent", () => {
  const validMove = parseCollectionInput(
    { title: "移动后的蓝图集", parent: COL_SIBLING },
    {
      userId: USER_A,
      currentId: COL_ROOT,
      storedPublic: COLLECTION_PRIVATE,
      collections: SAMPLE_COLLECTIONS,
    }
  );
  assert.deepEqual(validMove, {
    ok: true,
    data: {
      title: "移动后的蓝图集",
      description: "",
      public: COLLECTION_PRIVATE,
      parent_id: COL_SIBLING,
    },
  });

  const clearedParent = parseCollectionInput(
    { title: "回到顶层", parent: "" },
    {
      userId: USER_A,
      currentId: COL_CHILD,
      storedPublic: COLLECTION_PUBLIC,
      collections: SAMPLE_COLLECTIONS,
    }
  );
  assert.equal(clearedParent.ok, true);
  if (clearedParent.ok) {
    assert.equal(clearedParent.data.parent_id, null);
  }
});
