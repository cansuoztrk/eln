import { TreeKind } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { lot, pickColor, S, shade, type ModelBuilder, type ModelFn } from "../kit";
import { bench, BRIGHT, car, fence, flagPole, lamp, P, tree, tube, vault } from "./common";

const G = 0.03;

/** Rıhtım duvarı: arsanın ön kenarından deniz tabanına iner. */
function quayWall(b: ModelBuilder, waterY: number, width: number, z: number): void {
  const y0 = waterY - 0.6;
  b.box(0, y0, z, width, G + 0.014 - y0, 0.1, { color: P.stoneDark, top: P.stone, ao: false });
}

function bollard(b: ModelBuilder, x: number, z: number): void {
  b.cylinder(x, G, z, 0.022, 0.05, 6, P.black, { top: P.steelDark });
}

/** Rıhtım vinci: bom +z yönünde denize uzanır. */
function gantryCrane(b: ModelBuilder, x: number, z: number, h: number, reach: number, col: RGB): void {
  const lx = 0.2;
  const lz = 0.26;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.box(x + sx * lx, G, z + sz * lz, 0.045, h, 0.045, { color: col, ao: false });
    b.box(x + sx * lx, G + h * 0.45, z, 0.045, 0.04, lz * 2, { color: col, ao: false });
    b.box(x + sx * lx, G, z, 0.08, 0.03, lz * 2 + 0.1, { color: P.steelDark, ao: false });
  }
  for (const sz of [-1, 1]) b.box(x, G + h - 0.05, z + sz * lz, lx * 2 + 0.045, 0.05, 0.045, { color: col, ao: false });
  const back = 0.45;
  b.box(x, G + h, z + (reach - back) / 2, 0.11, 0.06, reach + back, { color: col, ao: false });
  b.box(x, G + h + 0.06, z - back + 0.12, 0.16, 0.1, 0.2, { color: P.white, top: P.concrete, ao: false });
  b.box(x, G + h, z - 0.05, 0.04, 0.32, 0.04, { color: col, ao: false });
  b.beam([x, G + h + 0.32, z - 0.05], [x, G + h + 0.06, z + reach - 0.02], 0.014, col);
  b.beam([x, G + h + 0.32, z - 0.05], [x, G + h + 0.06, z - back + 0.02], 0.014, col);
  const tz = z + reach * 0.62;
  b.box(x, G + h - 0.045, tz, 0.13, 0.045, 0.1, { color: P.steelDark, ao: false });
  b.box(x, G + h * 0.45, tz, 0.01, h * 0.55 - 0.045, 0.01, { color: P.black, ao: false });
  b.box(x, G + h * 0.45 - 0.03, tz, 0.12, 0.03, 0.06, { color: P.yellow, ao: false });
}

const CONTAINER_COLORS = ["#c8473a", "#2f6db5", "#3f8f5a", "#e0a43a", "#8c8f94", "#2f8a8a", "#b4552f", "#e8e4da"];

function containerStack(b: ModelBuilder, x: number, z: number, levels: number, r: { pick<T>(l: readonly T[]): T }): void {
  for (let k = 0; k < levels; k++) {
    const col = lin(r.pick(CONTAINER_COLORS));
    b.box(x, G + k * 0.1, z, 0.25, 0.1, 0.1, { color: col, style: S.Containers, top: shade(col, 0.88), ao: false });
  }
}

