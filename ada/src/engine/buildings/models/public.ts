import { TreeKind } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { FLOOR, lot, pickColor, S, shade, type ModelBuilder, type ModelFn } from "../kit";
import { bench, car, columns, fence, field, flagPole, lamp, P, parapet, pediment, rooftopUnits, steps, tree } from "./common";

const G = 0.03;

/** Havuzlu süs çeşmesi. */
export function fountain(b: ModelBuilder, x: number, z: number, r: number): void {
  b.cylinder(x, G, z, r, 0.05, 14, P.stone, { top: P.water, topStyle: S.Water });
  b.cylinder(x, G + 0.05, z, r * 0.16, 0.08, 8, P.stone);
  b.cylinder(x, G + 0.13, z, r * 0.38, 0.025, 10, P.stone, { top: P.water, topStyle: S.Water });
  b.cylinder(x, G + 0.155, z, r * 0.06, 0.06, 6, P.stone);
}

/** Heykel: kaide + figür. */
export function statue(b: ModelBuilder, x: number, z: number, col: RGB = lin("#7d8c86")): void {
  b.box(x, G, z, 0.12, 0.1, 0.12, { color: P.stone, top: P.stoneDark });
  b.cylinder(x, G + 0.1, z, 0.025, 0.1, 6, col, { r2: 0.02 });
  b.sphere(x, G + 0.225, z, 0.025, 6, 3, col);
}

/** Uzun araç (itfaiye, ambulans, otobüs): ön yüzü +z (along "z") ya da +x. */
export function truck(b: ModelBuilder, x: number, z: number, col: RGB, along: "x" | "z", len = 0.3, roof?: RGB): void {
  const w = along === "x" ? len : 0.11;
  const d = along === "x" ? 0.11 : len;
  b.box(x, 0.035, z, w, 0.1, d, { color: col, top: roof ?? col, ao: false });
  // Ön cam
  const fx = along === "x" ? len / 2 + 0.002 : 0;
  const fz = along === "z" ? len / 2 + 0.002 : 0;
  b.box(x + fx, 0.085, z + fz, along === "x" ? 0.006 : 0.09, 0.035, along === "x" ? 0.09 : 0.006, { color: lin("#2b3440"), ao: false });
}

export const town_hall: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#efe2c6", "#e9dcc9", "#f1e6d2", "#e7d8bf"]);
  const trim = P.white;
  const roof = pickColor(r, ["#5d6b77", "#6f5a4a", "#4f6f6a"]);
  const dome = pickColor(r, ["#7fa79a", "#c9a55a", "#8c9aa8"]);
  const cz = -0.5;
  const W = 2.5;
  const D = 1.2;
  const H = 0.78;
  b.box(0, G, cz, W, H, D, { color: wall, style: S.Classical, skip: ["top"], vBase: G });
  b.box(0, G + H, cz, W + 0.06, 0.05, D + 0.06, { color: trim, ao: false });
  b.hipRoof(0, G + H + 0.05, cz, W, D, 0.26, roof, 0.03);
  // Saat kulesi ve kubbe
  const ty = G + H;
  b.box(0, ty, cz, 0.5, 0.75, 0.5, { color: wall, style: S.Classical, top: trim, vBase: ty });
  for (const [dx, dz, w, d] of [
    [0, 0.256, 0.22, 0.01],
    [0, -0.256, 0.22, 0.01],
    [0.256, 0, 0.01, 0.22],
    [-0.256, 0, 0.01, 0.22],
  ] as const) {
    b.box(dx, ty + 0.44, cz + dz, w, 0.22, d, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  }
  b.cylinder(0, ty + 0.75, cz, 0.24, 0.08, 14, trim, { top: trim });
  b.sphere(0, ty + 0.83, cz, 0.22, 14, 5, dome, { phiMax: Math.PI / 2 });
  b.box(0, ty + 1.04, cz, 0.016, 0.16, 0.016, { color: P.yellow, ao: false });
  // Revak: sütunlar, saçaklık, alınlık
  const fz = cz + D / 2;
  b.box(0, G, fz + 0.2, 1.3, 0.08, 0.44, { color: P.stone, top: P.stone });
  columns(b, -0.56, 0.56, fz + 0.3, G + 0.08, 0.56, 6, trim, 0.034);
  b.box(0, G + 0.64, fz + 0.2, 1.3, 0.07, 0.44, { color: trim, ao: false });
  pediment(b, 0, G + 0.71, fz - 0.02, fz + 0.42, 1.3, 0.2, trim);
  steps(b, 0, fz + 0.44, 0.9, 3, P.stone);
  // Meydan
  fountain(b, 0, 1.02, 0.27);
  flagPole(b, -0.95, 0.95, lin("#d8322e"), 0.8);
  flagPole(b, 0.95, 0.95, lin("#2f6db5"), 0.8);
  for (const x of [-1.25, 1.25]) {
    tree(b, x, 0.35, TreeKind.Broadleaf, 0.7);
    tree(b, x, 1.15, TreeKind.Broadleaf, 0.65);
  }
  lamp(b, -0.5, 0.75, 0.32);
  lamp(b, 0.5, 0.75, 0.32);
  bench(b, -0.45, 1.3);
  bench(b, 0.45, 1.3);
};

