import { TreeKind } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { lot, pickColor, S, shade, type ModelBuilder, type ModelFn } from "../kit";
import { fence, lamp, P, tree, tube, vault } from "./common";
import { truck } from "./public";

const G = 0.03;

/** Rüzgâr türbinlerinin hepsi aynı yöne (batıdan esen rüzgâra) bakar. */
export const WIND_YAW = -Math.PI / 2;

function perimeterFence(b: ModelBuilder, w: number, d: number, gap = 0.5): void {
  const x = w / 2 - 0.06;
  const z = d / 2 - 0.06;
  fence(b, -x, -z, x, -z, P.steelDark, 0.08);
  fence(b, -x, -z, -x, z, P.steelDark, 0.08);
  fence(b, x, -z, x, z, P.steelDark, 0.08);
  fence(b, -x, z, -gap / 2, z, P.steelDark, 0.08);
  fence(b, gap / 2, z, x, z, P.steelDark, 0.08);
}

function bandedChimney(b: ModelBuilder, x: number, z: number, h: number, r: number): void {
  const n = 6;
  const red = lin("#c8473a");
  const white = lin("#efece6");
  for (let k = 0; k < n; k++) {
    const r0 = r * (1 - (k / n) * 0.3);
    const r1 = r * (1 - ((k + 1) / n) * 0.3);
    b.cylinder(x, G + (k * h) / n, z, r0, h / n, 12, k % 2 ? white : red, { r2: r1, capTop: k === n - 1, top: lin("#2a2c30") });
  }
}

function coolingTower(b: ModelBuilder, x: number, z: number, s: number): void {
  b.lathe(
    x,
    G,
    z,
    [
      [0.62 * s, 0],
      [0.52 * s, 0.4 * s],
      [0.43 * s, 0.85 * s],
      [0.42 * s, 1.05 * s],
      [0.45 * s, 1.25 * s],
      [0.49 * s, 1.38 * s],
    ],
    20,
    lin("#c9c5bc"),
    S.Plain,
    lin("#dedad2"),
  );
  // Ayak sırası (tabanda açıklık)
  b.cylinder(x, G, z, 0.63 * s, 0.05, 20, lin("#8f8b82"), { capTop: false });
  b.disc(x, G + 0.06, z, 0.6 * s, 20, lin("#5e6a6a"), S.Water);
}

function transformerYard(b: ModelBuilder, x: number, z: number): void {
  b.flat(x, G + 0.005, z, 0.9, 0.7, lin("#9c978c"));
  for (const dx of [-0.25, 0.05, 0.35]) {
    b.box(x + dx, G, z + 0.1, 0.16, 0.14, 0.12, { color: lin("#8a949c"), top: lin("#6f7880") });
    for (const sx of [-1, 0, 1]) b.cylinder(x + dx + sx * 0.05, G + 0.14, z + 0.1, 0.012, 0.06, 5, lin("#d8c8a0"));
  }
  for (const dx of [-0.35, 0.4]) {
    b.box(x + dx, G, z - 0.22, 0.03, 0.4, 0.03, { color: P.steel, ao: false });
    b.box(x + dx, G + 0.38, z - 0.22, 0.24, 0.02, 0.02, { color: P.steel, ao: false });
  }
  b.box(x + 0.02, G + 0.38, z - 0.22, 0.75, 0.008, 0.008, { color: P.black, ao: false });
}

