import { TreeKind } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { lot, pickColor, S, shade, type ModelBuilder, type ModelFn } from "../kit";
import { bench, car, fence, lamp, P, tree, vault } from "./common";

/**
 * Raylı sistem yapıları (Aşama 4). Peronlar oyunun kuralına göre çizilir: "arka" peronlu garlarda
 * tren arsanın dışındaki, arka kenara (−z) paralel ray karesine yanaşır; "ön" peronlu tramvay
 * duraklarında ray ön kenarın (+z) önündedir; metro peronu yapının altındaki tüneldedir. Bu yüzden
 * istasyonların içine sahte ray çizilmez; yalnızca depoların kendi park hatları arsa içindedir.
 * Duran tren ya da tramvay çizilmez (araçlar yalnızca gerçekten çalışırken görünür).
 */

const G = 0.03;

const GLASS = lin("#9fb8c9");
const GLASS_DARK = lin("#7f9fb8");
const SAFETY = lin("#f0c34c");

/** Arsa içindeki park hattı (x boyunca): balast, traversler ve iki ray. */
function siding(b: ModelBuilder, z: number, x0: number, x1: number): void {
  const y = G + 0.006;
  b.quad([x0, y, z + 0.11], [x1, y, z + 0.11], [x1, y, z - 0.11], [x0, y, z - 0.11], lin("#7b6a58"), S.Planks, [
    [0.22, x0],
    [0.22, x1],
    [0, x1],
    [0, x0],
  ]);
  for (const dz of [-0.045, 0.045]) b.box((x0 + x1) / 2, y, z + dz, x1 - x0, 0.014, 0.012, { color: P.steel, top: lin("#d4d8dc"), ao: false });
}

/** Arsa içindeki park hattı (z boyunca). */
function sidingZ(b: ModelBuilder, x: number, z0: number, z1: number): void {
  const y = G + 0.006;
  b.quad([x - 0.11, y, z1], [x + 0.11, y, z1], [x + 0.11, y, z0], [x - 0.11, y, z0], lin("#7b6a58"), S.Planks, [
    [0, z1],
    [0.22, z1],
    [0.22, z0],
    [0, z0],
  ]);
  for (const dx of [-0.045, 0.045]) b.box(x + dx, y, (z0 + z1) / 2, 0.012, 0.014, z1 - z0, { color: P.steel, top: lin("#d4d8dc"), ao: false });
}

/**
 * Kenar peronu: arsanın `edge` kenarı (z) boyunca, içeri doğru `depth` derinliğinde alçak peron;
 * kenarda sarı güvenlik şeridi, üstünde direkli saçak. `inward`: +1 arka kenar (−z) için, −1 ön kenar.
 */
function edgePlatform(b: ModelBuilder, width: number, edge: number, inward: 1 | -1, depth: number, roof: RGB, h = 0.3, spacing = 0.5): void {
  const zc = edge + (inward * depth) / 2;
  b.box(0, G, zc, width, 0.06, depth, { color: P.concrete, top: lin("#d7d2c8"), ao: false });
  b.box(0, G + 0.06, edge + inward * 0.03, width, 0.002, 0.025, { color: SAFETY, ao: false });
  const n = Math.max(2, Math.round(width / spacing));
  const step = (width - 0.2) / (n - 1);
  const pz = edge + inward * depth * 0.62;
  for (let i = 0; i < n; i++) b.box(-width / 2 + 0.1 + i * step, G + 0.06, pz, 0.022, h, 0.022, { color: P.steelDark, ao: false });
  b.box(0, G + 0.06 + h, zc, width - 0.06, 0.024, depth + 0.04, { color: shade(roof, 0.85), top: roof, ao: false });
}

/** Asılı istasyon tabelası (ışıklı). */
function stationBoard(b: ModelBuilder, x: number, y: number, z: number, w: number, col: RGB): void {
  b.box(x, y, z, w, 0.06, 0.012, { color: col, style: S.Glow, ao: false });
}

