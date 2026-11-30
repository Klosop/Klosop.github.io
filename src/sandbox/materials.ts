// Material IDs, tabbed tool definitions, and textured per-variant ABGR colors (little-endian Uint32).

export const MAT = {
  EMPTY: 0,
  STONE: 1,         // breakable into RUBBLE by explosions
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
  BEDROCK: 23,      // indestructible chamber floor
  DIRT: 24,         // steep-piling soil; water -> MUD; great for grass
  MUD: 25,          // dark heavy slow-flowing mud; dries to DIRT near fire
  RUBBLE: 26,       // coarse powder from blasted STONE
  GLASS: 27,        // translucent fulgurite from lightning/extreme heat on sand
  OIL: 28,          // flammable liquid lighter than water (floats)
  GUNPOWDER: 29,    // fast-burning explosive powder chain
  FUSE: 30,         // slow steady-burning cord
  TNT: 31,          // red static block; sizzles then explodes
  C4: 32,           // off-white putty; burns slowly on fire, detonates ONLY on spark/lightning/shock
  NITRO: 33,        // volatile yellow liquid; detonates on fast impact, heat, or shock
  BONE: 34,         // tiny off-white bone pixel dropped on creature death
} as const;

export type MaterialId = (typeof MAT)[keyof typeof MAT];

export type ToolGroup = 'elements' | 'boom' | 'brew' | 'life';

export type ToolId =
  | 'sand'
  | 'water'
  | 'dirt'
  | 'stone'
  | 'wood'
  | 'metal'
  | 'ice'
  | 'oil'
  | 'seed'
  | 'eraser'
  | 'fire'
  | 'lightning'
  | 'spark'
  | 'gunpowder'
  | 'fuse'
  | 'tnt'
  | 'c4'
  | 'nitro'
  | 'grounds'
  | 'filter'
  | 'hot_water'
  | 'milk'
  | 'caveman'
  | 'rabbit'
  | 'bird'
  | 'fish';

export interface ToolDef {
  id: ToolId;
  key: string;
  label: string;
  swatch: string;
  material: MaterialId;
  group: ToolGroup;
  hint: string;
}

export const TOOL_GROUPS: readonly { id: ToolGroup; label: string }[] = [
  { id: 'elements', label: 'ELEMENTS' },
  { id: 'boom',     label: 'BOOM' },
  { id: 'brew',     label: 'BREW' },
  { id: 'life',     label: 'LIFE' },
] as const;