export const power_plant: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Paving);
  const hall = pickColor(r, ["#d4d6d8", "#d9d2c4", "#c9d0d6"]);
  // Türbin binası ve kazan dairesi
  b.box(-0.55, G, -0.75, 1.8, 0.66, 1.0, { color: hall, style: S.Industrial, skip: ["top"], vBase: G });
  b.gableRoof(-0.55, G + 0.66, -0.75, 1.8, 1.0, 0.14, "x", lin("#6d7680"), hall, 0.03);
  b.box(0.6, G, -0.8, 0.6, 1.05, 0.8, { color: shade(hall, 0.92), style: S.Industrial, top: P.concreteDark, vBase: G });
  for (const x of [-1.1, -0.5, 0.0]) b.box(x, G, -0.25 + 0.006, 0.3, 0.32, 0.012, { color: lin("#8e979f"), style: S.Garage, ao: false });
  // Bacalar
  bandedChimney(b, 1.35, -1.05, 2.3, 0.13);
  bandedChimney(b, 1.35, -0.5, 2.3, 0.13);
  // Soğutma kulesi (kombine çevrimde ikinci kule)
  coolingTower(b, -1.3, 0.8, 1.0);
  if (ctx.level >= 2) {
    coolingTower(b, -0.05, 0.85, 0.95);
    transformerYard(b, 1.35, 0.85);
  } else {
    transformerYard(b, 0.3, 0.85);
    b.flat(1.35, G + 0.005, 0.85, 0.7, 0.8, lin("#9c978c"));
  }
  // Borular
  tube(b, [-0.9, G + 0.5, -0.24], [-1.1, G + 0.5, 0.25], 0.04, 6, P.steel);
  tube(b, [0.3, G + 0.6, -0.4], [0.9, G + 0.6, -0.4], 0.035, 6, P.steel);
  b.box(-0.2, G, 0.25, 0.05, 0.5, 0.05, { color: P.steelDark, ao: false });
  perimeterFence(b, 4, 3, 0.6);
  lamp(b, 0.3, 1.3, 0.4);
};

export const solar_farm: ModelFn = (b, ctx) => {
  lot(b, ctx, lin("#a9a487"), S.Plain);
  const panel = lin("#26365a");
  for (let row = 0; row < 5; row++) {
    const z = -1.1 + row * 0.5;
    const x0 = -1.3;
    const x1 = row === 4 ? 0.55 : 1.3;
    const yl = G + 0.07;
    const yh = G + 0.25;
    b.quad([x0, yl, z + 0.16], [x1, yl, z + 0.16], [x1, yh, z - 0.16], [x0, yh, z - 0.16], panel, S.Solar);
    for (let x = x0 + 0.15; x < x1; x += 0.5) {
      b.box(x, G, z + 0.1, 0.02, 0.08, 0.02, { color: P.steel, ao: false });
      b.box(x, G, z - 0.1, 0.02, 0.22, 0.02, { color: P.steel, ao: false });
    }
  }
  // İnverter kulübesi
  b.box(1.0, G, 0.9, 0.36, 0.22, 0.3, { color: P.offWhite, top: P.concrete });
  b.box(1.0, G + 0.12, 1.052, 0.12, 0.05, 0.01, { color: lin("#7ad08a"), style: S.Glow, ao: false });
  perimeterFence(b, 3, 3, 0.4);
};

export const wind_turbine: ModelFn = (b, ctx) => {
  lot(b, ctx, P.grass, S.Grass);
  b.flat(0, G + 0.005, 0, 0.42, 0.42, lin("#a9a487"));
  const H = 2.05;
  b.cylinder(0, G, 0, 0.065, H, 10, lin("#eeeeea"), { r2: 0.035, capTop: false, ao: true });
  // Gövde başlığı rüzgâra döner; pervane ayrı ve canlı döner
  const yaw = WIND_YAW - (b.rotation * Math.PI) / 2;
  b.withYaw(yaw, 0, 0, () => {
    b.box(0, G + H - 0.03, -0.04, 0.1, 0.1, 0.3, { color: lin("#eeeeea"), top: lin("#e4e4df"), ao: false });
    b.addAnimated("rotor", 0, G + H + 0.02, 0.13, 0, 1, 1.3);
  });
  b.box(0.3, G, 0.3, 0.14, 0.12, 0.12, { color: lin("#b9bec3"), top: lin("#9aa2a9") });
};

function clarifier(b: ModelBuilder, x: number, z: number, rad: number): void {
  b.cylinder(x, G, z, rad, 0.12, 20, lin("#c9c5bc"), { capTop: false });
  b.disc(x, G + 0.1, z, rad - 0.01, 20, P.water, S.Water);
  b.cylinder(x, G + 0.1, z, 0.06, 0.06, 8, P.steel);
  b.box(x + rad / 2, G + 0.14, z, rad, 0.025, 0.06, { color: P.steel, ao: false });
}

