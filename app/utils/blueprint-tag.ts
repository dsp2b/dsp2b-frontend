// 文字标签（tag）：系统标签自动识别 + 用户自建标签，定义存在 tag_def 表。
//
// 系统标签的判据来自对站上全量 2462 张蓝图的实测（Go 解析器全量解析，对比仙术组 40 张 vs
// 对照组 2422 张所有建筑类型的所有参数位）：
//
//   - 一塔一物：结构判据可靠。恰好 1 个物流站/星际站 + 除站以外还有建筑。对照组里
//     「只有一个站」的全是纯物流塔，一分开就干净。
//   - 仙术：关键词 ∪ 堆叠。
//     · 堆叠是真正的结构特征（一之哥指出「仙术可以叠起来」后反编译游戏代码确认）：
//       正常放置一个位置只能一个建筑，只有研究站/储物仓/储液罐/分流器有「垂直建造」
//       科技允许串联（上限 15/8）。蓝图里不可叠的建筑叠 ≥2 层、或传送带同位置同朝向
//       叠 ≥3 层，就是仙术。规则细节见 blueprint-xianshu.ts。
//     · 关键词兜底：矿机/储氢塔/弹射器这类仙术不靠堆叠（改存档参数），结构抓不到，
//       只能看标题/描述有没有「仙术」。排除「无仙术」等否定写法。
//     线上 2462 张实测：堆叠判据命中 227，其中 79% 标题不含「仙术」——全是靠结构多抓出来的。
//
// 关键词判法要排除否定写法：「无仙术」「非仙术」「不用仙术」「无需仙术」是作者在强调不是仙术。
//
//   - 黑盒：结构判据，看 app/utils/blueprint-heihe.ts（原料进、成品出、中间全自产）。
//     一开始也以为只能靠关键词，一之哥指出「黑盒有特征」后按定义重找：封闭性就是它的定义。
//     「原矿化工厂」「初期超市」没叫黑盒但按定义就是，照样命中——作者的叫法不影响结构判断。
//     线上 26 张标题含「黑盒」的命中 17（漏的按定义本就不算），对照 606 张命中的全是真黑盒。

import type { Building } from "~/services/blueprint.server";
import { isHeihe as isHeiheStruct } from "./blueprint-heihe.ts";
import { isXianshuByStack, type StackInfo } from "./blueprint-xianshu.ts";

// icon 是图形标识（不是 emoji），前端按这个选 SVG；落库不存 icon，由 kind/key 推导
export type TagIcon = "xianshu" | "yita_yiwu" | "heihe" | "hundai" | "tag";

export type TagDef = {
  key: string;
  name: string;
  color: string;
  kind: "system" | "user";
  icon: TagIcon;
};

// 系统标签的固定定义。key 不能改（落库值）；name 是 zh-CN 文案；color 用于 tag_def 种子行。
export const SYSTEM_TAGS: Record<string, TagDef> = {
  xianshu: {
    key: "xianshu",
    name: "仙术",
    color: "#722ed1",
    kind: "system",
    icon: "xianshu",
  },
  yita_yiwu: {
    key: "yita_yiwu",
    name: "一塔一物",
    color: "#2f54eb",
    kind: "system",
    icon: "yita_yiwu",
  },
  heihe: {
    key: "heihe",
    name: "黑盒",
    color: "#fa541c",
    kind: "system",
    icon: "heihe",
  },
  hundai: {
    key: "hundai",
    name: "混带",
    color: "#13c2c2",
    kind: "system",
    icon: "hundai",
  },
};

export const SYSTEM_TAG_KEYS = Object.keys(SYSTEM_TAGS);

// 物流运输站 / 星际物流运输站
const STATION_IDS = new Set([2103, 2104]);
// 地基（纯装饰，不算生产建筑）
const FOUNDATION_ID = 1131;

export type SystemTagItem = {
  item_id?: number;
  role?: string | null;
};

export type SystemTagInput = {
  buildings: Pick<Building, "item_id" | "count" | "recipe_ids">[];
  title: string;
  description?: string | null;
  // 解析接口算的堆叠特征（可缺省：老数据没存）
  stack?: StackInfo | null;
  // 解析接口算的物品分类（可缺省：老调用方不传时不判一塔一物）
  items?: readonly SystemTagItem[] | null;
  // Go 解析接口算的混带特征（可缺省）
  mixed_belt?: boolean | null;
};

const XIANSHU_RE = /仙术/;
const XIANSHU_NEG_RE = /(无|非|不|没有|不用|不含|无需)\s*仙术/;


// 仙术 = 关键词 ∪ 堆叠
export const isXianshu = (input: Pick<SystemTagInput, "title" | "description" | "stack">) => {
  const text = `${input.title || ""}\n${input.description || ""}`;
  if (XIANSHU_RE.test(text) && !XIANSHU_NEG_RE.test(text)) return true;
  return isXianshuByStack(input.stack);
};

// 黑盒：原料进、成品出、中间全自产（结构判据，不看标题）。实现见 blueprint-heihe.ts
export const isHeihe = (input: Pick<SystemTagInput, "buildings">) =>
  isHeiheStruct({ buildings: input.buildings });

// 一塔一物：恰好一个站、除站以外还有别的建筑，且恰好有一种主产物。
// 注意 buildings 是解析接口的聚合格式（每种建筑一条，带 count），数个数要累加 count。
// 老调用方未传 items 时不判一塔一物。
export const isYitaYiwu = (input: Pick<SystemTagInput, "buildings" | "items">) => {
  if (!input.items) return false;
  let mainCount = 0;
  for (const item of input.items) {
    if (item.role === "main") {
      mainCount += 1;
    }
  }
  if (mainCount !== 1) return false;

  let stationCount = 0;
  let hasOther = false;
  for (const b of input.buildings) {
    if (STATION_IDS.has(b.item_id)) {
      stationCount += b.count;
    } else if (b.item_id !== FOUNDATION_ID) {
      hasOther = true;
    }
  }
  return stationCount === 1 && hasOther;
};

// 混带：识别结果直接来自 Go 解析接口的 mixed_belt
export const isHundai = (input: Pick<SystemTagInput, "mixed_belt">) =>
  input.mixed_belt === true;

// 推断一张蓝图的全部系统标签 key，按固定顺序返回
export const detectSystemTags = (input: SystemTagInput): string[] => {
  const set = new Set<string>();
  if (isXianshu(input)) set.add("xianshu");
  if (isYitaYiwu(input)) set.add("yita_yiwu");
  if (isHeihe(input)) set.add("heihe");
  if (isHundai(input)) set.add("hundai");
  return SYSTEM_TAG_KEYS.filter((k) => set.has(k));
};

// 用户标签 key：按名字规范化生成（小写、去空白、NFKC），同名同 key 实现重名合并。
// 加 u: 前缀和系统标签隔开，防止用户建一个叫 "xianshu" 的标签撞上系统标签。
export const userTagKey = (name: string) => {
  const norm = (name || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .trim();
  return norm ? "u:" + norm : "";
};

// 用户输入的标签名合法性：1~20 个字符（按 Unicode 码点数），不能全是空白
export const USER_TAG_NAME_MAX = 20;
export const isValidUserTagName = (name: string) => {
  const n = (name || "").trim();
  const len = Array.from(n).length;
  return len >= 1 && len <= USER_TAG_NAME_MAX;
};