export const hospital: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = lin("#f3f4f1");
  const accent = pickColor(r, ["#3f8fb0", "#3aa38f", "#4f7fc4"]);
  const extra = ctx.level >= 2 ? 4 : 0;
  const wingH = 3 * FLOOR + 0.06;
  for (const x of [-0.97, 0.97]) {
    b.box(x, G, -0.4, 0.66, wingH, 1.9, { color: wall, style: S.Windows, top: P.concrete, vBase: G });
    b.box(x, G + wingH - 0.06, -0.4 + 0.952, 0.66, 0.06, 0.012, { color: accent, ao: false });
    parapet(b, x, G + wingH, -0.4, 0.66, 1.9, shade(wall, 0.9), 0.04, 0.03);
  }
  const towerH = (6 + extra) * FLOOR + 0.06;
  const tz = -0.5;
  b.box(0, G, tz, 1.3, towerH, 0.9, { color: wall, style: S.Apartment, top: P.concrete, vBase: G });
  for (let f = 1; f <= 6 + extra; f += 3) {
    b.box(0, G + f * FLOOR - 0.02, tz + 0.452, 1.3, 0.035, 0.012, { color: accent, ao: false });
  }
  // Kızıl hilal yerine evrensel artı işareti (ışıklı)
  const cy = G + towerH - 0.34;
  const red = lin("#e23b35");
  b.box(0, cy - 0.12, tz + 0.458, 0.07, 0.24, 0.012, { color: red, style: S.Glow, ao: false });
  b.box(0, cy - 0.035, tz + 0.458, 0.24, 0.07, 0.012, { color: red, style: S.Glow, ao: false });
  // Çatıda helikopter pisti
  b.box(0, G + towerH, tz, 0.84, 0.05, 0.84, { color: P.concreteDark, top: lin("#4b4f55"), topStyle: S.Helipad, ao: false });
  if (ctx.level >= 2) {
    // Yeni cam bağlantı köprüsü ve ek blok
    b.box(0, G + wingH, tz - 0.62, 1.3, 0.3, 0.3, { color: lin("#9fb8c9"), style: S.Office, top: P.concrete, vBase: G });
  } else {
    rooftopUnits(b, r, -0.97, G + wingH, -0.6, 0.6, 1.2, 2);
  }
  // Acil girişi saçağı
  b.box(0, G + 0.28, 0.2, 0.9, 0.04, 0.42, { color: accent, top: shade(accent, 0.9), ao: false });
  for (const x of [-0.4, 0.4]) b.box(x, G, 0.38, 0.035, 0.28, 0.035, { color: P.white });
  b.box(0, G, -0.04, 0.4, 0.26, 0.02, { color: lin("#9fb8c9"), style: S.Office, ao: false });
  // Ambulanslar ve otopark
  truck(b, -0.25, 0.75, P.white, "z", 0.26, lin("#e23b35"));
  truck(b, 0.25, 0.75, P.white, "z", 0.26, lin("#e23b35"));
  const cols = ["#d24c42", "#3c6fb8", "#e8e4da", "#2f3238", "#6fae58"];
  for (const x of [-1.25, -1.0, 1.0, 1.25]) if (r.chance(0.75)) car(b, x, 1.15, pickColor(r, cols), "z");
  tree(b, -0.62, 1.25, TreeKind.Broadleaf, 0.6);
  tree(b, 0.62, 1.25, TreeKind.Broadleaf, 0.6);
  lamp(b, 0, 1.3, 0.3);
};