export const water_treatment: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.concrete, S.Paving);
  clarifier(b, -0.75, -0.7, 0.45);
  clarifier(b, -0.75, 0.45, 0.45);
  // Havalandırma havuzları
  const bx = 0.55;
  const bz = -0.6;
  b.box(bx, G, bz, 1.2, 0.1, 0.8, { color: lin("#c9c5bc"), top: lin("#c9c5bc") });
  for (const dz of [-0.2, 0.2]) b.flat(bx, G + 0.104, bz + dz, 1.1, 0.34, lin("#4f8f8a"), S.Water);
  b.box(bx, G + 0.1, bz, 1.2, 0.03, 0.04, { color: lin("#c9c5bc"), ao: false });
  // Kontrol binası
  b.box(0.65, G, 0.65, 0.8, 0.36, 0.5, { color: pickColor(r, ["#e9ecef", "#e4e0d6"]), style: S.Windows, top: P.concrete, vBase: G });
  b.box(0.65, G + 0.2, 0.9 + 0.004, 0.3, 0.05, 0.01, { color: lin("#5bc0f0"), style: S.Glow, ao: false });
  // Borular
  tube(b, [-0.3, G + 0.08, -0.7], [-0.05, G + 0.08, -0.7], 0.03, 6, lin("#3d74bb"));
  tube(b, [-0.75, G + 0.08, -0.25], [-0.75, G + 0.08, 0.0], 0.03, 6, lin("#3d74bb"));
  tube(b, [0.2, G + 0.08, 0.4], [0.2, G + 0.08, -0.2], 0.03, 6, lin("#3d74bb"));
  perimeterFence(b, 3, 3, 0.5);
  tree(b, 1.25, 1.25, TreeKind.Broadleaf, 0.55);
  lamp(b, 0.1, 1.2, 0.3);
};

function pile(b: ModelBuilder, x: number, z: number, rad: number, h: number, col: RGB): void {
  b.lathe(
    x,
    G,
    z,
    [
      [rad, 0],
      [rad * 0.7, h * 0.55],
      [rad * 0.3, h * 0.9],
      [0, h],
    ],
    10,
    col,
  );
}

function skip(b: ModelBuilder, x: number, z: number, col: RGB, fill: RGB): void {
  b.box(x, G, z, 0.3, 0.1, 0.16, { color: col, skip: ["top"], ao: false });
  b.flat(x, G + 0.08, z, 0.28, 0.14, fill);
}

export const waste: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, lin("#a7a39a"), S.Paving);
  // Ayrıştırma tesisi (tonoz çatılı)
  vault(b, -0.55, G, -0.65, 1.7, 1.1, 0.5, lin("#aab3ba"), 10, S.Industrial);
  b.box(0.305, G, -0.65, 0.012, 0.34, 0.6, { color: lin("#8e979f"), style: S.Garage, ao: false });
  // Ayrıştırılmış yığınlar: cam, kâğıt, metal
  pile(b, 0.95, -1.0, 0.3, 0.26, lin("#5d9e6a"));
  pile(b, 1.0, -0.3, 0.32, 0.24, lin("#d8c8a0"));
  pile(b, 0.45, 0.3, 0.28, 0.2, lin("#8f9499"));
  // Bant konveyör
  b.beam([0.31, G + 0.25, -0.9], [0.8, G + 0.32, -1.0], 0.06, P.steelDark);
  // Konteynerler
  skip(b, -1.05, 0.55, lin("#3d74bb"), lin("#d8c8a0"));
  skip(b, -0.65, 0.55, lin("#4fa063"), lin("#5d9e6a"));
  skip(b, -0.25, 0.55, lin("#f0c34c"), lin("#c9c5bc"));
  truck(b, -0.6, 1.0, lin("#4fa063"), "x", 0.32, lin("#e8e4da"));
  perimeterFence(b, 3, 3, 0.6);
  for (const x of [-1.25, 1.25]) tree(b, x, 1.25, r.chance(0.5) ? TreeKind.Cypress : TreeKind.Broadleaf, 0.7);
  lamp(b, 0.3, 1.0, 0.3);
};