/** Bilet makinesi. */
function ticketMachine(b: ModelBuilder, x: number, z: number, col: RGB): void {
  b.box(x, G, z, 0.05, 0.11, 0.035, { color: col, top: P.steelDark, ao: false });
  b.box(x, G + 0.07, z + 0.018, 0.03, 0.025, 0.002, { color: lin("#bfe3ff"), style: S.Glow, ao: false });
}

/** "M" ya da "T" tabelalı direk (ışıklı küp). */
function signPylon(b: ModelBuilder, x: number, z: number, h: number, col: RGB): void {
  b.box(x, G, z, 0.025, h, 0.025, { color: P.steelDark, ao: false });
  b.box(x, G + h, z, 0.12, 0.12, 0.12, { color: col, style: S.Glow, ao: false });
}

/** Yer altına inen merdiven ağzı (z boyunca iner), cam saçaklı. */
function stairMouth(b: ModelBuilder, x: number, z: number, w: number, len: number, accent: RGB): void {
  b.flat(x, G + 0.004, z, w, len, lin("#2a2c30"), S.Garage);
  for (const sx of [-1, 1]) b.box(x + (sx * w) / 2, G, z, 0.02, 0.07, len, { color: P.concrete, ao: false });
  b.box(x, G + 0.07, z - len / 2 - 0.01, w, 0.03, 0.02, { color: accent, ao: false });
  b.box(x, G + 0.26, z, w + 0.08, 0.02, len + 0.06, { color: GLASS, top: lin("#cfe0ea"), ao: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(x + (sx * w) / 2, G, z + (sz * len) / 2, 0.015, 0.26, 0.015, { color: P.steelDark, ao: false });
}

// ───────────── Tramvay ─────────────

const TRAM_ACCENT = ["#d46a9b", "#c2457d", "#e07a5f", "#5aa0d8"];

export const tram_stop: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const accent = pickColor(r, TRAM_ACCENT);
  // Ön kenar boyunca alçak peron: tramvay ön karedeki raya yanaşır.
  b.box(0, G, 0.36, 0.96, 0.05, 0.26, { color: P.concrete, top: lin("#d7d2c8"), ao: false });
  b.box(0, G + 0.05, 0.475, 0.96, 0.002, 0.02, { color: SAFETY, ao: false });
  // Sundurma: cam arka duvar, renkli çatı
  const z = 0.3;
  b.box(0, G + 0.05, z - 0.09, 0.5, 0.24, 0.012, { color: GLASS, ao: false });
  for (const sx of [-1, 1]) b.box(sx * 0.25, G + 0.05, z, 0.012, 0.24, 0.18, { color: GLASS, ao: false });
  b.box(0, G + 0.29, z, 0.58, 0.025, 0.26, { color: accent, top: shade(accent, 0.92), ao: false });
  b.box(0, G + 0.09, z - 0.05, 0.36, 0.02, 0.06, { color: P.wood, ao: false });
  ticketMachine(b, 0.36, 0.3, accent);
  signPylon(b, -0.38, 0.38, 0.34, accent);
  b.flat(0, G + 0.006, -0.25, 0.9, 0.4, P.grass, S.Grass);
  tree(b, 0.28, -0.25, TreeKind.Broadleaf, 0.55);
  bench(b, -0.2, -0.2);
};

export const tram_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const accent = pickColor(r, TRAM_ACCENT);
  // Uzun ön peron ve cam saçak
  edgePlatform(b, 1.92, 0.5, -1, 0.42, GLASS, 0.28, 0.45);
  b.box(0, G + 0.06, 0.12, 1.5, 0.2, 0.012, { color: GLASS_DARK, ao: false });
  stationBoard(b, 0, G + 0.25, 0.3, 0.6, accent);
  for (const x of [-0.75, 0.75]) ticketMachine(b, x, 0.2, accent);
  bench(b, -0.35, 0.22);
  bench(b, 0.35, 0.22);
  // Arka: küçük bilet gişesi ve yeşillik
  b.box(-0.55, G, -0.2, 0.5, 0.26, 0.3, { color: lin("#e9e4d9"), style: S.Windows, top: accent, vBase: G });
  signPylon(b, 0.15, -0.2, 0.38, accent);
  b.flat(0.6, G + 0.006, -0.22, 0.7, 0.4, P.grass, S.Grass);
  tree(b, 0.6, -0.22, TreeKind.Broadleaf, 0.6);
  lamp(b, 0.95, 0.05, 0.3);
};

