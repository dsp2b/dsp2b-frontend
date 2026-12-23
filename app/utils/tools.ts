export type ToolGroup = "preview" | "calculator";

export interface Tool {
  id: string;
  url: string;
  host: string;
  group: ToolGroup;
  nameKey: string;
  descKey: string;
  featureKeys: string[];
  gameVersion?: string;
  gameVersionKey?: string;
  icon?: string;
}

export const PREVIEW_IMAGE = {
  src: "/images/tools/preview.webp",
  width: 1440,
  height: 900,
};

export const tools: Tool[] = [
  {
    id: "preview",
    url: "https://dsp2b.github.io/dsp_blueprint_editor/",
    host: "dsp2b.github.io",
    group: "preview",
    nameKey: "preview_name",
    descKey: "preview_desc",
    featureKeys: [
      "preview_point_1",
      "preview_point_2",
      "preview_point_3",
    ],
  },
  {
    id: "svlik",
    url: "https://dsq.svlik.com/",
    host: "dsq.svlik.com",
    group: "calculator",
    nameKey: "svlik_name",
    descKey: "svlik_desc",
    featureKeys: ["svlik_point_1"],
    gameVersion: "0.10.35",
    gameVersionKey: "game_version",
    icon: "/images/icons/item_recipe/processor.png",
  },
  {
    id: "dsp_calc",
    url: "https://dsp-calc.pro/",
    host: "dsp-calc.pro",
    group: "calculator",
    nameKey: "dsp_calc_name",
    descKey: "dsp_calc_desc",
    featureKeys: ["dsp_calc_point_1"],
    gameVersion: "0.10.31",
    gameVersionKey: "game_version",
    icon: "/images/icons/item_recipe/quantum-processor.png",
  },
];