export const fire_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Paving);
  const brick = pickColor(r, ["#b5523b", "#a9483a", "#bf5f43"]);
  const trim = lin("#efe8dc");
  b.box(-0.12, G, -0.3, 1.36, 0.6, 0.96, { color: brick, style: S.Brick, top: P.concrete, vBase: G });
  parapet(b, -0.12, G + 0.6, -0.3, 1.36, 0.96, trim, 0.05, 0.035);
  const front = -0.3 + 0.48;
  for (const x of [-0.56, -0.12, 0.32]) {
    b.box(x, G, front + 0.006, 0.34, 0.33, 0.012, { color: lin("#e7e2d8"), style: S.Garage, ao: false });
    b.box(x, G + 0.33, front + 0.006, 0.38, 0.03, 0.02, { color: trim, ao: false });
    b.box(x, G + 0.42, front + 0.004, 0.22, 0.1, 0.01, { color: lin("#3d5468"), ao: false });
  }
  b.box(-0.12, G + 0.53, front + 0.01, 0.6, 0.05, 0.012, { color: lin("#f3c64a"), style: S.Glow, ao: false });
  // Hortum kurutma kulesi
  b.box(0.74, G, -0.62, 0.3, 1.25, 0.3, { color: brick, style: S.Brick, top: P.concrete, vBase: G });
  b.box(0.74, G + 1.25, -0.62, 0.36, 0.04, 0.36, { color: trim, ao: false });
  b.pyramid(0.74, G + 1.29, -0.62, 0.34, 0.34, 0.14, lin("#5d524b"));
  for (const y of [0.5, 0.8, 1.05]) b.box(0.74, G + y, -0.62 + 0.152, 0.08, 0.12, 0.01, { color: lin("#3d5468"), ao: false });
  // İtfaiye araçları
  const red = lin("#d63a2f");
  truck(b, -0.56, 0.6, red, "z", 0.32, lin("#e8e4dc"));
  truck(b, -0.12, 0.62, red, "z", 0.32, lin("#e8e4dc"));
  b.box(-0.12, 0.135, 0.6, 0.04, 0.02, 0.26, { color: P.steel, ao: false });
  flagPole(b, 0.75, 0.75, lin("#d8322e"), 0.6);
  lamp(b, 0.45, 0.8, 0.28);
};

export const police: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#e9ecef", "#e4e0d6", "#dfe6ea"]);
  const navy = lin("#24395c");
  const h = 2 * FLOOR + 0.08;
  b.box(-0.1, G, -0.38, 1.5, h, 0.92, { color: wall, style: S.Windows, top: P.concrete, vBase: G });
  b.box(-0.1, G + h - 0.08, -0.38, 1.54, 0.08, 0.96, { color: navy, top: P.concrete, ao: false });
  b.box(-0.1, G + 0.3, -0.38 + 0.47, 1.5, 0.035, 0.012, { color: lin("#3d74bb"), ao: false });
  // Giriş: ışıklı mavi tabela ve saçak
  b.box(0.25, G + 0.27, 0.2, 0.46, 0.035, 0.24, { color: navy, ao: false });
  b.box(0.25, G + 0.31, 0.085, 0.36, 0.06, 0.012, { color: lin("#5b9cf0"), style: S.Glow, ao: false });
  // Telsiz direği
  b.box(-0.6, G + h, -0.6, 0.03, 0.6, 0.03, { color: P.steel, ao: false });
  b.box(-0.6, G + h + 0.45, -0.6, 0.14, 0.012, 0.012, { color: P.steel, ao: false });
  b.box(-0.6, G + h + 0.6, -0.6, 0.03, 0.03, 0.03, { color: lin("#e23b35"), style: S.Glow, ao: false });
  rooftopUnits(b, r, 0.2, G + h, -0.45, 0.6, 0.5, 2);
  // Ekip araçları
  for (const x of [-0.6, -0.3, 0.6]) {
    b.box(x, 0.035, 0.62, 0.08, 0.045, 0.16, { color: P.white, top: P.white, ao: false });
    b.box(x, 0.08, 0.62, 0.075, 0.03, 0.08, { color: navy, top: navy, ao: false });
    b.box(x - 0.018, 0.11, 0.62, 0.03, 0.012, 0.02, { color: lin("#3f7df0"), style: S.Glow, ao: false });
    b.box(x + 0.018, 0.11, 0.62, 0.03, 0.012, 0.02, { color: lin("#e23b35"), style: S.Glow, ao: false });
  }
  flagPole(b, 0.75, 0.55, lin("#d8322e"), 0.6);
  tree(b, 0.78, -0.75, TreeKind.Broadleaf, 0.6);
  fence(b, -0.98, -0.98, 0.98, -0.98, P.steelDark, 0.07);
};