export const tram_depot: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Asphalt);
  const wall = pickColor(r, ["#d9d4c7", "#c9ccce", "#e2d6c2"]);
  const accent = pickColor(r, TRAM_ACCENT);
  // Hangar (arka yarı): üç kapılı, beşik çatılı, çatıda ışıklık
  const hz = -0.35;
  const hd = 1.2;
  b.box(0, G, hz, 2.8, 0.5, hd, { color: wall, style: S.Industrial, skip: ["top"], vBase: G });
  b.gableRoof(0, G + 0.5, hz, 2.8, hd, 0.22, "x", lin("#6d7680"), wall, 0.03);
  b.box(0, G + 0.6, hz + 0.18, 2.2, 0.02, 0.16, { color: GLASS, style: S.Skylight, ao: false });
  for (const x of [-0.7, 0, 0.7]) {
    b.box(x, G, hz + hd / 2 + 0.004, 0.42, 0.36, 0.012, { color: lin("#4f565d"), style: S.Garage, ao: false });
    // Park hatları kapıdan ön kenara (ön karedeki tramvay rayına) uzanır.
    sidingZ(b, x, hz + hd / 2, 0.98);
  }
  b.box(0, G + 0.38, hz + hd / 2 + 0.01, 1.6, 0.06, 0.012, { color: accent, ao: false });
  // Katener direkleri
  for (const x of [-1.05, 1.05]) for (const z of [0.45, 0.85]) b.box(x, G, z, 0.02, 0.4, 0.02, { color: P.steelDark, ao: false });
  for (const z of [0.45, 0.85]) b.box(0, G + 0.4, z, 2.12, 0.012, 0.012, { color: P.steelDark, ao: false });
  // Yönetim binası ve çit
  b.box(1.2, G, 0.55, 0.36, 0.3, 0.4, { color: lin("#e9e4d9"), style: S.Windows, top: P.concreteDark, vBase: G });
  fence(b, -1.46, -0.98, 1.46, -0.98, P.steelDark, 0.07);
  lamp(b, -1.25, 0.6, 0.35);
};

// ───────────── Metro ─────────────

const METRO_ACCENT = ["#c25bd6", "#d8322e", "#2e6fae", "#e8a33a"];

export const metro_entrance: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const accent = pickColor(r, METRO_ACCENT);
  stairMouth(b, -0.08, 0.05, 0.36, 0.55, accent);
  signPylon(b, 0.34, 0.34, 0.4, accent);
  bench(b, 0.3, -0.3, "z");
  b.flat(-0.08, G + 0.006, -0.38, 0.7, 0.18, P.grass, S.Grass);
  tree(b, 0.36, -0.36, TreeKind.Bush, 0.55);
};

