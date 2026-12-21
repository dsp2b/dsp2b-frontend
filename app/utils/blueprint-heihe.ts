// 黑盒识别：原料进、成品出、中间全自产。不依赖标题。
//
// 判据（一之哥定的定义：「原矿化工厂」「中期有塔蓝糖」这种没叫黑盒但结构一样的也算）：
//   蓝图里所有配方的输入，要么是别的配方产出（中间品自产），要么是原料（天然资源 + 社区惯例算原料
//   的一级加工品）。没有任何半成品需要从外面供。且至少有 2 个配方（单配方的是「一塔一物」不是黑盒）。
//
// 原料表 = 不是任何配方产物的天然资源（各种矿、原油、可燃冰、水）+ 惯例一级品
//   {硅石, 硫酸, 氢, 重氢, 有机晶体, 能量碎片, 临界光子}
// ——黑盒作者普遍把这些当原料外供（「稳定重氢供应」），不算破坏「中间全自产」。
//
// 线上 2462 张实测：标题含黑盒的 26 张纯黑盒命中 17（65%，漏的 9 张按定义本就不算黑盒：
// 2 张无配方、7 张外供了高纯硅块/粒子容器等半成品——作者叫错了）；半黑盒 0/17 命中是对的；
// 对照组 606 张命中，抽样全是「原矿箱子」「4500增产剂」「初期超市」这类没叫黑盒的真黑盒。
//
// 和仙术不同：仙术在蓝图数据里没有特征，黑盒有——「封闭性」就是它的定义。
// （import 用相对路径：node --test 原生跑 TS 不解析 ~/ 别名）

// @ts-expect-error -- node 原生跑 TS 需要 with { type: "json" }，vite 构建不需要；两边兼容用断言
import recipeData from "../services/recipeProtoSet.json" with { type: "json" };
// @ts-expect-error -- 同上
import itemData from "../services/itemProtoSet.json" with { type: "json" };

type Proto = { Items?: number[]; Results?: number[] };

const RECIPES: Record<number, Proto> = Object.fromEntries(
  (recipeData.DataArray as any[]).map((r) => [Number(r.ID), r.Proto as Proto])
);
const ITEM_NAMES: Record<number, string> = Object.fromEntries(
  (itemData.DataArray as any[]).map((r) => [Number(r.ID), String(r.Name)])
);

// 不是任何配方产物的物品
const PRODUCED = new Set<number>();
for (const p of Object.values(RECIPES)) {
  for (const x of p.Results || []) PRODUCED.add(Number(x));
}
// 天然资源：不是配方产物且名字带矿/原油/可燃冰/石/结晶/水
const NATURAL = new Set<number>(
  Object.entries(ITEM_NAMES)
    .filter(([id, n]) => !PRODUCED.has(Number(id)) && /矿|原油|可燃冰|石|结晶|水/.test(n))
    .map(([id]) => Number(id))
);
// 社区惯例算原料的一级加工品
const CONVENTION = new Set<number>(
  Object.entries(ITEM_NAMES)
    .filter(([, n]) => ["硅石", "硫酸", "氢", "重氢", "有机晶体", "能量碎片", "临界光子"].includes(n))
    .map(([id]) => Number(id))
);
export const RAW_MATERIALS = new Set([...NATURAL, ...CONVENTION]);

export type HeiheInput = {
  // 聚合后的建筑列表，每种建筑带 count 和该建筑上出现过的配方 id 集合（可选）
  buildings: { item_id: number; count: number; recipe_ids?: number[] }[];
};

// 返回 (配方数, 外供的半成品 id 列表, 成品 id 列表)
export const analyzeClosure = (input: HeiheInput) => {
  const rids = new Set<number>();
  for (const b of input.buildings) for (const r of b.recipe_ids || []) rids.add(Number(r));
  const ins = new Set<number>();
  const outs = new Set<number>();
  for (const rid of rids) {
    const p = RECIPES[rid];
    if (!p) continue;
    for (const x of p.Items || []) ins.add(Number(x));
    for (const x of p.Results || []) outs.add(Number(x));
  }
  const external = [...ins].filter((i) => !outs.has(i) && !RAW_MATERIALS.has(i));
  const finals = [...outs].filter((o) => !ins.has(o));
  return { recipes: rids.size, external, finals };
};

// 黑盒：配方 ≥2 ∧ 无外供半成品 ∧ 有成品
export const isHeihe = (input: HeiheInput) => {
  const { recipes, external, finals } = analyzeClosure(input);
  return recipes >= 2 && external.length === 0 && finals.length > 0;
};

// 给回填脚本/调试用：原料表
export const rawMaterialNames = () => [...RAW_MATERIALS].map((i) => ITEM_NAMES[i] || String(i));
