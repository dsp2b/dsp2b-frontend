import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BLUEPRINT_INPUT_ERR_CODE,
  detectedItemToStoredProduct,
  extractOutputTagsId,
  isKnownItemId,
  parseBlueprintInput,
  sameStoredProducts,
  sameTraits,
  toStoredProduct,
} from "./blueprint-input.ts";

const VALID_UUID_PIC =
  "images/blueprint/123e4567-e89b-12d3-a456-426614174000.png";
const VALID_UUID_PIC_2 =
  "images/blueprint/987e6543-e21b-12d3-a456-426614174111.jpeg";

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    title: "  铁块产线  ",
    description: "说明文字",
    code: "BLUEPRINT:0,10,0,0,0,0,0,0,638000000000000000,0.10.30.22292,test",
    pics: [VALID_UUID_PIC],
    purpose: "production",
    traits: ["xianshu", "yita_yiwu", "xianshu"],
    items: [
      { item_id: 1101, role: "main", rate: 1200 },
      { item_id: 1001, role: "input", rate: 1200.4 },
      { item_id: 1121, role: "byproduct", rate: null },
    ],
    noLayout: false,
    collections: ["col-a", "col-b", "col-a"],
    ...overrides,
  };
}

test("parseBlueprintInput：合法输入通过校验并完成裁剪与去重", () => {
  const res = parseBlueprintInput(validBody());
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.value.title, "铁块产线");
  assert.equal(res.value.description, "说明文字");
  assert.deepEqual(res.value.pics, [VALID_UUID_PIC]);
  assert.equal(res.value.purpose, "production");
  assert.deepEqual(res.value.traits, ["xianshu", "yita_yiwu"]);
  assert.deepEqual(res.value.items, [
    { item_id: 1101, role: "main", rate: 1200 },
    { item_id: 1001, role: "input", rate: 1200.4 },
    { item_id: 1121, role: "byproduct", rate: null },
  ]);
  assert.equal(res.value.noLayout, false);
  assert.equal(res.value.noLayoutProvided, true);
  assert.deepEqual(res.value.collections, ["col-a", "col-b"]);
});

test("parseBlueprintInput：title 裁剪后必须在 1–40 字符内", () => {
  const empty = parseBlueprintInput(validBody({ title: "   " }));
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.fieldErrors.title, "title_invalid");

  const ok40 = parseBlueprintInput(validBody({ title: "  " + "a".repeat(40) + "  " }));
  assert.equal(ok40.ok, true);

  const tooLong = parseBlueprintInput(validBody({ title: "字".repeat(41) }));
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.equal(tooLong.fieldErrors.title, "title_invalid");
});

test("parseBlueprintInput：description 上限为 100 KB（不是 100 MB）", () => {
  const okExact = parseBlueprintInput(validBody({ description: "a".repeat(100 * 1024) }));
  assert.equal(okExact.ok, true);

  const overAscii = parseBlueprintInput(validBody({ description: "a".repeat(100 * 1024 + 1) }));
  assert.equal(overAscii.ok, false);
  if (!overAscii.ok) assert.equal(overAscii.fieldErrors.description, "description_invalid");

  // 每个中文 UTF-8 占 3 字节，34134 * 3 = 102402 > 102400
  const overUtf8 = parseBlueprintInput(validBody({ description: "蓝".repeat(34134) }));
  assert.equal(overUtf8.ok, false);
  if (!overUtf8.ok) assert.equal(overUtf8.fieldErrors.description, "description_invalid");
});

test("parseBlueprintInput：code 非空且不超过 16 MB", () => {
  const empty = parseBlueprintInput(validBody({ code: "  \n " }));
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.fieldErrors.code, "code_required");

  const tooBig = parseBlueprintInput(validBody({ code: "x".repeat(16 * 1024 * 1024 + 1) }));
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) assert.equal(tooBig.fieldErrors.code, "code_too_large");
});