export const ferry_terminal: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  quayWall(b, ctx.waterY, 1.96, 0.94);
  const accent = pickColor(r, ["#2e6fae", "#3aa38f", "#e05a4e", "#f0b63e"]);
  // Bekleme salonu: cam gövde ve dalga biçimli çatı
  b.box(-0.2, G, -0.4, 1.3, 0.42, 0.72, { color: lin("#a9c3d3"), style: S.Office, top: P.concrete, vBase: G });
  vault(b, -0.2, G + 0.42, -0.4, 1.46, 0.9, 0.15, P.white, 8);
  b.box(-0.2, G + 0.33, -0.035, 0.52, 0.06, 0.012, { color: accent, style: S.Glow, ao: false });
  b.box(0.72, G, -0.62, 0.3, 0.3, 0.3, { color: accent, top: P.white });
  // Yolcu yürüyüş yolu (saçaklı) → iskele
  const px = 0.42;
  const pw = 0.36;
  b.box(px, G + 0.26, 0.38, 0.42, 0.025, 0.62, { color: accent, ao: false });
  for (const z of [0.12, 0.62]) for (const sx of [-1, 1]) b.box(px + sx * 0.18, G, z, 0.025, 0.26, 0.025, { color: P.white, ao: false });
  // İskele: denize uzanan ahşap güverte ve kazıklar
  const deck = 0.0;
  const pz0 = 0.9;
  const pz1 = 1.95;
  b.box(px, deck - 0.05, (pz0 + pz1) / 2, pw, 0.07, pz1 - pz0, { color: P.wood, top: P.wood, topStyle: S.Planks, ao: false });
  const pileTop = deck - 0.05;
  const pileBottom = ctx.waterY - 0.5;
  for (let z = pz0 + 0.15; z < pz1; z += 0.3) {
    for (const sx of [-1, 1]) b.box(px + sx * (pw / 2 - 0.02), pileBottom, z, 0.035, pileTop - pileBottom, 0.035, { color: P.woodDark, ao: false });
  }
  fence(b, px - pw / 2 + 0.01, pz0, px - pw / 2 + 0.01, pz1, P.white, 0.05);
  b.box(px, deck + 0.02, pz1 - 0.16, pw, 0.2, 0.22, { color: P.white, top: accent, style: S.Windows, vBase: deck });
  for (const z of [1.25, 1.6]) bollard(b, px + pw / 2 - 0.03, z);
  for (const x of [-0.85, -0.45]) bollard(b, x, 0.86);
  // Bekleme alanı ve yeşillik
  bench(b, -0.6, 0.35);
  bench(b, -0.2, 0.35);
  lamp(b, 0.05, 0.6, 0.3);
  tree(b, -0.85, 0.55, TreeKind.Palm, 0.65);
  flagPole(b, 0.85, 0.1, lin("#d8322e"), 0.6);
};

export const port: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Asphalt);
  quayWall(b, ctx.waterY, 2.96, 1.44);
  // Ambar
  b.box(0.85, G, -0.85, 1.1, 0.42, 1.0, { color: lin("#c9ccce"), style: S.Industrial, skip: ["top"], vBase: G });
  b.gableRoof(0.85, G + 0.42, -0.85, 1.1, 1.0, 0.16, "x", lin("#6d7680"), lin("#c9ccce"), 0.03);
  for (const x of [0.6, 1.1]) b.box(x, G, -0.35 + 0.004, 0.3, 0.3, 0.012, { color: lin("#8e979f"), style: S.Garage, ao: false });
  // Konteyner istifleri
  const rows = ctx.level >= 2 ? [-1.15, -0.85, -0.55, -0.25, 0.05] : [-1.15, -0.85, -0.55, -0.25];
  for (const z of rows) {
    for (let i = 0; i < 4; i++) {
      const x = -1.25 + i * 0.3;
      containerStack(b, x, z, 1 + Math.floor(r.float() * 3), r);
    }
  }
  // Rıhtım vinçleri (bom denize uzanır)
  const craneCol = pickColor(r, ["#e0a43a", "#d24c42", "#2f6db5"]);
  gantryCrane(b, -0.75, 0.95, 0.95, 1.25, craneCol);
  if (ctx.level >= 2) gantryCrane(b, 0.45, 0.95, 0.95, 1.25, craneCol);
  else containerStack(b, 0.45, 0.6, 2, r);
  // Tır ve rıhtım ayrıntıları
  b.box(0.2, 0.035, 0.0, 0.11, 0.09, 0.3, { color: pickColor(r, BRIGHT), ao: false });
  containerStack(b, 0.2, 0.06, 1, r);
  for (const x of [-1.3, -0.2, 0.9, 1.3]) bollard(b, x, 1.36);
  lamp(b, -0.15, 0.7, 0.45);
  lamp(b, 1.2, 0.5, 0.45);
  fence(b, -1.46, -1.46, 1.46, -1.46, P.steelDark, 0.08);
};

