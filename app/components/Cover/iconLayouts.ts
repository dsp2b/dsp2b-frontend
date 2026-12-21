export type IconSlotIndex = 0 | 1 | 2 | 3 | 4 | 5;

export interface IconSlotSpec {
  slot: IconSlotIndex;
  // 占画布宽度的百分比
  width: number;
  // 居中定位（百分比），设置后配合 translate(-50%, -50%)
  centerX?: number;
  centerY?: number;
  // 贴边定位（百分比），直接对应 CSS left/right/top/bottom
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

// 对应游戏内蓝图图标的 15 种排布（Layout 10..51），保持与旧 GameIcon 一致的几何位置
const LAYOUT_32: readonly IconSlotSpec[] = [
  { slot: 0, width: 60, centerX: 50, centerY: 50 },
  { slot: 1, width: 25, left: 20, top: 10 },
  { slot: 2, width: 25, right: 20, bottom: 10 },
];

export const ICON_LAYOUTS: Readonly<Record<number, readonly IconSlotSpec[]>> = {
  10: [{ slot: 0, width: 60, centerX: 50, centerY: 50 }],
  11: [{ slot: 0, width: 30, centerX: 50, centerY: 50 }],
  20: [
    { slot: 0, width: 40, centerX: 30, centerY: 50 },
    { slot: 1, width: 40, centerX: 70, centerY: 50 },
  ],
  21: [
    { slot: 0, width: 60, centerX: 50, centerY: 50 },
    { slot: 1, width: 25, right: 20, bottom: 10 },
  ],
  22: [
    { slot: 0, width: 60, centerX: 50, centerY: 50 },
    { slot: 1, width: 25, right: 20, top: 10 },
  ],
  23: [
    { slot: 0, width: 60, centerX: 50, centerY: 50 },
    { slot: 1, width: 25, left: 20, top: 10 },
  ],
  24: [
    { slot: 0, width: 60, centerX: 50, centerY: 50 },
    { slot: 1, width: 25, left: 20, bottom: 10 },
  ],
  30: [
    { slot: 0, width: 35, centerX: 50, centerY: 25 },
    { slot: 1, width: 35, centerX: 32.5, centerY: 75 },
    { slot: 2, width: 35, centerX: 67.5, centerY: 75 },
  ],
  31: [
    { slot: 1, width: 35, centerX: 32.5, centerY: 25 },
    { slot: 2, width: 35, centerX: 67.5, centerY: 25 },
    { slot: 0, width: 35, centerX: 50, centerY: 75 },
  ],
  32: LAYOUT_32,
  33: LAYOUT_32,
  40: [
    { slot: 0, width: 35, centerX: 32.5, centerY: 25 },
    { slot: 1, width: 35, centerX: 67.5, centerY: 25 },
    { slot: 2, width: 35, centerX: 32.5, centerY: 75 },
    { slot: 3, width: 35, centerX: 67.5, centerY: 75 },
  ],
  41: [
    { slot: 0, width: 35, centerX: 32.5, centerY: 50 },
    { slot: 1, width: 35, centerX: 67.5, centerY: 50 },
    { slot: 2, width: 35, centerX: 50, centerY: 22 },
    { slot: 3, width: 35, centerX: 50, centerY: 78 },
  ],
  50: [
    { slot: 0, width: 35, centerX: 32.5, centerY: 25 },
    { slot: 1, width: 35, centerX: 67.5, centerY: 25 },
    { slot: 2, width: 35, centerX: 32.5, centerY: 75 },
    { slot: 3, width: 35, centerX: 67.5, centerY: 75 },
    { slot: 4, width: 35, centerX: 50, centerY: 50 },
  ],
  51: [
    { slot: 0, width: 35, centerX: 36.5, centerY: 75 },
    { slot: 1, width: 35, centerX: 63.5, centerY: 75 },
    { slot: 2, width: 35, centerX: 32.5, centerY: 45 },
    { slot: 3, width: 35, centerX: 67.5, centerY: 45 },
    { slot: 4, width: 35, centerX: 50, top: 0 },
  ],
};
