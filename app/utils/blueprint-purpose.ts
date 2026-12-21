// 蓝图用途识别。权重与阈值在真实蓝图上验证过，按既定规则计算。

export type BlueprintPurpose =
  | "production"
  | "mall"
  | "power"
  | "mining"
  | "dyson"
  | "defense"
  | "logistics";

export type PurposeBuilding = {
  item_id: number;
  count: number;
  recipe_ids?: readonly number[] | null;
};

export type PurposeItem = {
  item_id: number;
  role?: string | null;
  can_build?: boolean | null;
};

export type DetectPurposeInput = {
  buildings?: readonly PurposeBuilding[] | null;
  items?: readonly PurposeItem[] | null;
};

// 无配方机器时的平分顺序：戴森球 > 发电 > 防御 > 采集 > 物流
const PURPOSE_GROUPS: ReadonlyArray<
  readonly [Exclude<BlueprintPurpose, "production" | "mall">, Readonly<Record<number, number>>]
> = [
  ["dyson", { 2311: 1, 2312: 1, 2208: 1 }],
  // 风力涡轮机(2203)和太阳能板(2205)按 1/20 计，蓄电器(2206)按 1/5 计
  [
    "power",
    {
      2210: 1,
      2204: 1,
      2211: 1,
      2213: 1,
      2205: 0.05,
      2203: 0.05,
      2209: 1,
      2206: 0.2,
    },
  ],
  [
    "defense",
    {
      3001: 1,
      3002: 1,
      3003: 1,
      3004: 1,
      3005: 1,
      3006: 1,
      3007: 1,
      3008: 1,
      3009: 1,
      3010: 1,
    },
  ],
  ["mining", { 2301: 1, 2316: 1, 2306: 1, 2307: 1, 2105: 1 }],
  ["logistics", { 2103: 1, 2104: 1, 2101: 1, 2102: 1, 2106: 1, 2107: 1 }],
];

const DEFENSE_WEIGHTS = PURPOSE_GROUPS[2][1];
// 分馏塔没有 recipe_ids，但属于生产设备
const FRACTIONATOR_ID = 2314;
// 无人机与战斗机，在超市判定中视同建筑
const UNIT_IDS = new Set([5001, 5002, 5003, 5101, 5102, 5103, 5111, 5112]);

function scoreGroup(
  buildings: readonly PurposeBuilding[],
  weights: Readonly<Record<number, number>>
): number {
  let score = 0;
  for (const b of buildings) {
    const w = weights[b.item_id];
    if (w !== undefined && b.count > 0) {
      score += b.count * w;
    }
  }
  return score;
}

export function detectPurpose(input: DetectPurposeInput): BlueprintPurpose | null {
  const buildings = input.buildings ?? [];
  let machines = 0;
  for (const b of buildings) {
    if (b.count <= 0) continue;
    if ((b.recipe_ids && b.recipe_ids.length > 0) || b.item_id === FRACTIONATOR_ID) {
      machines += b.count;
    }
  }

  if (machines > 0) {
    const defenseScore = scoreGroup(buildings, DEFENSE_WEIGHTS);
    if (defenseScore >= 50 && defenseScore > machines) {
      return "defense";
    }

    const finished = (input.items ?? []).filter(
      (item) => item.role === "main" || item.role === "byproduct"
    );
    let mallCount = 0;
    for (const item of finished) {
      if (item.can_build === true || UNIT_IDS.has(item.item_id)) {
        mallCount += 1;
      }
    }
    if (mallCount >= 2 && mallCount * 2 >= finished.length) {
      return "mall";
    }
    return "production";
  }

  let bestPurpose: BlueprintPurpose | null = null;
  let bestScore = 0;
  for (const [purpose, weights] of PURPOSE_GROUPS) {
    const score = scoreGroup(buildings, weights);
    if (score > bestScore) {
      bestScore = score;
      bestPurpose = purpose;
    }
  }
  return bestPurpose;
}
