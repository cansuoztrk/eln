import { TreeKind } from "../../../game/world/terrain";
import { lin } from "../../palette";
import { FLOOR, lot, pickColor, S, shade, type ModelFn } from "../kit";
import { BRIGHT, car, GLASS_TINTS, lamp, P, parapet, rooftopUnits, tree, umbrella, WALLS_PASTEL, WALLS_WARM } from "./common";

const G = 0.03;

export const shop: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, [...WALLS_WARM, ...WALLS_PASTEL]);
  const accent = pickColor(r, BRIGHT);
  const floors = ctx.level >= 2 ? 2 : 1;
  const h = floors * FLOOR + 0.08;
  b.box(0, G, -0.08, 0.72, h, 0.6, { color: wall, style: S.Shop, top: P.concrete, vBase: G });
  parapet(b, 0, G + h, -0.08, 0.72, 0.6, shade(wall, 0.9), 0.04, 0.03);
  // Tente
  const ay = G + 0.27;
  b.quad([-0.36, ay, 0.22], [0.36, ay, 0.22], [0.36, ay + 0.08, 0.06], [-0.36, ay + 0.08, 0.06], accent, S.Awning, [
    [-0.36, 0],
    [0.36, 0],
    [0.36, 0.1],
    [-0.36, 0.1],
  ]);
  // Tabela
  b.box(0, G + h - 0.1, 0.225, 0.44, 0.08, 0.015, { color: accent, style: S.Glow, ao: false });
  // Önde saksı ve tezgâh
  b.box(-0.28, G, 0.34, 0.12, 0.05, 0.08, { color: P.wood, top: lin("#e08a4a"), ao: false });
  b.box(0.28, G, 0.34, 0.08, 0.06, 0.08, { color: P.terracotta, top: P.hedge, ao: false });
  rooftopUnits(b, r, 0, G + h, -0.08, 0.72, 0.6, 1);
};

export const mall: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.asphalt, S.Asphalt);
  const wall = pickColor(r, ["#e9e3d8", "#d8dde2", "#efe5d3"]);
  const W = 3.5;
  const D = 1.9;
  const cz = -0.45;
  const h = 0.62;
  b.box(0, G, cz, W, h, D, { color: wall, style: S.Industrial, top: P.concrete, vBase: G });
  // Cam atrium girişi
  b.box(0, G, cz + D / 2 + 0.05, 0.9, 0.78, 0.3, { color: lin("#a9c3d3"), style: S.Office, top: P.white, vBase: G });
  b.box(0, G + 0.78, cz + D / 2 + 0.05, 1.0, 0.04, 0.36, { color: P.white, ao: false });
  // Marka panoları
  for (const x of [-1.25, -0.75, 0.75, 1.25]) {
    b.box(x, G + 0.36, cz + D / 2 + 0.008, 0.34, 0.16, 0.014, { color: pickColor(r, BRIGHT), style: S.Glow, ao: false });
  }
  // Çatı ışıklıkları
  for (const x of [-1.1, 0, 1.1]) b.box(x, G + h, cz - 0.1, 0.62, 0.12, 0.5, { color: P.white, top: lin("#a9c3d3"), topStyle: S.Skylight, ao: false });
  rooftopUnits(b, r, 0, G + h, cz, W, D, 5);
  if (ctx.level >= 2) {
    b.box(-1.0, G + h, cz + 0.25, 1.2, 0.36, 0.9, { color: lin("#3d4652"), style: S.Plain, top: P.concrete, ao: false });
    b.box(-1.0, G + h + 0.14, cz + 0.70, 1.0, 0.12, 0.012, { color: lin("#f25c8a"), style: S.Glow, ao: false });
  }
  // Otopark: arabalar ve lambalar
  const cols = ["#d24c42", "#3c6fb8", "#e8e4da", "#2f3238", "#6fae58", "#f0c34c"];
  for (let i = 0; i < 7; i++) {
    if (r.chance(0.7)) car(b, -1.6 + i * 0.52, 1.25, pickColor(r, cols), "z");
  }
  lamp(b, -0.9, 1.0, 0.36);
  lamp(b, 0.9, 1.0, 0.36);
  tree(b, -1.82, 0.85, TreeKind.Broadleaf, 0.6);
  tree(b, 1.82, 0.85, TreeKind.Broadleaf, 0.6);
};