export const bus_stop: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const accent = pickColor(r, ["#2e6fae", "#e05a4e", "#3aa38f", "#f0b63e"]);
  // Durak sığınağı (ön cephe yola bakar)
  const z = 0.22;
  b.box(0, G, z - 0.1, 0.52, 0.25, 0.012, { color: lin("#9fb8c9"), ao: false });
  for (const sx of [-1, 1]) b.box(sx * 0.26, G, z, 0.012, 0.25, 0.2, { color: lin("#9fb8c9"), ao: false });
  b.box(0, G + 0.25, z, 0.58, 0.025, 0.26, { color: accent, top: shade(accent, 0.92), ao: false });
  b.box(0, G + 0.05, z - 0.06, 0.4, 0.02, 0.06, { color: P.wood, ao: false });
  b.box(0.2, G + 0.06, z - 0.093, 0.09, 0.13, 0.008, { color: lin("#fff2c0"), style: S.Glow, ao: false });
  // Durak tabelası
  b.box(-0.36, G, 0.38, 0.015, 0.32, 0.015, { color: P.steelDark, ao: false });
  b.box(-0.36, G + 0.28, 0.38, 0.09, 0.09, 0.014, { color: accent, style: S.Glow, ao: false });
  b.flat(0, G + 0.006, -0.3, 0.9, 0.36, P.grass, S.Grass);
  tree(b, 0.25, -0.3, TreeKind.Broadleaf, 0.6);
  b.cylinder(-0.3, G, -0.08, 0.03, 0.08, 8, P.steelDark);
};

/** Ray hattı (x boyunca): balast + traversler + iki ray. */
function track(b: ModelBuilder, z: number, x0: number, x1: number): void {
  const y = G + 0.008;
  b.quad([x0, y, z + 0.13], [x1, y, z + 0.13], [x1, y, z - 0.13], [x0, y, z - 0.13], lin("#7b6a58"), S.Planks, [
    [0.26, x0],
    [0.26, x1],
    [0, x1],
    [0, x0],
  ]);
  for (const dz of [-0.055, 0.055]) b.box((x0 + x1) / 2, y, z + dz, x1 - x0, 0.016, 0.014, { color: P.steel, top: lin("#d4d8dc"), ao: false });
}

export const train_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const stone = pickColor(r, ["#e4d3b4", "#ddd0bd", "#ead9bd"]);
  // Raylar ve peron (arka tarafta)
  track(b, -0.78, -1.98, 1.98);
  track(b, -0.18, -1.98, 1.98);
  b.box(0, G, -0.48, 3.6, 0.07, 0.24, { color: P.concrete, top: lin("#d7d2c8"), ao: false });
  b.box(0, G + 0.07, -0.48 + 0.11, 3.6, 0.002, 0.02, { color: P.yellow, ao: false });
  for (let x = -1.6; x <= 1.61; x += 0.4) b.box(x, G + 0.07, -0.48, 0.025, 0.26, 0.025, { color: P.steelDark, ao: false });
  b.box(0, G + 0.33, -0.48, 3.4, 0.025, 0.42, { color: lin("#5f6a74"), top: lin("#7d8a95"), ao: false });
  // İstasyon binası: taş gövde, cam tonoz
  const hz = 0.48;
  b.box(0, G, hz, 2.0, 0.55, 0.62, { color: stone, style: S.Classical, top: P.concrete, vBase: G });
  vault(b, 0, G + 0.55, hz, 1.6, 0.62, 0.3, lin("#a9c3d3"), 10, S.Skylight);
  for (const x of [-1.0, 1.0]) b.box(x, G, hz, 0.24, 0.8, 0.66, { color: shade(stone, 0.95), style: S.Classical, top: lin("#5d524b"), vBase: G });
  b.box(0, G + 0.36, hz + 0.315, 0.2, 0.2, 0.01, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  // Yaya köprüsü (binadan perona)
  b.box(-1.0, G + 0.45, -0.02, 0.18, 0.12, 0.6, { color: lin("#9fb8c9"), style: S.Office, top: P.concrete, vBase: G });
  // Taksi durağı ve meydan
  for (const x of [-1.6, -1.35, 1.35, 1.6]) if (r.chance(0.8)) car(b, x, 0.82, lin(r.pick(["#f0c34c", "#e8e4da", "#2f3238"])), "z");
  lamp(b, -0.6, 0.9, 0.3);
  lamp(b, 0.6, 0.9, 0.3);
  tree(b, 1.75, 0.3, TreeKind.Broadleaf, 0.6);
  tree(b, -1.75, 0.3, TreeKind.Broadleaf, 0.6);
};