test("parseBlueprintInput：pics 最多 10 张，只接受上传接口生成的 key 或蓝图已有 key", () => {
  const ten = Array.from({ length: 10 }, (_, i) =>
    `images/blueprint/123e4567-e89b-12d3-a456-42661417400${i}.jpg`
  );
  assert.equal(parseBlueprintInput(validBody({ pics: ten })).ok, true);

  const eleven = [...ten, VALID_UUID_PIC_2];
  const tooMany = parseBlueprintInput(validBody({ pics: eleven }));
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) assert.equal(tooMany.fieldErrors.pics, "pics_too_many");

  for (const bad of [
    "images/avatar/123e4567-e89b-12d3-a456-426614174000.png",
    "images/blueprint/not-a-uuid.png",
    "images/blueprint/123e4567-e89b-12d3-a456-426614174000.webp",
    "../images/blueprint/123e4567-e89b-12d3-a456-426614174000.png",
    "https://example.com/a.png",
  ]) {
    const res = parseBlueprintInput(validBody({ pics: [bad] }));
    assert.equal(res.ok, false, `应拒绝非法图片 key: ${bad}`);
    if (!res.ok) assert.equal(res.fieldErrors.pics, "pic_invalid");
  }

  // 蓝图已保存的历史 key 应被放行
  const legacyKey = "legacy/2023/old-pic.png";
  const withExisting = parseBlueprintInput(
    validBody({ pics: [legacyKey, VALID_UUID_PIC] }),
    { existingPics: [legacyKey] }
  );
  assert.equal(withExisting.ok, true);
});

test("parseBlueprintInput：purpose 拒绝未知值，允许 7 种合法值、null 与缺省", () => {
  for (const p of [
    "production",
    "mall",
    "power",
    "mining",
    "dyson",
    "defense",
    "logistics",
    null,
    undefined,
  ]) {
    const res = parseBlueprintInput(validBody({ purpose: p }));
    assert.equal(res.ok, true, `应接受 purpose=${String(p)}`);
  }

  for (const bad of ["", "factory", "unknown", 123]) {
    const res = parseBlueprintInput(validBody({ purpose: bad }));
    assert.equal(res.ok, false, `应拒绝 purpose=${String(bad)}`);
    if (!res.ok) assert.equal(res.fieldErrors.purpose, "purpose_invalid");
  }
});

test("parseBlueprintInput：traits 只接受系统特点键或省略", () => {
  const ok = parseBlueprintInput(
    validBody({ traits: ["hundai", "heihe", "xianshu", "yita_yiwu"] })
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.value.traits, ["xianshu", "yita_yiwu", "heihe", "hundai"]);
  }

  const omitted = parseBlueprintInput(validBody({ traits: undefined }));
  assert.equal(omitted.ok, true);
  if (omitted.ok) assert.equal(omitted.value.traits, undefined);

  for (const bad of [["unknown"], ["u:custom"], "xianshu"]) {
    const res = parseBlueprintInput(validBody({ traits: bad }));
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.fieldErrors.traits, "traits_invalid");
  }
});