export const restaurant: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const wall = pickColor(r, ["#e9c9a8", "#f0dcc0", "#d9a98a", "#f3e6d0"]);
  const roof = pickColor(r, ["#b9553a", "#7d4c3b", "#3f7f87"]);
  b.box(-0.45, G, -0.1, 0.9, 0.42, 0.62, { color: wall, style: S.Shop, skip: ["top"], vBase: G });
  b.hipRoof(-0.45, G + 0.42, -0.1, 0.9, 0.62, 0.2, roof, 0.06);
  b.box(-0.45, G + 0.32, 0.215, 0.5, 0.07, 0.014, { color: pickColor(r, BRIGHT), style: S.Glow, ao: false });
  // Teras: pergola, masalar, şemsiyeler
  b.flat(0.48, G + 0.006, 0, 0.9, 0.88, P.wood, S.Planks);
  for (const [x, z] of [[0.28, -0.22], [0.68, -0.22], [0.28, 0.2], [0.68, 0.2]]) {
    b.cylinder(x, G, z, 0.06, 0.07, 8, P.white);
    umbrella(b, x, z, pickColor(r, ["#f3efe6", "#e05a4e", "#2e6fae", "#e8b04a"]), 0.1, 0.17);
  }
  tree(b, 0.85, -0.38, TreeKind.Olive, 0.55);
  lamp(b, 0.05, 0.4, 0.26);
};

export const cafe: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#2f5d55", "#7a3e48", "#384b6b", "#f0e2c8", "#c96b4b"]);
  const accent = pickColor(r, ["#f3efe6", "#e8b04a", "#2e6fae", "#d9534f"]);
  b.box(-0.05, G, -0.14, 0.62, 0.36, 0.5, { color: wall, style: S.Shop, top: P.concrete, vBase: G });
  parapet(b, -0.05, G + 0.36, -0.14, 0.62, 0.5, shade(wall, 1.1), 0.04, 0.03);
  b.quad([-0.36, G + 0.26, 0.24], [0.26, G + 0.26, 0.24], [0.26, G + 0.33, 0.11], [-0.36, G + 0.33, 0.11], accent, S.Awning, [
    [-0.31, 0],
    [0.31, 0],
    [0.31, 0.1],
    [-0.31, 0.1],
  ]);
  b.box(-0.05, G + 0.37, 0.11, 0.3, 0.07, 0.014, { color: lin("#ffd9a0"), style: S.Glow, ao: false });
  for (const [x, z] of [[-0.25, 0.36], [0.1, 0.38], [0.36, 0.1]]) {
    b.cylinder(x, G, z, 0.045, 0.06, 8, P.white);
    umbrella(b, x, z, accent, 0.075, 0.14);
  }
  tree(b, 0.36, -0.32, TreeKind.Bush, 0.6);
};

export const office: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const glass = pickColor(r, GLASS_TINTS);
  const frame = pickColor(r, ["#d9dde1", "#e8e2d6", "#5b6470", "#c9b79a"]);
  const floors = 8 + (ctx.level - 1) * 3;
  const h = floors * FLOOR + 0.1;
  b.box(0, G, -0.1, 1.4, 0.34, 1.25, { color: frame, style: S.Shop, top: P.concrete, vBase: G });
  b.box(0, G + 0.34, -0.1, 1.32, h - 0.34, 1.18, { color: glass, style: S.Office, top: frame, vBase: G });
  for (const x of [-0.66, 0.66]) b.box(x, G + 0.34, 0.49, 0.06, h - 0.34, 0.04, { color: frame, ao: false });
  parapet(b, 0, G + h, -0.1, 1.32, 1.18, frame, 0.06);
  if (ctx.level >= 3) {
    b.flat(0, G + h + 0.006, -0.1, 1.2, 1.06, P.grass, S.Grass);
    tree(b, -0.3, -0.35, TreeKind.Broadleaf, 0.5, G + h);
    tree(b, 0.3, 0.15, TreeKind.Bush, 0.6, G + h);
  } else {
    rooftopUnits(b, r, 0, G + h, -0.1, 1.32, 1.18, 3);
  }
  b.box(0, G + 0.3, 0.62, 0.6, 0.03, 0.2, { color: frame, ao: false });
  tree(b, -0.78, 0.78, TreeKind.Broadleaf, 0.65);
  tree(b, 0.78, 0.78, TreeKind.Broadleaf, 0.65);
};

