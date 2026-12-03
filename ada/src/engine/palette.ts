import { Color } from "three";
import { Biome, Terrain, type BiomeId, type TerrainId } from "../game/world/terrain";

/** Doğrusal (linear) RGB üçlüsü: köşe renkleri doğrudan gölgelendiriciye gider. */
export type RGB = [number, number, number];

const tmp = new Color();

/** sRGB onaltılık renk → doğrusal RGB. */
export function lin(hex: string | number): RGB {
  tmp.set(hex as string);
  return [tmp.r, tmp.g, tmp.b];
}

export function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleRGB(a: RGB, s: number): RGB {
  return [a[0] * s, a[1] * s, a[2] * s];
}

const TERRAIN_SRGB: Record<BiomeId, Partial<Record<TerrainId, string>>> = {
  [Biome.Temperate]: {
    [Terrain.Grass]: "#7db44f",
    [Terrain.Meadow]: "#a2c65e",
    [Terrain.Forest]: "#4f8a37",
    [Terrain.DryGrass]: "#b9b064",
  },
  [Biome.Tropical]: {
    [Terrain.Grass]: "#72c24a",
    [Terrain.Meadow]: "#9fd45a",
    [Terrain.Forest]: "#3f9b3d",
    [Terrain.DryGrass]: "#c6bd6c",
  },
  [Biome.Highland]: {
    [Terrain.Grass]: "#73a356",
    [Terrain.Meadow]: "#93b467",
    [Terrain.Forest]: "#4a7b44",
    [Terrain.DryGrass]: "#a8a373",
  },
  [Biome.Dry]: {
    [Terrain.Grass]: "#9dac5a",
    [Terrain.Meadow]: "#b8b768",
    [Terrain.Forest]: "#6f8b48",
    [Terrain.DryGrass]: "#cdb97a",
  },
};

const SHARED_SRGB: Partial<Record<TerrainId, string>> = {
  [Terrain.Sand]: "#e9d6a2",
  [Terrain.Rock]: "#8f8b80",
  [Terrain.Soil]: "#9c7853",
  [Terrain.Seabed]: "#c8b88e",
};

/** [biyom][zemin] → sRGB onaltılık renk (2B harita çizimi de bunu kullanır). */
export const TERRAIN_HEX: string[][] = [0, 1, 2, 3].map((biome) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((t) => {
    if (biome === Biome.Tropical && t === Terrain.Sand) return "#f1e2b4";
    if (biome === Biome.Highland && t === Terrain.Rock) return "#86847d";
    if (biome === Biome.Dry && t === Terrain.Sand) return "#e6cf98";
    return TERRAIN_SRGB[biome as BiomeId][t as TerrainId] ?? SHARED_SRGB[t as TerrainId] ?? "#ff00ff";
  }),
);

/** [biyom][zemin] → doğrusal renk. */
export const TERRAIN_COLORS: RGB[][] = TERRAIN_HEX.map((row) => row.map((hex) => lin(hex)));

export const ROCK_CLIFF = lin("#8a8378");
export const WET_SAND = lin("#b9a679");
export const SEABED_DEEP = lin("#5d6f6a");

/** Sahne ışıkları ve gökyüzü. */
export const SKY = {
  background: "#0e3d5f",
  hemiSky: "#d9ecff",
  hemiGround: "#6f6450",
  sun: "#fff0d6",
};

/** Gece (ay ışığı) renkleri: gün ışığı eğrisi gündüzle bunlar arasında karışır. */
export const SKY_NIGHT = {
  background: "#06182a",
  hemiSky: "#7d93c9",
  hemiGround: "#2a2b3b",
  sun: "#b4c6ff",
};

/** Şafak ve gün batımının sıcak tonları (gün ışığı eğrisinin alacakaranlık payıyla). */
export const SKY_TWILIGHT = {
  background: "#2d2f57",
  hemiSky: "#ffc9a3",
  sun: "#ffa05c",
};

/** Işık şiddetleri: gündüz ve gece (gece sahne okunur kalır, pencereler ve farlar yanar). */
export const LIGHT = { hemiDay: 1.55, sunDay: 2.2, hemiNight: 0.6, sunNight: 0.48 };

export const WATER = {
  deep: "#0b3f66",
  mid: "#15699a",
  shallow: "#2aa7b8",
  lagoon: "#6fd5c6",
  foam: "#f4fbff",
};