export const TOOLS: readonly ToolDef[] = [
  // ELEMENTS
  { id: 'sand',      key: '1', label: 'SAND',  swatch: '#d6a85a', material: MAT.SAND,      group: 'elements', hint: 'SAND — piles up, clumps in water, fuses to glass on lightning' },
  { id: 'water',     key: '2', label: 'WATER', swatch: '#3588e8', material: MAT.WATER,     group: 'elements', hint: 'WATER — flows, douses fire to steam, turns dirt to mud' },
  { id: 'dirt',      key: '3', label: 'DIRT',  swatch: '#8b5e3c', material: MAT.DIRT,      group: 'elements', hint: 'DIRT — piles steep, turns to mud in water, grows lush grass' },
  { id: 'stone',     key: '4', label: 'STONE', swatch: '#76726c', material: MAT.STONE,     group: 'elements', hint: 'STONE — heavy solid wall; blasts shatter it into rubble' },
  { id: 'wood',      key: '5', label: 'WOOD',  swatch: '#9c683d', material: MAT.WOOD,      group: 'elements', hint: 'WOOD — solid fuel; burns to ember, smoke & ash' },
  { id: 'metal',     key: '6', label: 'METAL', swatch: '#8a95a3', material: MAT.METAL,     group: 'elements', hint: 'METAL — fireproof wire; conducts sparks, bolts & heat' },
  { id: 'ice',       key: '7', label: 'ICE',   swatch: '#9adbf7', material: MAT.ICE,       group: 'elements', hint: 'ICE — solid frost; melts to water near fire or heat' },
  { id: 'oil',       key: '8', label: 'OIL',   swatch: '#4a3d2e', material: MAT.OIL,       group: 'elements', hint: 'OIL — floats on water, burns hot with black smoke' },
  { id: 'seed',      key: '9', label: 'SEED',  swatch: '#59d68a', material: MAT.SEED,      group: 'elements', hint: 'SEED — grows tall grass on wet dirt, mud, or sand' },
  { id: 'eraser',    key: '0', label: 'ERASE', swatch: '#6d665d', material: MAT.EMPTY,     group: 'elements', hint: 'ERASE — clears cells (KLOSOP logo regrows in hero)' },

  // BOOM
  { id: 'fire',      key: '1', label: 'FIRE',  swatch: '#ff5a1f', material: MAT.FIRE,      group: 'boom',     hint: 'FIRE — ignites wood, oil, fuse, powder & TNT (not C4)' },
  { id: 'lightning', key: '2', label: 'BOLT',  swatch: '#7ef6ff', material: MAT.SPARK,     group: 'boom',     hint: 'BOLT — thunderstrike from top; fuses sand to glass & detonates C4' },
  { id: 'spark',     key: '3', label: 'SPARK', swatch: '#4de4ff', material: MAT.SPARK,     group: 'boom',     hint: 'SPARK — electric pulse; runs along metal wires to detonate C4' },
  { id: 'gunpowder', key: '4', label: 'PWDR',  swatch: '#4c4c52', material: MAT.GUNPOWDER, group: 'boom',     hint: 'GUNPOWDER — piles & chain-burns fast with pops' },
  { id: 'fuse',      key: '5', label: 'FUSE',  swatch: '#c48f5a', material: MAT.FUSE,      group: 'boom',     hint: 'FUSE — static cord; burns slowly and steadily to ignite payloads' },
  { id: 'tnt',       key: '6', label: 'TNT',   swatch: '#d63322', material: MAT.TNT,       group: 'boom',     hint: 'TNT — sizzles from fire, sparks, or shock, then explodes' },
  { id: 'c4',        key: '7', label: 'C4',    swatch: '#dfd9cc', material: MAT.C4,        group: 'boom',     hint: 'C4 — burns slowly on fire; detonates ONLY on spark/bolt/shock' },
  { id: 'nitro',     key: '8', label: 'NITRO', swatch: '#ebd852', material: MAT.NITRO,     group: 'boom',     hint: 'NITRO — volatile liquid; detonates on hard impact, heat, or shock' },

  // BREW
  { id: 'grounds',   key: '1', label: 'GRND',  swatch: '#5c361e', material: MAT.GROUNDS,   group: 'brew',     hint: 'GROUNDS — brew with hot water through a paper filter' },
  { id: 'filter',    key: '2', label: 'FLTR',  swatch: '#ded7c8', material: MAT.FILTER,    group: 'brew',     hint: 'FILTER — holds powders while coffee drips slowly through' },
  { id: 'hot_water', key: '3', label: 'H2O°',  swatch: '#6ec4ff', material: MAT.WATER,     group: 'brew',     hint: 'HOT WATER — extracts grounds 4x faster & emits steam wisps' },
  { id: 'milk',      key: '4', label: 'MILK',  swatch: '#f2ece0', material: MAT.MILK,      group: 'brew',     hint: 'MILK — blends with brewed coffee into warm latte tones' },

  // LIFE
  { id: 'caveman',   key: '1', label: 'CAVE',  swatch: '#e6b892', material: MAT.EMPTY,     group: 'life',     hint: 'CAVEMAN — wanders, hunts rabbits, warms by fire, carries torches' },
  { id: 'rabbit',    key: '2', label: 'BUNNY', swatch: '#f0ebe1', material: MAT.EMPTY,     group: 'life',     hint: 'RABBIT — hops, eats grass, breeds when fed, flees fire & cavemen' },
  { id: 'bird',      key: '3', label: 'BIRD',  swatch: '#5ec2ff', material: MAT.EMPTY,     group: 'life',     hint: 'BIRD — flocks with boids, perches on structures, scatters at blasts' },
  { id: 'fish',      key: '4', label: 'FISH',  swatch: '#ff8c42', material: MAT.EMPTY,     group: 'life',     hint: 'FISH — swims in water; dies out of water, in hot or electrified ponds' },
] as const;

