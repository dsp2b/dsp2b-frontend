// 仙术的堆叠判据。规则全部来自反编译游戏代码（0.10.35 Assembly-CSharp.dll）：
//
//   BuildTool_Click.cs:1265  —— 储液罐(isTank)/储物仓(isStorage)/研究站(isLab)/四向分流器(isSplitter)
//                               这四类沿 input 链「垂直串联」，层数上限 = history.storageLevel / labLevel
//   GameHistoryData.cs        —— storageLevel 初始 2、labLevel 初始 3
//   科技表 3701~3706「垂直建造」—— 储物仓 +1/级（6 级 → 8），研究站 +2/级（6 级 → 15）
//   代码常量                  —— 研究站 15、储物仓 8
//
// 其它所有建筑没有任何叠放规则：一个位置（同 area + XY）只能放一个。蓝图里出现 ≥2 层
// 就是仙术（正常游戏放不出来，是用蓝图粘贴绕过碰撞检查的）。
//
// 以下几类**不参与**判定，因为正常蓝图也会叠、数据上分不开：
//   - 传送带/分拣器/地基：带子正常就能立体交叉，同位置叠很多层、带斜角都常见。
//     一之哥说仙术带是「直接往上、不平滑过渡」——数据上体现为同 XY 同 yaw 的带子层间 Z 跳变大
//     （仙术「钛晶石」跳 4.0）,但正常图「1170白糖」也有同 yaw 跳 3.5 的、「最终版」跳 6.5 的
//     （有「垂直建造」科技后正常就能放垂直带）。蓝图里 OutputObj 存的是全局 objId 不是数组索引，
//     没法判断两段带子是不是同一根，所以这个特征没法用。已知漏判：「四合一堆叠」。
//   - 自动集装机(2040)/喷涂机(2313)：附在带子上，带子叠几层它们跟着叠几层。
//     一之哥实测判「最终版」「7500v1.34alpha」等喷涂机叠 3~4 层的为非仙术，而虾米仙术
//     合集里喷涂机叠 3 的也有 25 张——两边都有，不能当证据。
//
// 一之哥人工判定过的样本（2026-12-20，14 张）全部一致：
//   是仙术：金刚石12.6K（位面熔炉7/感应塔3）、火电51MW（火力发电厂4）、虾米合集 40 张
//   不是：  1170白糖slyf、9000能量矩阵（研究站 15 层在科技上限内）、最终版等喷涂机叠 3~4 的、
//          G / A-7 / 14400石墨烯 / 铁供应（无堆叠）
export type StackInfo = {
  per_item?: Record<string, number>;
  belt_same_yaw_max?: number;
};

// 研究站各型号（矩阵研究站 / Mk.II / ...）
const LAB_IDS = new Set([2901, 2902, 2903, 2904]);
// 储物仓 / 储液罐 / 四向分流器
const STORE_IDS = new Set([2101, 2102, 2106, 2020]);
// 不参与堆叠判定的：传送带 / 分拣器 / 地基 / 附在带子上的集装机 / 喷涂机
const EXEMPT_IDS = new Set([2001, 2002, 2003, 2011, 2012, 2013, 2014, 1131, 2040, 2313]);

// 游戏里垂直串联的层数上限（科技满级）
export const LAB_MAX_STACK = 15;
export const STORE_MAX_STACK = 8;

export type XianshuHit = { item_id: number; layers: number; limit: number };

// 返回触发仙术的堆叠项；空数组 = 没有
export const detectStackXianshu = (
  stack: StackInfo | null | undefined
): XianshuHit[] => {
  const hits: XianshuHit[] = [];
  if (!stack) return hits;
  for (const [k, n] of Object.entries(stack.per_item || {})) {
    const id = Number(k);
    if (EXEMPT_IDS.has(id)) continue;
    const limit = LAB_IDS.has(id)
      ? LAB_MAX_STACK
      : STORE_IDS.has(id)
        ? STORE_MAX_STACK
        : 1; // 其它建筑：一个位置只能一个
    if (n > limit) hits.push({ item_id: id, layers: n, limit });
  }
  return hits;
};

export const isXianshuByStack = (stack: StackInfo | null | undefined) =>
  detectStackXianshu(stack).length > 0;
