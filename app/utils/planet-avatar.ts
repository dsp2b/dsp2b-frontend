// 自动头像（行星）的图形参数，由用户 ID 决定，同一 ID 在任何环境都相同。
// 算法移植自 mockups/app.js 的 av()，所有右移必须是无符号 >>>。

const HUE = [
  ["#E3A263", "#B9703A", "#F3CB98"],
  ["#51A896", "#2F776A", "#93D6C8"],
  ["#61A5D7", "#36709F", "#A9D3F0"],
  ["#B58AD9", "#7C54A3", "#DDC3F2"],
  ["#D9716B", "#9C423E", "#F2ABA6"],
  ["#8FB35A", "#5F7F31", "#C5DD9C"],
  ["#D8C15A", "#A08A2B", "#F1E3A0"],
  ["#93A8C0", "#5F748C", "#CBD8E6"],
] as const;

const BACKGROUNDS = ["#13233A", "#1B2A4A", "#23243F", "#122F38"] as const;

export type PlanetAvatar = {
  hash: number;
  palette: number;
  colors: readonly [string, string, string];
  texture: number;
  rotate: number;
  ring: boolean;
  background: string;
  clipRadius: number;
  y: number;
};

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}

export function planetAvatar(id: string): PlanetAvatar {
  const h = hash(id);
  const palette = h % 8;
  const ring = (h >>> 11) % 3 > 0;
  return {
    hash: h,
    palette,
    colors: HUE[palette],
    texture: (h >>> 3) % 4,
    rotate: ((h >>> 5) % 60) - 30,
    ring,
    background: BACKGROUNDS[(h >>> 13) % 4],
    clipRadius: ring ? 25 : 30,
    y: (h >>> 15) % 9,
  };
}