export const BRUSH_SIZES = [1, 2, 4, 7, 11, 16] as const;

export const TOOL_BY_ID: Record<string, ToolDef> = Object.fromEntries(
  TOOLS.map((t) => [t.id, t])
);

export function packRGBA(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

export const BG_COLOR = packRGBA(14, 13, 12, 255);
export const BG_DOT_COLOR = packRGBA(26, 24, 22, 255);

export const MATERIAL_PALETTES: Record<number, Uint32Array> = {
  [MAT.BEDROCK]: new Uint32Array([
    packRGBA(36, 33, 31), packRGBA(42, 38, 36), packRGBA(32, 29, 27), packRGBA(46, 42, 39),
    packRGBA(38, 35, 33), packRGBA(34, 31, 29), packRGBA(44, 40, 37), packRGBA(40, 36, 34),
  ]),
  [MAT.STONE]: new Uint32Array([
    packRGBA(104, 100, 95), packRGBA(116, 112, 106), packRGBA(94, 90, 86), packRGBA(124, 120, 114),
    packRGBA(108, 104, 98), packRGBA(98, 94, 90), packRGBA(120, 116, 110), packRGBA(112, 108, 102),
  ]),
  [MAT.RUBBLE]: new Uint32Array([
    packRGBA(118, 114, 108), packRGBA(92, 88, 84), packRGBA(134, 129, 122), packRGBA(102, 98, 94),
    packRGBA(126, 122, 116), packRGBA(86, 82, 78), packRGBA(140, 135, 128), packRGBA(110, 106, 100),
  ]),
  [MAT.WOOD]: new Uint32Array([
    packRGBA(148, 96, 54), packRGBA(162, 108, 62), packRGBA(134, 86, 48), packRGBA(156, 102, 58),
    packRGBA(142, 91, 51), packRGBA(168, 114, 66), packRGBA(128, 81, 45), packRGBA(152, 99, 56),
  ]),
  [MAT.METAL]: new Uint32Array([
    packRGBA(126, 136, 148), packRGBA(140, 150, 162), packRGBA(112, 122, 134), packRGBA(152, 162, 174),
    packRGBA(120, 130, 142), packRGBA(134, 144, 156), packRGBA(106, 116, 128), packRGBA(146, 156, 168),
  ]),
  [MAT.ICE]: new Uint32Array([
    packRGBA(142, 212, 242), packRGBA(168, 226, 250), packRGBA(124, 198, 234), packRGBA(190, 238, 255),
    packRGBA(136, 206, 238), packRGBA(156, 220, 246), packRGBA(118, 190, 226), packRGBA(178, 232, 252),
  ]),
  [MAT.GLASS]: new Uint32Array([
    packRGBA(176, 222, 228), packRGBA(202, 238, 242), packRGBA(154, 204, 212), packRGBA(220, 248, 250),
    packRGBA(168, 216, 222), packRGBA(192, 232, 236), packRGBA(144, 196, 204), packRGBA(212, 244, 246),
  ]),
  [MAT.GRASS]: new Uint32Array([
    packRGBA(68, 188, 106), packRGBA(89, 214, 138), packRGBA(52, 164, 88), packRGBA(78, 202, 120),
    packRGBA(60, 176, 98), packRGBA(96, 222, 144), packRGBA(46, 150, 80), packRGBA(72, 194, 114),
  ]),
  [MAT.SAND]: new Uint32Array([
    packRGBA(218, 174, 98), packRGBA(230, 186, 110), packRGBA(204, 160, 86), packRGBA(224, 180, 104),
    packRGBA(210, 166, 92), packRGBA(236, 194, 118), packRGBA(198, 154, 82), packRGBA(214, 170, 96),
  ]),
  [MAT.WET_SAND]: new Uint32Array([
    packRGBA(132, 98, 52), packRGBA(142, 106, 58), packRGBA(120, 88, 46), packRGBA(138, 102, 55),
    packRGBA(126, 92, 49), packRGBA(146, 110, 60), packRGBA(116, 84, 44), packRGBA(134, 100, 53),
  ]),
  [MAT.DIRT]: new Uint32Array([
    packRGBA(126, 84, 52), packRGBA(140, 94, 60), packRGBA(112, 74, 46), packRGBA(134, 90, 56),
    packRGBA(120, 80, 49), packRGBA(146, 100, 64), packRGBA(106, 68, 42), packRGBA(130, 86, 54),
  ]),
  [MAT.MUD]: new Uint32Array([
    packRGBA(72, 48, 30), packRGBA(82, 56, 36), packRGBA(64, 42, 26), packRGBA(78, 52, 33),
    packRGBA(68, 45, 28), packRGBA(86, 58, 38), packRGBA(58, 38, 24), packRGBA(74, 50, 31),
  ]),
  [MAT.ASH]: new Uint32Array([
    packRGBA(96, 92, 88), packRGBA(112, 108, 104), packRGBA(82, 79, 76), packRGBA(104, 100, 96),
    packRGBA(90, 86, 82), packRGBA(118, 114, 110), packRGBA(76, 73, 70), packRGBA(100, 96, 92),
  ]),
  [MAT.WATER]: new Uint32Array([
    packRGBA(38, 122, 218), packRGBA(48, 136, 232), packRGBA(32, 112, 204), packRGBA(56, 148, 240),
    packRGBA(42, 128, 224), packRGBA(36, 118, 212), packRGBA(52, 142, 236), packRGBA(44, 132, 228),
  ]),
  [MAT.OIL]: new Uint32Array([
    packRGBA(48, 40, 32), packRGBA(58, 48, 38), packRGBA(42, 35, 28), packRGBA(66, 54, 44),
    packRGBA(52, 44, 36), packRGBA(46, 38, 34), packRGBA(62, 50, 42), packRGBA(54, 46, 38),
  ]),
  [MAT.SEED]: new Uint32Array([
    packRGBA(142, 224, 112), packRGBA(168, 236, 128), packRGBA(124, 206, 96), packRGBA(156, 230, 120),
    packRGBA(134, 214, 104), packRGBA(174, 240, 134), packRGBA(118, 198, 90), packRGBA(148, 226, 116),
  ]),
  [MAT.LAVA]: new Uint32Array([
    packRGBA(255, 86, 22), packRGBA(255, 118, 30), packRGBA(232, 62, 16), packRGBA(255, 148, 42),
    packRGBA(246, 74, 18), packRGBA(255, 104, 26), packRGBA(220, 52, 14), packRGBA(255, 132, 36),
  ]),
  [MAT.GROUNDS]: new Uint32Array([
    packRGBA(74, 42, 22), packRGBA(88, 52, 28), packRGBA(62, 34, 18), packRGBA(96, 58, 32),
    packRGBA(68, 38, 20), packRGBA(82, 48, 26), packRGBA(56, 30, 16), packRGBA(90, 54, 30),
  ]),
  [MAT.SPENT_GROUNDS]: new Uint32Array([
    packRGBA(104, 86, 72), packRGBA(114, 96, 82), packRGBA(94, 78, 66), packRGBA(120, 102, 88),
    packRGBA(99, 82, 69), packRGBA(110, 92, 78), packRGBA(88, 74, 62), packRGBA(116, 98, 84),
  ]),
  [MAT.FILTER]: new Uint32Array([
    packRGBA(224, 217, 202), packRGBA(232, 226, 212), packRGBA(214, 206, 192), packRGBA(228, 221, 207),
    packRGBA(218, 211, 196), packRGBA(236, 230, 216), packRGBA(210, 202, 188), packRGBA(222, 215, 200),
  ]),
  [MAT.MILK]: new Uint32Array([
    packRGBA(242, 236, 224), packRGBA(248, 243, 232), packRGBA(236, 229, 216), packRGBA(245, 240, 228),
    packRGBA(240, 234, 221), packRGBA(250, 246, 236), packRGBA(233, 226, 212), packRGBA(244, 238, 226),
  ]),
  [MAT.GUNPOWDER]: new Uint32Array([
    packRGBA(64, 64, 70), packRGBA(78, 78, 84), packRGBA(54, 54, 60), packRGBA(86, 86, 92),
    packRGBA(60, 60, 66), packRGBA(72, 72, 78), packRGBA(50, 50, 56), packRGBA(80, 80, 86),
  ]),
  [MAT.FUSE]: new Uint32Array([
    packRGBA(186, 134, 82), packRGBA(202, 148, 94), packRGBA(168, 118, 70), packRGBA(194, 140, 88),
    packRGBA(178, 126, 76), packRGBA(210, 156, 100), packRGBA(162, 112, 66), packRGBA(190, 136, 84),
  ]),
  [MAT.TNT]: new Uint32Array([
    packRGBA(206, 46, 32), packRGBA(220, 54, 38), packRGBA(192, 40, 28), packRGBA(214, 50, 35),
    packRGBA(200, 44, 30), packRGBA(226, 58, 42), packRGBA(186, 36, 24), packRGBA(210, 48, 34),
  ]),
  [MAT.C4]: new Uint32Array([
    packRGBA(218, 212, 198), packRGBA(226, 220, 206), packRGBA(208, 202, 188), packRGBA(222, 216, 202),
    packRGBA(214, 208, 194), packRGBA(230, 224, 210), packRGBA(204, 198, 184), packRGBA(220, 214, 200),
  ]),
  [MAT.NITRO]: new Uint32Array([
    packRGBA(232, 212, 76), packRGBA(244, 226, 92), packRGBA(218, 198, 64), packRGBA(238, 218, 84),
    packRGBA(226, 206, 70), packRGBA(248, 232, 98), packRGBA(212, 192, 58), packRGBA(234, 214, 78),
  ]),
  [MAT.BONE]: new Uint32Array([
    packRGBA(232, 226, 212), packRGBA(240, 235, 222), packRGBA(220, 214, 200), packRGBA(236, 230, 216),
    packRGBA(228, 222, 208), packRGBA(244, 239, 226), packRGBA(216, 210, 196), packRGBA(230, 224, 210),
  ]),
};

export const TNT_STRIPE = packRGBA(236, 224, 196);
export const TNT_SIZZLE = packRGBA(255, 228, 130);

export const HOT_WATER_PALETTE = new Uint32Array([
  packRGBA(84, 174, 246), packRGBA(102, 188, 252), packRGBA(74, 164, 238), packRGBA(118, 200, 255),
  packRGBA(92, 180, 248), packRGBA(80, 170, 242), packRGBA(108, 194, 254), packRGBA(96, 184, 250),
]);

export const COFFEE_RAMP = new Uint32Array([
  packRGBA(182, 124, 62),
  packRGBA(144, 82, 34),
  packRGBA(98, 48, 18),
  packRGBA(58, 26, 11),
]);

export const LATTE_RAMP = new Uint32Array([
  packRGBA(224, 202, 174),
  packRGBA(202, 166, 128),
  packRGBA(174, 130, 88),
  packRGBA(146, 98, 60),
]);

export const FIRE_RAMP = new Uint32Array([
  packRGBA(168, 34, 14),
  packRGBA(224, 58, 20),
  packRGBA(255, 90, 31),
  packRGBA(255, 142, 34),
  packRGBA(255, 196, 52),
  packRGBA(255, 242, 168),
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