test("parseBlueprintInput：items 拒绝未知物品、未知类型、负数、非有限数、重复项和超过 200 项", () => {
  assert.equal(isKnownItemId(1101), true);
  assert.equal(isKnownItemId(9999999), false);

  // 未知物品
  const unknownItem = parseBlueprintInput(
    validBody({ items: [{ item_id: 9999999, role: "main", rate: 10 }] })
  );
  assert.equal(unknownItem.ok, false);
  if (!unknownItem.ok) assert.equal(unknownItem.fieldErrors.items, "item_unknown");

  // 未知类型
  const unknownRole = parseBlueprintInput(
    validBody({ items: [{ item_id: 1101, role: "output", rate: 10 }] })
  );
  assert.equal(unknownRole.ok, false);
  if (!unknownRole.ok) assert.equal(unknownRole.fieldErrors.items, "item_role_invalid");

  // 负数与非有限数
  for (const badRate of [-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, "10"]) {
    const res = parseBlueprintInput(
      validBody({ items: [{ item_id: 1101, role: "main", rate: badRate }] })
    );
    assert.equal(res.ok, false, `应拒绝 rate=${String(badRate)}`);
    if (!res.ok) assert.equal(res.fieldErrors.items, "item_rate_invalid");
  }

  // 同一物品同一类型重复拒绝；同一物品不同类型允许
  const dup = parseBlueprintInput(
    validBody({
      items: [
        { item_id: 1101, role: "main", rate: 10 },
        { item_id: 1101, role: "main", rate: 20 },
      ],
    })
  );
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.fieldErrors.items, "item_duplicate");

  const diffRoles = parseBlueprintInput(
    validBody({
      items: [
        { item_id: 1101, role: "main", rate: 10 },
        { item_id: 1101, role: "input", rate: 5 },
      ],
    })
  );
  assert.equal(diffRoles.ok, true);

  // 超过 200 项拒绝
  const itemIds = [
    1001, 1002, 1003, 1004, 1005, 1006, 1007, 1011, 1012, 1013,
    1014, 1015, 1016, 1030, 1031, 1101, 1102, 1103, 1104, 1105,
    1106, 1107, 1108, 1109, 1110, 1111, 1112, 1113, 1114, 1115,
    1116, 1117, 1118, 1119, 1120, 1121, 1122, 1123, 1124, 1125,
    1126, 1127, 1128, 1129, 1130, 1131, 1141, 1142, 1143, 1201,
    1202,
  ];
  const roles = ["main", "byproduct", "surplus", "input"] as const;
  const manyItems: Array<{ item_id: number; role: (typeof roles)[number]; rate: number }> = [];
  for (const id of itemIds) {
    for (const role of roles) {
      manyItems.push({ item_id: id, role, rate: 1 });
    }
  }
  assert.equal(parseBlueprintInput(validBody({ items: manyItems.slice(0, 200) })).ok, true);
  const over200 = parseBlueprintInput(validBody({ items: manyItems.slice(0, 201) }));
  assert.equal(over200.ok, false);
  if (!over200.ok) assert.equal(over200.fieldErrors.items, "items_too_many");
});

test("parseBlueprintInput：noLayout 必须为布尔值（可缺省为 false）", () => {
  const omitted = parseBlueprintInput(validBody({ noLayout: undefined }));
  assert.equal(omitted.ok, true);
  if (omitted.ok) {
    assert.equal(omitted.value.noLayout, false);
    assert.equal(omitted.value.noLayoutProvided, false);
  }

  const bad = parseBlueprintInput(validBody({ noLayout: "true" }));
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.fieldErrors.noLayout, "no_layout_invalid");
});

test("toStoredProduct：用户输入为正数，原料落库为负数且 count 四舍五入", () => {
  assert.deepEqual(
    toStoredProduct({ item_id: 1001, role: "input", rate: 120.6 }),
    { item_id: 1001, role: "input", rate: -120.6, count: -121 }
  );
  assert.deepEqual(
    toStoredProduct({ item_id: 1001, role: "input", rate: 0 }),
    { item_id: 1001, role: "input", rate: 0, count: 0 }
  );
  assert.deepEqual(
    toStoredProduct({ item_id: 1101, role: "main", rate: 60.4 }),
    { item_id: 1101, role: "main", rate: 60.4, count: 60 }
  );
  assert.deepEqual(
    toStoredProduct({ item_id: 1121, role: "byproduct", rate: null }),
    { item_id: 1121, role: "byproduct", rate: null, count: 0 }
  );
});

