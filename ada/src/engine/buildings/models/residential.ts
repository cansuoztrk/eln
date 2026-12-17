import { TreeKind } from "../../../game/world/terrain";
import { lin } from "../../palette";
import { FLOOR, lot, pickColor, S, shade, type ModelFn } from "../kit";
import { bench, car, fence, GLASS_TINTS, P, parapet, ROOFS, rooftopUnits, tree, umbrella, WALLS_PASTEL, WALLS_WARM } from "./common";

const G = 0.03; // yapıların başladığı yükseklik (arsa üstü)

export const house: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  const wall = pickColor(r, [...WALLS_WARM, ...WALLS_PASTEL]);
  const roof = pickColor(r, ROOFS);
  const bw = 0.54 + r.range(-0.04, 0.04);
  const bd = 0.44 + r.range(-0.03, 0.03);
  const floors = ctx.level >= 3 ? 2 : 1;
  const h = 0.06 + floors * FLOOR;
  const bx = r.range(-0.06, 0.06);
  const bz = -0.08;
  const axis = r.chance(0.5) ? "x" : "z";
  b.box(bx, G, bz, bw, h, bd, { color: wall, style: S.Windows, skip: ["top"], vBase: G });
  b.gableRoof(bx, G + h, bz, bw, bd, 0.2 + r.range(0, 0.05), axis, roof, wall);
  // Baca
  b.box(bx + bw * 0.25, G + h + 0.04, bz - bd * 0.15, 0.06, 0.2, 0.06, { color: P.brick, top: P.concreteDark, ao: false });
  // Kapı ve basamak
  b.box(bx, G, bz + bd / 2, 0.1, 0.18, 0.012, { color: P.woodDark, ao: false });
  b.box(bx, G, bz + bd / 2 + 0.03, 0.16, 0.02, 0.06, { color: P.concrete, ao: false });
  // Bahçe yolu
  b.flat(bx, G + 0.008, (bz + bd / 2 + 0.49) / 2 + 0.02, 0.09, 0.49 - bz - bd / 2 - 0.04, P.paving);
  // Çit
  fence(b, -0.47, 0.47, -0.12 + bx, 0.47);
  fence(b, 0.12 + bx, 0.47, 0.47, 0.47);
  // Ağaç/çalı
  const tx = bx > 0 ? -0.3 : 0.3;
  tree(b, tx, 0.28, r.pick([TreeKind.Broadleaf, TreeKind.Bush, TreeKind.Olive, TreeKind.Cypress]), 0.7);
  if (ctx.level >= 2) {
    // Yan ek: düz çatılı oda + veranda
    const ex = bx + (bx > 0 ? -1 : 1) * (bw / 2 + 0.12);
    b.box(ex, G, bz + 0.04, 0.24, 0.26, 0.32, { color: shade(wall, 0.96), style: S.Windows, top: P.concrete, vBase: G });
    b.box(ex, G + 0.26, bz + 0.04, 0.27, 0.03, 0.35, { color: P.concreteDark, ao: false });
  }
  if (ctx.level >= 3) {
    // Güneş panelleri: çatının bir yüzüne yatık panel
    const py = G + h + 0.06;
    if (axis === "x") b.quad([bx - bw * 0.35, py, bz + bd * 0.38], [bx + bw * 0.15, py, bz + bd * 0.38], [bx + bw * 0.15, py + 0.12, bz + 0.04], [bx - bw * 0.35, py + 0.12, bz + 0.04], P.navy, S.Solar);
    else b.quad([bx + bw * 0.38, py, bz + bd * 0.3], [bx + bw * 0.38, py, bz - bd * 0.3], [bx + 0.04, py + 0.12, bz - bd * 0.3], [bx + 0.04, py + 0.12, bz + bd * 0.3], P.navy, S.Solar);
  }
};