export const primary_school: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const wall = pickColor(r, ["#f2d792", "#f3dbbd", "#bcd9b6", "#f2c690", "#accbe0"]);
  const roof = pickColor(r, ["#d0603f", "#c4643f", "#3f7f87"]);
  const h = 2 * FLOOR + 0.08;
  // L planı: arka kanat + yan kanat
  b.box(-0.3, G, -0.6, 2.2, h, 0.6, { color: wall, style: S.Windows, skip: ["top"], vBase: G });
  b.gableRoof(-0.3, G + h, -0.6, 2.2, 0.6, 0.24, "x", roof, wall);
  b.box(1.05, G, -0.1, 0.6, h, 1.4, { color: wall, style: S.Windows, skip: ["top"], vBase: G });
  b.gableRoof(1.05, G + h, -0.1, 0.6, 1.4, 0.24, "z", roof, wall);
  // Renkli giriş saçağı
  b.box(0.2, G + 0.28, -0.22, 0.5, 0.035, 0.18, { color: pickColor(r, ["#e05a4e", "#4a90d0", "#5cb87a"]), ao: false });
  // Oyun alanı: saha + kaydırak + salıncak
  field(b, -0.6, G + 0.006, 0.42, 1.3, 0.76, lin("#c86a4a"), S.Court);
  const sx = 0.35;
  const sz = 0.55;
  b.box(sx, G, sz, 0.12, 0.18, 0.12, { color: lin("#f0c34c"), top: lin("#e05a4e") });
  b.quad([sx - 0.05, G + 0.18, sz + 0.06], [sx + 0.05, G + 0.18, sz + 0.06], [sx + 0.05, G + 0.01, sz + 0.3], [sx - 0.05, G + 0.01, sz + 0.3], lin("#3fb7b0"));
  const swx = 0.62;
  b.beam([swx - 0.12, G, 0.3], [swx - 0.12, G + 0.2, 0.3], 0.015, P.steel);
  b.beam([swx + 0.12, G, 0.3], [swx + 0.12, G + 0.2, 0.3], 0.015, P.steel);
  b.beam([swx - 0.12, G + 0.2, 0.3], [swx + 0.12, G + 0.2, 0.3], 0.015, P.steel);
  for (const x of [swx - 0.05, swx + 0.05]) b.box(x, G + 0.06, 0.3, 0.04, 0.012, 0.03, { color: lin("#e05a4e"), ao: false });
  fence(b, -1.45, 0.95, 1.45, 0.95, lin("#5cb87a"), 0.06);
  tree(b, -1.3, -0.15, TreeKind.Broadleaf, 0.65);
  tree(b, 1.25, 0.8, TreeKind.Broadleaf, 0.6);
  flagPole(b, 0.0, 0.85, lin("#d8322e"), 0.55);
};