test("sameTraits / sameStoredProducts / extractOutputTagsId 辅助函数行为正确", () => {
  assert.equal(sameTraits(["xianshu", "heihe"], ["heihe", "xianshu"]), true);
  assert.equal(sameTraits(["xianshu"], ["heihe"]), false);

  const a = [
    toStoredProduct({ item_id: 1101, role: "main", rate: 1200 }),
    toStoredProduct({ item_id: 1001, role: "input", rate: 1200 }),
  ];
  const b = [
    detectedItemToStoredProduct({ item_id: 1001, role: "input", rate: -1200 }),
    detectedItemToStoredProduct({ item_id: 1101, role: "main", rate: 1200 }),
  ];
  assert.equal(sameStoredProducts(a, b), true);
  assert.equal(
    sameStoredProducts(a, [{ item_id: 1101, role: null, rate: 1200 }, b[0]]),
    false
  );
  assert.deepEqual(
    extractOutputTagsId([
      { item_id: 1101, role: "main", rate: 10, count: 10 },
      { item_id: 1120, role: "byproduct", rate: 5, count: 5 },
      { item_id: 1102, role: "surplus", rate: 2, count: 2 },
      { item_id: 1001, role: "input", rate: -10, count: -10 },
    ]),
    [1101, 1120]
  );
});

test("parseBlueprintInput：collections 去重且拒绝非法元素，detectedFor 规范化为小写", () => {
  const badCol = parseBlueprintInput(validBody({ collections: [""] }));
  assert.equal(badCol.ok, false);
  if (!badCol.ok) assert.equal(badCol.fieldErrors.collections, "collections_invalid");

  const hash = "A".repeat(64);
  const res = parseBlueprintInput(validBody({ detectedFor: ` ${hash} ` }));
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.value.detectedFor, "a".repeat(64));
});

test("错误码在 zh-CN、en 的 err_code.json 和 app/code/user.ts 中一致", () => {
  const zh = JSON.parse(readFileSync("public/locales/zh-CN/err_code.json", "utf8")) as Record<string, string>;
  const en = JSON.parse(readFileSync("public/locales/en/err_code.json", "utf8")) as Record<string, string>;
  const userTs = readFileSync("app/code/user.ts", "utf8");
  const enumBlock = userTs.match(/export enum ErrBuleprint \{([\s\S]*?)\}/);
  assert.ok(enumBlock, "未找到 ErrBuleprint 枚举");
  const names = enumBlock[1]
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter(Boolean)
    .map((line) => line.replace(/,$/, "").split("=")[0].trim());
  const enumCodeByName = new Map<string, number>();
  names.forEach((name, idx) => enumCodeByName.set(name, 2001 + idx));

  const expectedEnum: Record<string, number> = {
    TitleInvalid: 2002,
    DescriptionInvalid: 2003,
    BlueprintInvalid: 2004,
    PicListInvalid: 2005,
    NotFound: 2006,
    CollectionInvalid: 2007,
    CollectionCountLimit: 2008,
    BlueprintCodeRequired: 2013,
    BlueprintTooLarge: 2014,
    PicKeyInvalid: 2015,
    PurposeInvalid: 2016,
    TraitInvalid: 2017,
    ItemsTooMany: 2018,
    ItemUnknown: 2019,
    ItemRoleInvalid: 2020,
    ItemRateInvalid: 2021,
    ItemDuplicate: 2022,
    ParseServiceUnavailable: 2023,
    ConflictModified: 2024,
    NoLayoutInvalid: 2025,
  };
  for (const [name, code] of Object.entries(expectedEnum)) {
    assert.equal(enumCodeByName.get(name), code, `ErrBuleprint.${name} 编号不匹配`);
  }

  const allCodes = [
    ...Object.values(BLUEPRINT_INPUT_ERR_CODE),
    2004,
    2006,
    2008,
    2023,
    2024,
  ];
  for (const code of allCodes) {
    const key = String(code);
    assert.ok(typeof zh[key] === "string" && zh[key].length > 0, `zh-CN 缺少错误码 ${key}`);
    assert.ok(typeof en[key] === "string" && en[key].length > 0, `en 缺少错误码 ${key}`);
  }
});