export const business_center: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const glass = pickColor(r, GLASS_TINTS);
  const glass2 = pickColor(r, GLASS_TINTS);
  const frame = pickColor(r, ["#d9dde1", "#e8e2d6", "#4f5864"]);
  const extra = ctx.level >= 2 ? 6 : 0;
  b.box(0, G, 0, 2.7, 0.62, 2.7, { color: frame, style: S.Office, top: P.concrete, vBase: G });
  const h1 = (14 + extra) * FLOOR;
  const h2 = (18 + extra) * FLOOR;
  b.box(-0.62, G + 0.62, -0.62, 1.0, h1, 1.0, { color: glass, style: S.Office, top: frame, vBase: G });
  b.box(0.62, G + 0.62, 0.62, 1.0, h2, 1.0, { color: glass2, style: S.Office, top: frame, vBase: G });
  // Gökyüzü köprüsü
  const by = G + 0.62 + h1 * 0.7;
  b.box(0.0, by, 0.0, 0.3, 0.22, 1.1, { color: frame, style: S.Office, vBase: G });
  b.box(0.0, by, 0.0, 1.1, 0.22, 0.3, { color: frame, style: S.Office, vBase: G });
  parapet(b, -0.62, G + 0.62 + h1, -0.62, 1.0, 1.0, frame, 0.06);
  b.box(0.62, G + 0.62 + h2, 0.62, 0.8, 0.03, 0.8, { color: P.concreteDark, top: P.concreteDark, topStyle: S.Helipad, ao: false });
  rooftopUnits(b, r, -0.62, G + 0.62 + h1, -0.62, 1.0, 1.0, 2);
  // Podyum çatısı bahçesi
  b.flat(0.62, G + 0.63, -0.62, 1.0, 1.0, P.grass, S.Grass);
  tree(b, 0.45, -0.75, TreeKind.Broadleaf, 0.5, G + 0.62);
  tree(b, 0.8, -0.45, TreeKind.Broadleaf, 0.45, G + 0.62);
};

export const hotel: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const wall = pickColor(r, ["#f4efe6", "#efe0c8", "#e6d4c0", "#dfe6e8"]);
  const accent = pickColor(r, ["#2e6fae", "#c96b4b", "#3f8f80", "#8c6cc4"]);
  const floors = 10 + (ctx.level >= 2 ? 4 : 0);
  const h = floors * FLOOR;
  // 2 × 3 alan: z ekseninde uzun; yapı arka yarıda
  b.box(0, G, -0.55, 1.6, 0.34, 1.6, { color: wall, style: S.Shop, top: P.concrete, vBase: G });
  b.box(0, G + 0.34, -0.6, 1.5, h, 0.9, { color: wall, style: S.Apartment, top: P.concrete, vBase: G });
  for (let f = 2; f < floors + 1; f++) {
    b.box(0, G + 0.34 + (f - 1) * FLOOR, -0.6 + 0.47, 1.5, 0.02, 0.08, { color: shade(wall, 0.85), ao: false });
  }
  b.box(0, G + 0.34 + h, -0.6, 0.8, 0.22, 0.04, { color: accent, style: S.Glow, ao: false });
  parapet(b, 0, G + 0.34 + h, -0.6, 1.5, 0.9, shade(wall, 0.9));
  // Havuz alanı
  b.flat(0, G + 0.006, 0.85, 1.9, 1.2, P.pavingWarm, S.Planks);
  b.box(-0.2, G - 0.004, 0.85, 1.1, 0.016, 0.55, { color: P.water, top: P.water, topStyle: S.Pool, ao: false });
  for (const x of [0.55, 0.8]) umbrella(b, x, 0.6, pickColor(r, ["#f3efe6", "#e8b04a", "#e05a4e"]), 0.1, 0.16);
  for (const x of [-0.6, -0.3, 0.0, 0.3]) b.box(x, G, 1.27, 0.08, 0.025, 0.16, { color: P.white, ao: false });
  tree(b, 0.82, 1.25, TreeKind.Palm, 0.8);
  tree(b, -0.85, 1.25, TreeKind.Palm, 0.75);
  b.box(0, G + 0.3, 0.32, 0.7, 0.03, 0.26, { color: accent, ao: false });
};