export const high_school: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#d9cbb5", "#cfc3b0", "#e4d6bf", "#c9b79a"]);
  const trim = lin("#f1ece2");
  const h = 3 * FLOOR + 0.08;
  // U planı
  b.box(0, G, -1.0, 2.5, h, 0.6, { color: wall, style: S.Windows, top: P.concrete, vBase: G });
  for (const x of [-0.98, 0.98]) b.box(x, G, -0.28, 0.54, h, 0.86, { color: wall, style: S.Windows, top: P.concrete, vBase: G });
  parapet(b, 0, G + h, -1.0, 2.5, 0.6, trim, 0.05, 0.035);
  for (const x of [-0.98, 0.98]) parapet(b, x, G + h, -0.28, 0.54, 0.86, trim, 0.05, 0.035);
  // Giriş kulesi
  b.box(0, G, -0.62, 0.5, h + 0.24, 0.2, { color: trim, style: S.Classical, top: P.concrete, vBase: G });
  b.box(0, G + h + 0.1, -0.515, 0.34, 0.08, 0.012, { color: lin("#2f6db5"), style: S.Glow, ao: false });
  rooftopUnits(b, r, 0, G + h, -1.0, 2.2, 0.5, 3);
  // Avlu ve basketbol sahası
  b.flat(0, G + 0.006, -0.3, 1.3, 0.62, P.grass, S.Grass);
  tree(b, -0.4, -0.3, TreeKind.Broadleaf, 0.55);
  tree(b, 0.4, -0.3, TreeKind.Broadleaf, 0.55);
  field(b, 0, G + 0.006, 0.8, 1.8, 1.2, lin("#3f8a55"), S.Pitch);
  for (const x of [-0.86, 0.86]) {
    b.box(x, G, 0.8, 0.02, 0.1, 0.22, { color: P.white, ao: false });
  }
  flagPole(b, -1.35, 0.15, lin("#d8322e"), 0.75);
  fence(b, -1.45, 1.45, 1.45, 1.45, P.steelDark, 0.08);
  lamp(b, 1.35, 0.15, 0.3);
};

export const university: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  const stone = pickColor(r, ["#e9dcc4", "#e2d3b8", "#efe5d3"]);
  const brick = pickColor(r, ["#a9563f", "#9c4f3c", "#b46848"]);
  const slate = lin("#4f5a63");
  const trim = P.white;
  // Yollar (çapraz)
  b.flat(0, G + 0.006, 0.35, 0.36, 3.3, P.paving, S.Paving);
  b.flat(0, G + 0.006, 0.15, 3.3, 0.3, P.paving, S.Paving);
  // Ana bina: kubbeli
  const mz = -1.3;
  b.box(0, G, mz, 1.9, 0.92, 0.9, { color: stone, style: S.Classical, skip: ["top"], vBase: G });
  b.box(0, G + 0.92, mz, 1.96, 0.05, 0.96, { color: trim, top: P.concrete, ao: false });
  b.cylinder(0, G + 0.97, mz, 0.34, 0.26, 16, stone, { style: S.Classical, top: trim });
  b.sphere(0, G + 1.23, mz, 0.34, 16, 6, lin("#8aa7a0"), { phiMax: Math.PI / 2 });
  b.cylinder(0, G + 1.56, mz, 0.06, 0.1, 8, trim);
  const fz = mz + 0.45;
  b.box(0, G, fz + 0.18, 1.1, 0.07, 0.38, { color: P.stone });
  columns(b, -0.45, 0.45, fz + 0.28, G + 0.07, 0.62, 6, trim, 0.032);
  b.box(0, G + 0.69, fz + 0.18, 1.1, 0.07, 0.4, { color: trim, ao: false });
  pediment(b, 0, G + 0.76, fz - 0.02, fz + 0.38, 1.1, 0.18, trim);
  steps(b, 0, fz + 0.38, 0.7, 3, P.stone);
  // Yan fakülteler (tuğla, beşik çatı)
  for (const x of [-1.45, 1.45]) {
    b.box(x, G, -0.35, 0.72, 0.78, 1.7, { color: brick, style: S.Windows, skip: ["top"], vBase: G });
    b.gableRoof(x, G + 0.78, -0.35, 0.72, 1.7, 0.28, "z", slate, brick);
  }
  // Çan kulesi
  b.box(1.45, G, 1.25, 0.34, 1.6, 0.34, { color: stone, style: S.Classical, top: trim, vBase: G });
  b.pyramid(1.45, G + 1.6, 1.25, 0.38, 0.38, 0.36, slate);
  if (ctx.level >= 2) {
    // Modern araştırma merkezi
    b.box(-1.35, G, 1.25, 0.9, 1.2, 0.75, { color: lin("#9fb8c9"), style: S.Office, top: P.concrete, vBase: G });
    b.box(-1.35, G + 1.2, 1.25, 0.95, 0.04, 0.8, { color: P.white, ao: false });
    b.flat(-1.35, G + 1.21, 1.25, 0.7, 0.6, lin("#26365a"), S.Solar);
  } else {
    tree(b, -1.5, 1.05, TreeKind.Broadleaf, 0.75);
    tree(b, -1.1, 1.45, TreeKind.Broadleaf, 0.7);
    bench(b, -1.3, 0.7);
  }
  // Avlu: heykel, ağaçlar, banklar
  statue(b, 0, 0.15);
  for (const z of [-0.35, 0.65, 1.35]) {
    tree(b, -0.45, z, TreeKind.Broadleaf, 0.65);
    tree(b, 0.45, z, TreeKind.Broadleaf, 0.65);
  }
  bench(b, -0.3, 0.38, "z");
  bench(b, 0.3, 0.38, "z");
  lamp(b, -0.25, 1.0, 0.3);
  lamp(b, 0.25, 1.0, 0.3);
};