export const apartment: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, [...WALLS_WARM, ...WALLS_PASTEL]);
  const floors = 5 + (ctx.level - 1) * 2;
  const h = floors * FLOOR + 0.06;
  const W = 1.46;
  const D = 1.18;
  const cz = -0.12;
  b.box(0, G, cz, W, h, D, { color: wall, style: S.Apartment, top: P.concrete, vBase: G });
  // Balkonlar (ön ve yan cephe)
  const balc = shade(wall, 0.88);
  for (let f = 1; f < floors; f++) {
    const y = G + f * FLOOR;
    for (const x of [-0.42, 0.42]) {
      b.box(x, y, cz + D / 2 + 0.07, 0.42, 0.025, 0.14, { color: balc, ao: false });
      b.box(x, y + 0.025, cz + D / 2 + 0.135, 0.42, 0.07, 0.01, { color: lin("#d7e3ea"), ao: false });
    }
  }
  // Giriş saçağı
  b.box(0, G + 0.22, cz + D / 2 + 0.08, 0.36, 0.025, 0.16, { color: P.concreteDark, ao: false });
  b.box(0, G, cz + D / 2, 0.16, 0.2, 0.012, { color: lin("#5a6874"), ao: false });
  // Çatı
  parapet(b, 0, G + h, cz, W, D, P.concrete);
  rooftopUnits(b, r, 0, G + h, cz, W, D, 3);
  b.box(-0.35, G + h, cz - 0.2, 0.3, 0.2, 0.26, { color: shade(wall, 0.92), top: P.concrete, ao: false });
  if (ctx.level >= 3) {
    // Çatı terası: pergola + saksılar
    b.box(0.3, G + h + 0.16, cz + 0.15, 0.5, 0.02, 0.4, { color: P.wood, ao: false });
    for (const [x, z] of [[0.08, cz - 0.02], [0.52, cz - 0.02], [0.08, cz + 0.33], [0.52, cz + 0.33]]) b.box(x, G + h, z, 0.02, 0.16, 0.02, { color: P.woodDark, ao: false });
    b.box(0.3, G + h, cz + 0.42, 0.5, 0.05, 0.05, { color: P.hedge, ao: false });
  }
  // Arsa: ağaçlar ve otopark
  tree(b, -0.75, 0.75, TreeKind.Broadleaf, 0.75);
  tree(b, 0.78, 0.74, r.pick([TreeKind.Broadleaf, TreeKind.Cypress]), 0.7);
  car(b, 0.45, 0.75, pickColor(r, ["#d24c42", "#3c6fb8", "#e8e4da", "#2f3238", "#6fae58"]));
};

export const luxury: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  const white = P.white;
  const wood = P.wood;
  const tiers = [
    { w: 1.5, d: 1.2, z: -0.1 },
    { w: 1.3, d: 0.95, z: -0.2 },
    { w: 1.0, d: 0.7, z: -0.3 },
  ];
  let y = G;
  tiers.forEach((t, i) => {
    const hh = FLOOR + 0.04;
    b.box(0 + (i % 2 === 0 ? 0 : 0.08), y, t.z, t.w, hh, t.d, { color: white, style: S.Office, top: lin("#e3ddd2"), vBase: G });
    // Ahşap panel
    b.box(-t.w / 2 + 0.12, y, t.z + t.d / 2 + 0.006, 0.22, hh * 0.9, 0.012, { color: wood, style: S.Planks, ao: false });
    // Teras korkuluğu (cam)
    if (i < 2) {
      const next = tiers[i + 1];
      b.box(0, y + hh, t.z + t.d / 2 - 0.01, t.w, 0.05, 0.012, { color: lin("#cfe0e8"), ao: false });
      b.box(-t.w / 2 + 0.1, y + hh, (t.z + t.d / 2 + next.z + next.d / 2) / 2, 0.12, 0.05, 0.08, { color: P.hedge, ao: false });
    }
    y += hh;
  });
  if (ctx.level >= 2) {
    b.flat(0.05, y + 0.006, -0.3, 0.7, 0.4, lin("#d8cfc0"), S.Planks);
    b.box(0.05, y, -0.3, 0.5, 0.012, 0.25, { color: P.water, top: P.water, topStyle: S.Pool, ao: false });
    tree(b, -0.35, -0.45, TreeKind.Olive, 0.45, y);
  }
  // Bahçe
  b.box(0.55, G, 0.72, 0.5, 0.015, 0.22, { color: P.water, top: P.water, topStyle: S.Pool, ao: false });
  b.flat(0.55, G + 0.004, 0.72, 0.62, 0.32, P.pavingWarm, S.Planks);
  tree(b, -0.7, 0.7, TreeKind.Cypress, 0.8);
  tree(b, -0.45, 0.78, TreeKind.Cypress, 0.75);
  tree(b, 0.82, -0.75, r.pick([TreeKind.Olive, TreeKind.Broadleaf]), 0.8);
};

