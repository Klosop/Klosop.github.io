// Material IDs, tool definitions, and textured per-variant ABGR colors (little-endian Uint32).

export const MAT = {
  EMPTY: 0,
  STONE: 1,
  WOOD: 2,
  METAL: 3,
  ICE: 4,
  GRASS: 5,
  SAND: 6,
  WET_SAND: 7,
  ASH: 8,
  WATER: 9,
  FIRE: 10,
  EMBER: 11,
  SMOKE: 12,
  STEAM: 13,
  SPARK: 14,
  SEED: 15,
  LAVA: 16,
  GROUNDS: 17,
  SPENT_GROUNDS: 18,
  FILTER: 19,
  COFFEE: 20,
  MILK: 21,
  LATTE: 22,
} as const;

export type MaterialId = (typeof MAT)[keyof typeof MAT];

export type ToolId =
  | 'sand'
  | 'water'
  | 'fire'
  | 'lightning'
  | 'wood'
  | 'metal'
  | 'ice'
  | 'seed'
  | 'eraser'
  | 'grounds'
  | 'filter'
  | 'hot_water'
  | 'milk';

export interface ToolDef {
  id: ToolId;
  key: string;
  label: string;
  swatch: string;
  material: MaterialId;
  group: 'core' | 'brew';
  hint: string;
}

export const TOOLS: readonly ToolDef[] = [
  { id: 'sand',      key: '1', label: 'SAND',  swatch: '#d6a85a', material: MAT.SAND,    group: 'core', hint: 'SAND — piles up, sinks & clumps in water' },
  { id: 'water',     key: '2', label: 'WATER', swatch: '#3588e8', material: MAT.WATER,   group: 'core', hint: 'WATER — flows, douses fire to steam, conducts bolts' },
  { id: 'fire',      key: '3', label: 'FIRE',  swatch: '#ff5a1f', material: MAT.FIRE,    group: 'core', hint: 'FIRE — burns wood & grass, melts ice, heats water' },
  { id: 'lightning', key: '4', label: 'BOLT',  swatch: '#7ef6ff', material: MAT.SPARK,   group: 'core', hint: 'BOLT — arcs through metal and water, sparks wood' },
  { id: 'wood',      key: '5', label: 'WOOD',  swatch: '#9c683d', material: MAT.WOOD,    group: 'core', hint: 'WOOD — solid fuel; burns to ember, smoke & ash' },
  { id: 'metal',     key: '6', label: 'METAL', swatch: '#8a95a3', material: MAT.METAL,   group: 'core', hint: 'METAL — fireproof; conducts heat and lightning' },
  { id: 'ice',       key: '7', label: 'ICE',   swatch: '#9adbf7', material: MAT.ICE,     group: 'core', hint: 'ICE — solid frost; melts to water near heat' },
  { id: 'seed',      key: '8', label: 'SEED',  swatch: '#59d68a', material: MAT.SEED,    group: 'core', hint: 'SEED — grows grass upward on wet sand or grounds' },
  { id: 'eraser',    key: '9', label: 'ERASE', swatch: '#6d665d', material: MAT.EMPTY,   group: 'core', hint: 'ERASE — clears cells (logo regrows organically)' },
  // Brew group
  { id: 'grounds',   key: '0', label: 'GRND',  swatch: '#5c361e', material: MAT.GROUNDS, group: 'brew', hint: 'GROUNDS — brew with hot water through a filter' },
  { id: 'filter',    key: 'Q', label: 'FLTR',  swatch: '#ded7c8', material: MAT.FILTER,  group: 'brew', hint: 'FILTER — blocks powders, lets coffee drip through' },
  { id: 'hot_water', key: 'W', label: 'H2O°',  swatch: '#6ec4ff', material: MAT.WATER,   group: 'brew', hint: 'HOT WATER — extracts grounds fast & steams' },
  { id: 'milk',      key: 'E', label: 'MILK',  swatch: '#f2ece0', material: MAT.MILK,    group: 'brew', hint: 'MILK — blends with brewed coffee into latte' },
] as const;

export const BRUSH_SIZES = [1, 2, 4, 7, 11, 16] as const;

export const TOOL_BY_ID: Record<string, ToolDef> = Object.fromEntries(
  TOOLS.map((t) => [t.id, t])
);