export const metro_station: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const accent = pickColor(r, ["#d8322e", "#2e6fae", "#e8a33a"]);
  // Cam giriş köşkü ve inen merdiven
  b.box(-0.35, G, -0.08, 0.56, 0.3, 0.46, { color: lin("#a9c3d3"), style: S.Office, skip: ["front"], top: P.white, vBase: G });
  b.box(-0.35, G + 0.3, -0.06, 0.62, 0.03, 0.54, { color: P.white, ao: false });
  b.flat(-0.35, G + 0.004, 0.0, 0.4, 0.34, lin("#2a2c30"), S.Garage);
  // "M" tabelalı direk
  b.box(0.3, G, 0.3, 0.025, 0.42, 0.025, { color: P.steelDark, ao: false });
  b.box(0.3, G + 0.4, 0.3, 0.12, 0.12, 0.12, { color: accent, style: S.Glow, ao: false });
  // Havalandırma ızgarası
  b.box(0.55, G, -0.25, 0.4, 0.06, 0.22, { color: P.concrete, top: P.steelDark, topStyle: S.Garage, ao: false });
  bench(b, 0.2, -0.05);
  tree(b, 0.82, 0.2, TreeKind.Broadleaf, 0.55);
  tree(b, -0.85, 0.3, TreeKind.Bush, 0.6);
};

/** Yolcu uçağı (burun +z). */
function airplane(b: ModelBuilder, x: number, z: number, y: number, tail: RGB): void {
  const body = P.white;
  tube(b, [x, y, z - 0.42], [x, y, z + 0.42], 0.055, 8, body);
  tube(b, [x, y, z + 0.42], [x, y - 0.005, z + 0.56], 0.055, 8, body, 0.008);
  tube(b, [x, y, z - 0.42], [x, y + 0.03, z - 0.6], 0.055, 8, body, 0.012);
  // Kanatlar (ok açılı)
  for (const sx of [-1, 1]) {
    b.quad([x, y - 0.01, z + 0.12], [x + sx * 0.5, y + 0.01, z - 0.12], [x + sx * 0.5, y + 0.01, z - 0.2], [x, y - 0.01, z - 0.1], lin("#d9dde1"));
    b.quad([x, y + 0.02, z - 0.42], [x + sx * 0.2, y + 0.03, z - 0.52], [x + sx * 0.2, y + 0.03, z - 0.57], [x, y + 0.02, z - 0.5], lin("#d9dde1"));
    tube(b, [x + sx * 0.2, y - 0.04, z + 0.06], [x + sx * 0.2, y - 0.04, z - 0.08], 0.025, 6, lin("#b8bec4"));
  }
  // Dikey kuyruk
  b.quad([x, y + 0.03, z - 0.4], [x, y + 0.03, z - 0.58], [x, y + 0.24, z - 0.62], [x, y + 0.24, z - 0.52], tail);
  b.box(x, y + 0.005, z + 0.41, 0.07, 0.015, 0.05, { color: lin("#2b3440"), ao: false });
}