export const water_tower: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  const tank = pickColor(r, ["#dfe8ee", "#e8eef2", "#cfe0ea"]);
  const H = 1.0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.beam([sx * 0.26, G, sz * 0.26], [sx * 0.15, G + H, sz * 0.15], 0.035, P.steel);
    }
    b.beam([sx * 0.22, G + 0.3, -0.22], [sx * 0.19, G + 0.65, 0.19], 0.015, P.steel);
    b.beam([-0.22, G + 0.3, sx * 0.22], [0.19, G + 0.65, sx * 0.19], 0.015, P.steel);
  }
  b.lathe(
    0,
    G + H,
    0,
    [
      [0.04, -0.06],
      [0.22, 0.06],
      [0.32, 0.18],
      [0.32, 0.46],
      [0.27, 0.55],
      [0.13, 0.62],
      [0, 0.64],
    ],
    16,
    tank,
  );
  b.box(0, G + H + 0.3, 0.322, 0.2, 0.06, 0.01, { color: lin("#3d74bb"), ao: false });
  b.box(0.3, G, 0.3, 0.14, 0.16, 0.14, { color: P.offWhite, top: lin("#5d524b") });
};

/** Kuyu başı: beton bilezik, dikey boru ve vana çarkı. */
function wellhead(b: ModelBuilder, x: number, z: number): void {
  b.cylinder(x, G, z, 0.16, 0.06, 12, lin("#b9b5ac"), { top: lin("#a39f96") });
  b.cylinder(x, G + 0.06, z, 0.05, 0.22, 8, lin("#3d74bb"), { top: lin("#2f5f99") });
  b.cylinder(x, G + 0.2, z, 0.085, 0.015, 10, lin("#c8473a"), { capTop: true });
  b.cylinder(x, G + 0.2, z, 0.012, 0.05, 5, P.steelDark);
}

export const water_pump: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  b.flat(-0.25, G + 0.004, -0.2, 1.3, 1.25, lin("#b3afa5"), S.Paving);
  // Pompa binası: penceri, düz çatılı, ön yüzünde mavi şerit
  const wall = pickColor(r, ["#e9ecef", "#e4e0d6", "#dfe6dc"]);
  b.box(-0.4, G, -0.42, 0.8, 0.42, 0.62, { color: wall, style: S.Windows, top: P.concrete, vBase: G });
  b.box(-0.4, G + 0.42, -0.42, 0.86, 0.04, 0.68, { color: shade(wall, 0.82), ao: false });
  b.box(-0.4, G + 0.3, -0.42 + 0.312, 0.5, 0.05, 0.01, { color: lin("#3d74bb"), ao: false });
  b.box(-0.62, G, -0.42 + 0.312, 0.18, 0.26, 0.012, { color: lin("#6f7880"), style: S.Garage, ao: false });
  // Kuyular ve bina arasındaki borular
  wellhead(b, 0.5, -0.55);
  wellhead(b, 0.5, 0.05);
  tube(b, [0.5, G + 0.12, -0.55], [0.01, G + 0.12, -0.55], 0.03, 6, lin("#3d74bb"));
  tube(b, [0.5, G + 0.12, 0.05], [0.25, G + 0.12, 0.05], 0.03, 6, lin("#3d74bb"));
  tube(b, [0.25, G + 0.12, 0.05], [0.25, G + 0.12, -0.3], 0.03, 6, lin("#3d74bb"));
  tube(b, [0.25, G + 0.12, -0.3], [0.01, G + 0.12, -0.3], 0.03, 6, lin("#3d74bb"));
  // Basınç tankı ve şebekeye inen boru
  b.lathe(
    -0.45,
    G,
    0.45,
    [
      [0.2, 0],
      [0.2, 0.36],
      [0.15, 0.44],
      [0, 0.47],
    ],
    14,
    lin("#dfe8ee"),
  );
  b.box(-0.45, G + 0.18, 0.45 + 0.2, 0.12, 0.06, 0.01, { color: lin("#3d74bb"), ao: false });
  tube(b, [-0.45, G + 0.1, 0.25], [-0.45, G + 0.1, -0.1], 0.03, 6, lin("#3d74bb"));
  tube(b, [-0.25, G + 0.1, 0.45], [-0.25, G - 0.02, 0.85], 0.03, 6, lin("#3d74bb"));
  perimeterFence(b, 2, 2, 0.45);
  tree(b, 0.72, 0.72, r.chance(0.5) ? TreeKind.Broadleaf : TreeKind.Cypress, 0.5);
  lamp(b, 0.1, 0.55, 0.3);
};