// Pack RGBA into little-endian Uint32 (0xAABBGGRR) for direct ImageData writes.
export function packRGBA(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

// Default background tone (--bg #0e0d0c); overridden dynamically from CSS --bg
export const BG_COLOR = packRGBA(14, 13, 12, 255);
export const BG_DOT_COLOR = packRGBA(26, 24, 22, 255);

// 8 subtle variants per static/powder/liquid material for rich surface texture
export const MATERIAL_PALETTES: Record<number, Uint32Array> = {
  [MAT.STONE]: new Uint32Array([
    packRGBA(44, 41, 38),
    packRGBA(50, 46, 43),
    packRGBA(39, 36, 34),
    packRGBA(55, 51, 47),
    packRGBA(46, 43, 40),
    packRGBA(42, 39, 36),
    packRGBA(52, 48, 44),
    packRGBA(48, 44, 41),
  ]),
  [MAT.WOOD]: new Uint32Array([
    packRGBA(148, 96, 54),
    packRGBA(162, 108, 62),
    packRGBA(134, 86, 48),
    packRGBA(156, 102, 58),
    packRGBA(142, 91, 51),
    packRGBA(168, 114, 66),
    packRGBA(128, 81, 45),
    packRGBA(152, 99, 56),
  ]),
  [MAT.METAL]: new Uint32Array([
    packRGBA(126, 136, 148),
    packRGBA(140, 150, 162),
    packRGBA(112, 122, 134),
    packRGBA(152, 162, 174),
    packRGBA(120, 130, 142),
    packRGBA(134, 144, 156),
    packRGBA(106, 116, 128),
    packRGBA(146, 156, 168),
  ]),
  [MAT.ICE]: new Uint32Array([
    packRGBA(142, 212, 242),
    packRGBA(168, 226, 250),
    packRGBA(124, 198, 234),
    packRGBA(190, 238, 255),
    packRGBA(136, 206, 238),
    packRGBA(156, 220, 246),
    packRGBA(118, 190, 226),
    packRGBA(178, 232, 252),
  ]),
  [MAT.GRASS]: new Uint32Array([
    packRGBA(68, 188, 106),
    packRGBA(89, 214, 138),
    packRGBA(52, 164, 88),
    packRGBA(78, 202, 120),
    packRGBA(60, 176, 98),
    packRGBA(96, 222, 144),
    packRGBA(46, 150, 80),
    packRGBA(72, 194, 114),
  ]),
  [MAT.SAND]: new Uint32Array([
    packRGBA(218, 174, 98),
    packRGBA(230, 186, 110),
    packRGBA(204, 160, 86),
    packRGBA(224, 180, 104),
    packRGBA(210, 166, 92),
    packRGBA(236, 194, 118),
    packRGBA(198, 154, 82),
    packRGBA(214, 170, 96),
  ]),
  [MAT.WET_SAND]: new Uint32Array([
    packRGBA(132, 98, 52),
    packRGBA(142, 106, 58),
    packRGBA(120, 88, 46),
    packRGBA(138, 102, 55),
    packRGBA(126, 92, 49),
    packRGBA(146, 110, 60),
    packRGBA(116, 84, 44),
    packRGBA(134, 100, 53),
  ]),
  [MAT.ASH]: new Uint32Array([
    packRGBA(96, 92, 88),
    packRGBA(112, 108, 104),
    packRGBA(82, 79, 76),
    packRGBA(104, 100, 96),
    packRGBA(90, 86, 82),
    packRGBA(118, 114, 110),
    packRGBA(76, 73, 70),
    packRGBA(100, 96, 92),
  ]),
  [MAT.WATER]: new Uint32Array([
    packRGBA(38, 122, 218),
    packRGBA(48, 136, 232),
    packRGBA(32, 112, 204),
    packRGBA(56, 148, 240),
    packRGBA(42, 128, 224),
    packRGBA(36, 118, 212),
    packRGBA(52, 142, 236),
    packRGBA(44, 132, 228),
  ]),
  [MAT.SEED]: new Uint32Array([
    packRGBA(142, 224, 112),
    packRGBA(168, 236, 128),
    packRGBA(124, 206, 96),
    packRGBA(156, 230, 120),
    packRGBA(134, 214, 104),
    packRGBA(174, 240, 134),
    packRGBA(118, 198, 90),
    packRGBA(148, 226, 116),
  ]),
  [MAT.LAVA]: new Uint32Array([
    packRGBA(255, 86, 22),
    packRGBA(255, 118, 30),
    packRGBA(232, 62, 16),
    packRGBA(255, 148, 42),
    packRGBA(246, 74, 18),
    packRGBA(255, 104, 26),
    packRGBA(220, 52, 14),
    packRGBA(255, 132, 36),
  ]),
  [MAT.GROUNDS]: new Uint32Array([
    packRGBA(74, 42, 22),
    packRGBA(88, 52, 28),
    packRGBA(62, 34, 18),
    packRGBA(96, 58, 32),
    packRGBA(68, 38, 20),
    packRGBA(82, 48, 26),
    packRGBA(56, 30, 16),
    packRGBA(90, 54, 30),
  ]),
  [MAT.SPENT_GROUNDS]: new Uint32Array([
    packRGBA(104, 86, 72),
    packRGBA(114, 96, 82),
    packRGBA(94, 78, 66),
    packRGBA(120, 102, 88),
    packRGBA(99, 82, 69),
    packRGBA(110, 92, 78),
    packRGBA(88, 74, 62),
    packRGBA(116, 98, 84),
  ]),
  [MAT.FILTER]: new Uint32Array([
    packRGBA(224, 217, 202),
    packRGBA(232, 226, 212),
    packRGBA(214, 206, 192),
    packRGBA(228, 221, 207),
    packRGBA(218, 211, 196),
    packRGBA(236, 230, 216),
    packRGBA(210, 202, 188),
    packRGBA(222, 215, 200),
  ]),
  [MAT.MILK]: new Uint32Array([
    packRGBA(242, 236, 224),
    packRGBA(248, 243, 232),
    packRGBA(236, 229, 216),
    packRGBA(245, 240, 228),
    packRGBA(240, 234, 221),
    packRGBA(250, 246, 236),
    packRGBA(233, 226, 212),
    packRGBA(244, 238, 226),
  ]),
};

// Hot water shimmer palette (slightly lighter/brighter than cold water)
export const HOT_WATER_PALETTE = new Uint32Array([
  packRGBA(84, 174, 246),
  packRGBA(102, 188, 252),
  packRGBA(74, 164, 238),
  packRGBA(118, 200, 255),
  packRGBA(92, 180, 248),
  packRGBA(80, 170, 242),
  packRGBA(108, 194, 254),
  packRGBA(96, 184, 250),
]);

// Coffee extraction ramp: index 0 = tea-light, 1 = amber pour-over, 2 = rich mahogany, 3 = espresso-dark
export const COFFEE_RAMP = new Uint32Array([
  packRGBA(182, 124, 62), // tea-light
  packRGBA(144, 82, 34),  // medium pour-over
  packRGBA(98, 48, 18),   // rich dark roast
  packRGBA(58, 26, 11),   // espresso-dark
]);

// Latte ramp (coffee + milk): lighter caramel to rich cortado
export const LATTE_RAMP = new Uint32Array([
  packRGBA(224, 202, 174),
  packRGBA(202, 166, 128),
  packRGBA(174, 130, 88),
  packRGBA(146, 98, 60),
]);

export const FIRE_RAMP = new Uint32Array([
  packRGBA(168, 34, 14),   // dying red
  packRGBA(224, 58, 20),   // deep orange
  packRGBA(255, 90, 31),   // --signal orange
  packRGBA(255, 142, 34),  // warm amber
  packRGBA(255, 196, 52),  // bright yellow
  packRGBA(255, 242, 168), // white-hot core
]);

export const EMBER_RAMP = new Uint32Array([
  packRGBA(110, 36, 20),
  packRGBA(172, 54, 20),
  packRGBA(232, 82, 24),
  packRGBA(255, 128, 34),
  packRGBA(255, 178, 58),
]);

export const SMOKE_RAMP = new Uint32Array([
  packRGBA(26, 24, 22),
  packRGBA(40, 37, 35),
  packRGBA(56, 53, 50),
  packRGBA(72, 69, 65),
]);

export const STEAM_RAMP = new Uint32Array([
  packRGBA(68, 76, 84),
  packRGBA(104, 116, 126),
  packRGBA(146, 160, 172),
  packRGBA(186, 200, 212),
]);

export const SPARK_CORE = packRGBA(240, 255, 255);
export const SPARK_CYAN = packRGBA(110, 244, 255);
export const SPARK_HALO = packRGBA(42, 134, 168);
export const METAL_CHARGED = packRGBA(190, 250, 255);
export const WATER_CHARGED = packRGBA(136, 242, 255);
export const REGROW_FLASH = packRGBA(255, 214, 148);