export const metro_transfer: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const accent = pickColor(r, METRO_ACCENT);
  // Ortada cam köşk: iki yönde peronlara inen salon, tonozlu cam çatı
  b.box(0, G, 0, 1.3, 0.36, 1.0, { color: GLASS, style: S.Office, top: P.white, vBase: G });
  vault(b, 0, G + 0.36, 0, 1.46, 1.12, 0.22, lin("#cfe0ea"), 8, S.Skylight);
  b.box(0, G + 0.27, 0.505, 0.7, 0.06, 0.012, { color: accent, style: S.Glow, ao: false });
  // Dört yandan girişler (iki eksende aktarma)
  stairMouth(b, 0, 1.05, 0.4, 0.5, accent);
  stairMouth(b, 0, -1.05, 0.4, 0.5, accent);
  for (const sx of [-1, 1]) {
    b.box(sx * 1.05, G, 0, 0.46, 0.22, 0.4, { color: GLASS_DARK, style: S.Office, top: P.white, vBase: G });
    b.box(sx * 1.05, G + 0.22, 0, 0.52, 0.025, 0.46, { color: accent, ao: false });
  }
  // Havalandırma kuleleri, tabela direkleri, meydan
  for (const [x, z] of [
    [-1.15, -1.15],
    [1.15, 1.15],
  ] as const) {
    b.box(x, G, z, 0.2, 0.26, 0.2, { color: P.concrete, top: P.steelDark, topStyle: S.Garage, ao: false });
  }
  signPylon(b, 0.62, 1.2, 0.46, accent);
  signPylon(b, -0.62, -1.2, 0.46, accent);
  for (const [x, z] of [
    [-1.15, 1.15],
    [1.15, -1.15],
  ] as const) tree(b, x, z, TreeKind.Broadleaf, 0.65);
  bench(b, -0.55, 0.75);
  bench(b, 0.55, -0.75);
  lamp(b, 0.75, 0.7, 0.34);
  lamp(b, -0.75, -0.7, 0.34);
};

export const metro_depot: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Asphalt);
  const wall = pickColor(r, ["#cfcac0", "#c9ccce", "#d8d2c4"]);
  const accent = pickColor(r, METRO_ACCENT);
  // Bakım hangarı (uzun, tonozlu)
  b.box(-0.45, G, -0.25, 2.9, 0.42, 1.1, { color: wall, style: S.Industrial, skip: ["top"], vBase: G });
  vault(b, -0.45, G + 0.42, -0.25, 2.9, 1.1, 0.24, lin("#6d7680"), 10, S.Industrial);
  for (const x of [-1.3, -0.45, 0.4]) b.box(x, G, 0.305, 0.5, 0.34, 0.012, { color: lin("#4f565d"), style: S.Garage, ao: false });
  b.box(-0.45, G + 0.35, 0.31, 1.0, 0.05, 0.012, { color: accent, ao: false });
  // Tünel rampası: hatlar yeraltındaki tünele iner (raylar yapının altından geçer)
  const rx = 1.45;
  b.flat(rx, G + 0.004, 0.2, 0.9, 1.3, lin("#3b3e42"), S.Asphalt);
  for (const sx of [-1, 1]) b.box(rx + sx * 0.46, G, 0.2, 0.06, 0.16, 1.3, { color: P.concreteDark, top: P.concrete, ao: false });
  b.box(rx, G, -0.5, 0.86, 0.3, 0.08, { color: P.concreteDark, top: P.concrete, ao: false });
  b.box(rx, G + 0.01, -0.455, 0.6, 0.22, 0.004, { color: lin("#141518"), ao: false });
  sidingZ(b, rx - 0.18, -0.42, 0.85);
  sidingZ(b, rx + 0.18, -0.42, 0.85);
  signPylon(b, 1.9, 0.85, 0.36, accent);
  fence(b, -1.96, 0.96, 0.95, 0.96, P.steelDark, 0.07);
  lamp(b, 0.95, 0.75, 0.36);
};

// ───────────── Demiryolu ─────────────

const RAIL_ROOF = ["#5f6a74", "#6b5f74", "#4f6a68"];