export const library: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const stone = pickColor(r, ["#e6dccb", "#dccfb6", "#ece2cf"]);
  const trim = P.white;
  const cz = -0.28;
  b.box(0, G, cz, 1.5, 0.66, 1.0, { color: stone, style: S.Classical, top: P.concrete, vBase: G });
  b.box(0, G + 0.66, cz, 1.56, 0.05, 1.06, { color: trim, top: P.concrete, ao: false });
  // Cam kubbe (okuma salonu)
  b.cylinder(0, G + 0.71, cz, 0.3, 0.08, 14, stone, { top: trim });
  b.sphere(0, G + 0.79, cz, 0.3, 14, 5, lin("#a9c3d3"), { phiMax: Math.PI / 2, sy: 0.75, style: S.Skylight });
  // Revak
  const fz = cz + 0.5;
  columns(b, -0.42, 0.42, fz + 0.12, G + 0.04, 0.54, 4, trim, 0.03);
  b.box(0, G, fz + 0.1, 1.0, 0.04, 0.3, { color: P.stone });
  b.box(0, G + 0.58, fz + 0.1, 1.0, 0.06, 0.3, { color: trim, ao: false });
  steps(b, 0, fz + 0.25, 0.7, 2, P.stone);
  // Okuma bahçesi
  b.flat(0, G + 0.006, 0.72, 1.6, 0.42, P.grass, S.Grass);
  bench(b, -0.4, 0.72);
  bench(b, 0.4, 0.72);
  tree(b, -0.78, 0.7, TreeKind.Broadleaf, 0.6);
  tree(b, 0.78, 0.7, TreeKind.Broadleaf, 0.6);
  lamp(b, 0, 0.88, 0.26);
};

export const courthouse: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const stone = pickColor(r, ["#ece6da", "#e4dccb", "#f0ebe1"]);
  const trim = P.white;
  const roof = lin("#7d8a92");
  const cz = -0.2;
  // Kaide
  b.box(0, G, cz, 2.6, 0.14, 1.4, { color: P.stone, top: P.stone });
  // Cella
  b.box(0, G + 0.14, cz - 0.1, 2.0, 0.62, 0.8, { color: stone, style: S.Classical, top: P.concrete, vBase: G + 0.14 });
  // Ön ve arka sütun sıraları
  columns(b, -1.15, 1.15, cz + 0.58, G + 0.14, 0.62, 8, trim, 0.036);
  columns(b, -1.15, 1.15, cz - 0.6, G + 0.14, 0.62, 8, trim, 0.036);
  // Saçaklık ve tapınak çatısı (sırt önden arkaya: alınlık önde)
  b.box(0, G + 0.76, cz, 2.5, 0.08, 1.34, { color: trim, ao: false });
  b.gableRoof(0, G + 0.84, cz, 2.5, 1.34, 0.26, "z", roof, trim, 0.03);
  steps(b, 0, cz + 0.72, 1.6, 4, P.stone);
  statue(b, -1.05, 0.85);
  statue(b, 1.05, 0.85);
  flagPole(b, -1.3, 0.4, lin("#d8322e"), 0.7);
  lamp(b, 0.75, 0.85, 0.3);
  lamp(b, -0.75, 0.85, 0.3);
};
