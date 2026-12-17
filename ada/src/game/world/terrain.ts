/** Arazi türleri, biyomlar ve ağaç türleri: hem simülasyon hem çizim aynı tabloyu kullanır. */

export const Terrain = {
  Sand: 0,
  Grass: 1,
  Meadow: 2,
  DryGrass: 3,
  Forest: 4,
  Rock: 5,
  Soil: 6,
  Seabed: 7,
} as const;
export type TerrainId = (typeof Terrain)[keyof typeof Terrain];

export interface TerrainInfo {
  id: TerrainId;
  name: string;
  /** Arazi boyama aracında sunulur mu? */
  paintable: boolean;
}

export const TERRAIN_INFO: Record<TerrainId, TerrainInfo> = {
  [Terrain.Sand]: { id: Terrain.Sand, name: "Kum", paintable: true },
  [Terrain.Grass]: { id: Terrain.Grass, name: "Çimen", paintable: true },
  [Terrain.Meadow]: { id: Terrain.Meadow, name: "Çayır", paintable: true },
  [Terrain.DryGrass]: { id: Terrain.DryGrass, name: "Kuru ot", paintable: true },
  [Terrain.Forest]: { id: Terrain.Forest, name: "Orman zemini", paintable: false },
  [Terrain.Rock]: { id: Terrain.Rock, name: "Kaya", paintable: true },
  [Terrain.Soil]: { id: Terrain.Soil, name: "Toprak", paintable: true },
  [Terrain.Seabed]: { id: Terrain.Seabed, name: "Deniz tabanı", paintable: false },
};

export const PAINTABLE_TERRAINS: TerrainId[] = [
  Terrain.Grass,
  Terrain.Meadow,
  Terrain.DryGrass,
  Terrain.Sand,
  Terrain.Soil,
  Terrain.Rock,
];

export const Biome = {
  Temperate: 0,
  Tropical: 1,
  Highland: 2,
  Dry: 3,
} as const;
export type BiomeId = (typeof Biome)[keyof typeof Biome];

export const BIOME_NAMES: Record<BiomeId, string> = {
  [Biome.Temperate]: "Ilıman",
  [Biome.Tropical]: "Tropik",
  [Biome.Highland]: "Dağlık",
  [Biome.Dry]: "Kurak",
};

export const BIOME_DESCRIPTIONS: Record<BiomeId, string> = {
  [Biome.Temperate]: "Yeşil çayırlar, karışık ormanlar ve yumuşak kıyılar.",
  [Biome.Tropical]: "Geniş kumsallar, palmiyeler ve turkuaz sığlıklar.",
  [Biome.Highland]: "Sarp yamaçlar, çam ormanları ve kayalık burunlar.",
  [Biome.Dry]: "Kuru otlar, zeytinlikler ve servi sıraları.",
};

export const TreeKind = {
  Broadleaf: 0,
  Pine: 1,
  Palm: 2,
  Cypress: 3,
  Olive: 4,
  Bush: 5,
} as const;
export type TreeKindId = (typeof TreeKind)[keyof typeof TreeKind];
export const TREE_KIND_COUNT = 6;

export const TREE_NAMES: Record<TreeKindId, string> = {
  [TreeKind.Broadleaf]: "Yapraklı ağaç",
  [TreeKind.Pine]: "Çam",
  [TreeKind.Palm]: "Palmiye",
  [TreeKind.Cypress]: "Servi",
  [TreeKind.Olive]: "Zeytin",
  [TreeKind.Bush]: "Çalı",
};

/** Biyoma göre ağaç türü ağırlıkları (gürültüyle kümelenerek seçilir). */
export const BIOME_TREES: Record<BiomeId, ReadonlyArray<readonly [TreeKindId, number]>> = {
  [Biome.Temperate]: [
    [TreeKind.Broadleaf, 0.58],
    [TreeKind.Pine, 0.34],
    [TreeKind.Bush, 0.08],
  ],
  [Biome.Tropical]: [
    [TreeKind.Palm, 0.55],
    [TreeKind.Broadleaf, 0.33],
    [TreeKind.Bush, 0.12],
  ],
  [Biome.Highland]: [
    [TreeKind.Pine, 0.78],
    [TreeKind.Broadleaf, 0.12],
    [TreeKind.Bush, 0.1],
  ],
  [Biome.Dry]: [
    [TreeKind.Olive, 0.46],
    [TreeKind.Cypress, 0.34],
    [TreeKind.Bush, 0.2],
  ],
};

/** 0..1 arasındaki bir değeri ağırlıklı listeden seçime çevirir. */
export function pickWeighted<T>(table: ReadonlyArray<readonly [T, number]>, u: number): T {
  let total = 0;
  for (const [, w] of table) total += w;
  let acc = 0;
  const target = u * total;
  for (const [item, w] of table) {
    acc += w;
    if (target < acc) return item;
  }
  return table[table.length - 1][0];
}