export const train_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const stone = pickColor(r, ["#e4d3b4", "#ddd0bd", "#ead9bd"]);
  const roof = pickColor(r, RAIL_ROOF);
  // Arka kenar boyunca peron: tren arsanın arkasındaki raya yanaşır.
  edgePlatform(b, 3.92, -1, 1, 0.5, roof, 0.3, 0.45);
  stationBoard(b, 0.9, G + 0.3, -0.72, 0.5, lin("#f7f3e8"));
  bench(b, -0.9, -0.62);
  bench(b, 0.0, -0.62);
  // İstasyon binası: taş gövde, cam tonoz, kanat kuleleri
  const hz = 0.3;
  b.box(0, G, hz, 2.0, 0.55, 0.7, { color: stone, style: S.Classical, top: P.concrete, vBase: G });
  vault(b, 0, G + 0.55, hz, 1.6, 0.7, 0.3, lin("#a9c3d3"), 10, S.Skylight);
  for (const x of [-1.0, 1.0]) b.box(x, G, hz, 0.24, 0.8, 0.74, { color: shade(stone, 0.95), style: S.Classical, top: lin("#5d524b"), vBase: G });
  b.box(0, G + 0.36, hz + 0.355, 0.2, 0.2, 0.01, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  // Binadan perona kapalı geçit
  b.box(-0.5, G, -0.35, 0.3, 0.26, 0.3, { color: GLASS, style: S.Office, top: P.concrete, vBase: G });
  // Taksi durağı ve meydan
  for (const x of [-1.6, -1.35, 1.35, 1.6]) if (r.chance(0.8)) car(b, x, 0.82, lin(r.pick(["#f0c34c", "#e8e4da", "#2f3238"])), "z");
  lamp(b, -0.6, 0.9, 0.3);
  lamp(b, 0.6, 0.9, 0.3);
  tree(b, 1.75, 0.2, TreeKind.Broadleaf, 0.6);
  tree(b, -1.75, 0.2, TreeKind.Broadleaf, 0.6);
};

export const intercity_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  const stone = pickColor(r, ["#e8dcc4", "#dcc9a8", "#e6d7bf"]);
  const roof = pickColor(r, RAIL_ROOF);
  // Uzun arka peron, çelik kemerli saçak
  edgePlatform(b, 4.92, -1, 1, 0.55, roof, 0.32, 0.5);
  for (let x = -2.2; x <= 2.21; x += 0.55) b.beam([x, G + 0.38, -0.98], [x, G + 0.5, -0.72], 0.012, P.steelDark);
  stationBoard(b, -1.2, G + 0.32, -0.7, 0.6, lin("#f7f3e8"));
  stationBoard(b, 1.2, G + 0.32, -0.7, 0.6, lin("#f7f3e8"));
  // Gar binası: taş cephe, saat kulesi, cam tonozlu bekleme salonu
  const hz = 0.32;
  b.box(0, G, hz, 3.2, 0.6, 0.66, { color: stone, style: S.Classical, top: P.concrete, vBase: G });
  vault(b, 0, G + 0.6, hz, 2.6, 0.66, 0.32, lin("#a9c3d3"), 12, S.Skylight);
  b.box(1.75, G, hz, 0.36, 1.25, 0.36, { color: shade(stone, 0.96), style: S.Classical, top: lin("#5d524b"), vBase: G });
  b.box(1.75, G + 1.25, hz, 0.4, 0.06, 0.4, { color: lin("#5d524b"), ao: false });
  for (const [dx, dz] of [
    [0, 0.185],
    [0.185, 0],
  ] as const) b.box(1.75 + dx, G + 1.05, hz + dz, dz ? 0.2 : 0.006, 0.2, dz ? 0.006 : 0.2, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  b.box(-1.75, G, hz, 0.36, 0.78, 0.6, { color: shade(stone, 0.94), style: S.Classical, top: lin("#5d524b"), vBase: G });
  b.box(0, G + 0.4, hz + 0.335, 0.9, 0.08, 0.012, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  b.box(0.8, G, -0.3, 0.3, 0.28, 0.32, { color: GLASS, style: S.Office, top: P.concrete, vBase: G });
  // Ön meydan: taksiler, ağaçlar
  for (let i = 0; i < 6; i++) if (r.chance(0.75)) car(b, -1.4 + i * 0.28, 0.85, lin(r.pick(["#f0c34c", "#e8e4da", "#2f3238", "#3c6fb8"])), "z");
  lamp(b, -2.1, 0.8, 0.34);
  lamp(b, 2.1, 0.8, 0.34);
  tree(b, -2.25, 0.2, TreeKind.Broadleaf, 0.6);
  tree(b, 2.25, 0.8, TreeKind.Broadleaf, 0.55);
};

export const hsr_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, lin("#d4d2cc"), S.Paving);
  const accent = pickColor(r, ["#6a6fe0", "#d8322e", "#2f8a8a"]);
  // Çok uzun arka peron, kanat biçimli beyaz saçak
  edgePlatform(b, 5.92, -1, 1, 0.55, P.white, 0.34, 0.6);
  b.box(0, G + 0.42, -0.62, 5.8, 0.012, 0.06, { color: accent, ao: false });
  stationBoard(b, -1.8, G + 0.34, -0.7, 0.7, lin("#eaf2ff"));
  stationBoard(b, 1.8, G + 0.34, -0.7, 0.7, lin("#eaf2ff"));
  // Gar: cam gövde, büyük kavisli çelik çatı
  const hz = 0.3;
  b.box(0, G, hz, 4.4, 0.5, 0.7, { color: GLASS, style: S.Office, top: P.concrete, vBase: G });
  vault(b, 0, G + 0.5, hz, 4.8, 1.0, 0.36, lin("#e8ecef"), 14, S.Skylight);
  b.box(0, G + 0.38, hz + 0.355, 1.4, 0.07, 0.012, { color: accent, style: S.Glow, ao: false });
  for (const x of [-1.6, 0, 1.6]) b.box(x, G, -0.32, 0.36, 0.3, 0.3, { color: GLASS_DARK, style: S.Office, top: P.white, vBase: G });
  // Ön meydan
  for (let i = 0; i < 8; i++) if (r.chance(0.7)) car(b, -2.6 + i * 0.3, 0.86, lin(r.pick(["#f0c34c", "#e8e4da", "#2f3238", "#d24c42"])), "z");
  for (const x of [-2.75, 2.75]) tree(b, x, 0.5, TreeKind.Broadleaf, 0.6);
  lamp(b, -1.2, 0.85, 0.34);
  lamp(b, 1.2, 0.85, 0.34);
};