export const airport: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, lin("#7da35a"), S.Grass);
  const asphalt = P.asphalt;
  // Pist (x boyunca): şerit çizgileri gölgelendiricide
  const rz = -1.5;
  const rx0 = -3.85;
  const rx1 = 3.85;
  const ry = G + 0.008;
  b.quad([rx0, ry, rz + 0.45], [rx1, ry, rz + 0.45], [rx1, ry, rz - 0.45], [rx0, ry, rz - 0.45], lin("#3b3e42"), S.Runway, [
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ]);
  // Taksi yolu ve bağlantılar
  b.flat(0, G + 0.006, -0.62, 7.0, 0.26, asphalt, S.Asphalt);
  for (const x of [-3.3, 0, 3.3]) b.flat(x, G + 0.006, -0.9, 0.26, 0.3, asphalt, S.Asphalt);
  // Apron
  b.flat(-0.5, G + 0.006, 0.3, 5.2, 1.1, lin("#5a5d62"), S.Asphalt);
  // Terminal: cam gövde, kavisli çatı
  const tz = 1.35;
  b.box(-0.5, G, tz, 4.6, 0.5, 0.8, { color: lin("#a9c3d3"), style: S.Office, top: P.concrete, vBase: G });
  vault(b, -0.5, G + 0.5, tz, 4.8, 0.98, 0.2, P.white, 8);
  b.box(-0.5, G + 0.36, tz + 0.405, 1.0, 0.07, 0.012, { color: lin("#5b9cf0"), style: S.Glow, ao: false });
  // Yolcu köprüleri
  for (const x of [-2.2, -0.5, 1.2]) {
    b.box(x, G + 0.16, 0.785, 0.09, 0.09, 0.33, { color: lin("#d9dde1"), top: P.white, ao: false });
    b.box(x, G, 0.68, 0.03, 0.16, 0.03, { color: P.steelDark, ao: false });
  }
  airplane(b, -2.2, 0.05, G + 0.12, pickColor(r, ["#d8322e", "#2e6fae", "#3aa38f"]));
  airplane(b, 1.2, 0.05, G + 0.12, pickColor(r, ["#e8a33a", "#8c6cc4", "#d8322e"]));
  // Kontrol kulesi
  const cx = 3.2;
  const cz = 1.3;
  b.cylinder(cx, G, cz, 0.12, 1.55, 10, P.concrete, { r2: 0.09, capTop: false });
  b.cylinder(cx, G + 1.55, cz, 0.2, 0.16, 10, lin("#5d8fae"), { r2: 0.24, top: P.white });
  b.cylinder(cx, G + 1.71, cz, 0.25, 0.04, 10, P.white);
  b.box(cx, G + 1.75, cz, 0.015, 0.2, 0.015, { color: P.steel, ao: false });
  b.box(cx, G + 1.95, cz, 0.03, 0.03, 0.03, { color: lin("#e23b35"), style: S.Glow, ao: false });
  // Hangar
  vault(b, 2.9, G, 0.0, 1.1, 0.95, 0.5, lin("#c9ccce"), 10, S.Industrial);
  b.box(2.345, G, 0.0, 0.01, 0.36, 0.7, { color: lin("#8e979f"), style: S.Garage, ao: false });
  // Otopark
  b.flat(-0.5, G + 0.006, 2.12, 4.6, 0.6, asphalt, S.Asphalt);
  const cols = ["#d24c42", "#3c6fb8", "#e8e4da", "#2f3238", "#6fae58", "#f0c34c"];
  for (let i = 0; i < 14; i++) if (r.chance(0.7)) car(b, -2.6 + i * 0.3, 2.12, pickColor(r, cols), "z");
  for (const x of [-3.5, 3.6]) tree(b, x, 2.1, TreeKind.Broadleaf, 0.7);
};