export const skyscraper: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const glass = pickColor(r, GLASS_TINTS);
  const frame = pickColor(r, ["#d9dde1", "#b8bec4", "#e8e2d6", "#6f7880"]);
  const floors = 24 + (ctx.level >= 2 ? 10 : 0);
  const H = floors * FLOOR;
  // Podyum
  b.box(0, G, 0, 1.8, 0.36, 1.8, { color: frame, style: S.Shop, top: P.concrete, vBase: G });
  const t1 = H * 0.55;
  const t2 = H * 0.82;
  b.box(0, G + 0.36, 0, 1.42, t1, 1.42, { color: glass, style: S.Office, top: frame, vBase: G });
  b.box(0, G + 0.36 + t1, 0, 1.18, t2 - t1, 1.18, { color: glass, style: S.Office, top: frame, vBase: G });
  b.box(0, G + 0.36 + t2, 0, 0.92, H - t2, 0.92, { color: glass, style: S.Office, top: frame, vBase: G });
  // Köşe dikmeleri
  for (const [x, z] of [[-0.71, -0.71], [0.71, -0.71], [-0.71, 0.71], [0.71, 0.71]]) {
    b.box(x, G + 0.36, z, 0.05, t1, 0.05, { color: frame, ao: false });
  }
  const top = G + 0.36 + H;
  if (ctx.level >= 3) {
    b.pyramid(0, top, 0, 0.92, 0.92, 0.7, glass, S.Skylight);
    b.box(0, top + 0.6, 0, 0.025, 1.0, 0.025, { color: P.steel, ao: false });
    b.box(0, top + 1.55, 0, 0.05, 0.05, 0.05, { color: lin("#ff6b5a"), style: S.Glow, ao: false });
  } else {
    parapet(b, 0, top, 0, 0.92, 0.92, frame, 0.06);
    rooftopUnits(b, r, 0, top, 0, 0.92, 0.92, 2);
    b.box(0.2, top, -0.2, 0.02, 0.5, 0.02, { color: P.steel, ao: false });
  }
  tree(b, -0.8, 0.82, TreeKind.Broadleaf, 0.6);
  tree(b, 0.8, 0.82, TreeKind.Broadleaf, 0.6);
};

export const villa: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const accent = pickColor(r, ["#2e6fae", "#3f8fa0", "#c45a3e", "#4c8a5a"]);
  const white = P.white;
  b.box(-0.2, G, -0.25, 1.1, 0.38, 0.72, { color: white, style: S.Windows, top: lin("#e6e0d4"), vBase: G });
  b.box(-0.35, G + 0.38, -0.38, 0.62, 0.32, 0.46, { color: white, style: S.Windows, top: lin("#e6e0d4"), vBase: G });
  parapet(b, -0.2, G + 0.38, -0.25, 1.1, 0.72, white, 0.06, 0.03);
  // Pancurlar ve kapı
  b.box(-0.2, G, 0.115, 0.14, 0.24, 0.012, { color: accent, ao: false });
  b.box(-0.6, G + 0.12, 0.115, 0.08, 0.18, 0.012, { color: accent, ao: false });
  b.box(0.2, G + 0.12, 0.115, 0.08, 0.18, 0.012, { color: accent, ao: false });
  // Pergola
  b.box(0.55, G + 0.3, -0.1, 0.44, 0.025, 0.5, { color: P.wood, ao: false });
  for (const [x, z] of [[0.36, 0.13], [0.74, 0.13], [0.36, -0.33], [0.74, -0.33]]) b.box(x, G, z, 0.025, 0.3, 0.025, { color: P.white, ao: false });
  b.flat(0.55, G + 0.006, -0.1, 0.44, 0.5, P.wood, S.Planks);
  tree(b, 0.8, 0.75, TreeKind.Palm, 0.9);
  tree(b, -0.82, 0.62, TreeKind.Olive, 0.65);
  if (ctx.level >= 2) {
    b.box(-0.05, G - 0.004, 0.55, 0.9, 0.016, 0.3, { color: P.water, top: P.water, topStyle: S.Pool, ao: false });
    umbrella(b, 0.6, 0.6, pickColor(r, ["#f3efe6", "#e8b04a"]));
  } else {
    b.flat(-0.05, G + 0.006, 0.55, 0.9, 0.3, P.grass, S.Grass);
  }
};

export const housing_block: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, WALLS_PASTEL);
  const floors = 6 + (ctx.level >= 2 ? 2 : 0);
  const h = floors * FLOOR + 0.06;
  const W = 2.7;
  const D = 1.0;
  const cz = -0.3;
  b.box(0, G, cz, W, h, D, { color: wall, style: S.Apartment, top: P.concrete, vBase: G });
  // Merdiven kuleleri
  for (const x of [-0.8, 0.8]) {
    b.box(x, G, cz + D / 2 + 0.09, 0.26, h + 0.12, 0.18, { color: shade(wall, 0.86), style: S.Windows, top: P.concrete, vBase: G });
  }
  // Renk bantları
  for (let f = 2; f < floors; f += 2) b.box(0, G + f * FLOOR, cz + D / 2 + 0.004, W, 0.03, 0.008, { color: shade(wall, 0.75), ao: false });
  parapet(b, 0, G + h, cz, W, D, P.concrete);
  rooftopUnits(b, r, 0, G + h, cz, W, D, 4);
  // Oyun alanı ve ağaçlar
  b.flat(0.9, G + 0.006, 0.72, 0.8, 0.4, lin("#d36b4e"), S.Plain);
  b.box(0.75, G, 0.72, 0.12, 0.12, 0.04, { color: P.yellow, ao: false });
  b.box(1.05, G, 0.72, 0.18, 0.06, 0.06, { color: P.blue, ao: false });
  tree(b, -1.1, 0.75, TreeKind.Broadleaf, 0.8);
  tree(b, -0.55, 0.78, TreeKind.Broadleaf, 0.7);
  bench(b, -0.1, 0.8);
};