export const rail_depot: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Asphalt);
  const wall = pickColor(r, ["#c9ccce", "#d9d4c7", "#c4b9a8"]);
  // Park hatları arka kenara (arkadaki demiryoluna) uzanır.
  for (const z of [-0.78, -0.42]) siding(b, z, -2.5, 2.5);
  // Bakım atölyesi (ön yarı): iki hatlı uzun hangar
  b.box(-0.6, G, 0.42, 3.6, 0.5, 0.9, { color: wall, style: S.Industrial, skip: ["top"], vBase: G });
  b.gableRoof(-0.6, G + 0.5, 0.42, 3.6, 0.9, 0.18, "x", lin("#6d7680"), wall, 0.03);
  b.box(-2.406, G, 0.42, 0.012, 0.38, 0.5, { color: lin("#4f565d"), style: S.Garage, ao: false });
  // Katener direkleri park hatları boyunca
  for (let x = -2.2; x <= 2.21; x += 1.1) {
    b.box(x, G, -0.98, 0.022, 0.42, 0.022, { color: P.steelDark, ao: false });
    b.box(x, G + 0.42, -0.6, 0.016, 0.016, 0.76, { color: P.steelDark, ao: false });
  }
  // Yönetim binası, yakıt/kum siloları
  b.box(1.75, G, 0.45, 0.8, 0.34, 0.6, { color: lin("#e9e4d9"), style: S.Windows, top: P.concreteDark, vBase: G });
  for (const x of [1.45, 1.65]) b.cylinder(x, G, -0.1, 0.07, 0.36, 8, lin("#b8bec4"), { top: P.steelDark });
  lamp(b, 2.3, 0.0, 0.4);
  lamp(b, -2.3, 0.0, 0.4);
  fence(b, -2.46, 0.98, 2.46, 0.98, P.steelDark, 0.07);
};
