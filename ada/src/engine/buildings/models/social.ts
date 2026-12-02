import { TreeKind, type TreeKindId } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { lot, pickColor, S, shade, type ModelBuilder, type ModelFn } from "../kit";
import { bench, BRIGHT, fence, field, flagPole, lamp, P, parapet, tree, umbrella, vault } from "./common";
import { fountain, statue } from "./public";

const G = 0.03;

function flowerBed(b: ModelBuilder, x: number, z: number, w: number, d: number, col: RGB): void {
  b.box(x, G, z, w, 0.04, d, { color: P.stoneDark, top: P.grassDark, ao: false });
  b.box(x, G + 0.04, z, w * 0.8, 0.02, d * 0.8, { color: col, top: col, ao: false });
}

function gazebo(b: ModelBuilder, x: number, z: number, roof: RGB): void {
  b.cylinder(x, G, z, 0.2, 0.03, 8, P.stone);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(x + Math.cos(a) * 0.16, G + 0.03, z + Math.sin(a) * 0.16, 0.02, 0.2, 0.02, { color: P.white, ao: false });
  }
  b.cylinder(x, G + 0.23, z, 0.22, 0.02, 8, P.white);
  b.cone(x, G + 0.25, z, 0.24, 0.14, 8, roof);
}

export const park: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.grass, S.Grass);
  const variant = r.int(0, 2);
  // Yollar
  b.flat(0, G + 0.004, 0.5, 0.18, 1.0, P.pavingWarm, S.Paving);
  b.flat(0, G + 0.004, -0.1, 1.9, 0.16, P.pavingWarm, S.Paving);
  if (variant === 0) {
    // Gölet
    b.disc(-0.45, G + 0.006, -0.55, 0.32, 16, P.water, S.Water);
    b.cylinder(-0.45, G - 0.01, -0.55, 0.34, 0.025, 16, P.stone, { top: P.stone, capTop: false });
    gazebo(b, 0.5, -0.55, pickColor(r, ["#b9553a", "#3f7f87", "#5d524b"]));
  } else if (variant === 1) {
    fountain(b, 0, -0.1, 0.24);
    flowerBed(b, -0.55, -0.6, 0.5, 0.3, pickColor(r, BRIGHT));
    flowerBed(b, 0.55, -0.6, 0.5, 0.3, pickColor(r, BRIGHT));
  } else {
    gazebo(b, 0, -0.55, pickColor(r, ["#b9553a", "#3f7f87"]));
    // Oyun alanı
    b.flat(0.55, G + 0.005, -0.55, 0.5, 0.45, P.sand);
    b.box(0.5, G, -0.6, 0.1, 0.14, 0.1, { color: P.yellow, top: P.red });
  }
  // Ağaçlar (karışık türler)
  const kinds: TreeKindId[] = [TreeKind.Broadleaf, TreeKind.Broadleaf, TreeKind.Cypress, TreeKind.Olive, TreeKind.Pine];
  for (const [x, z] of [
    [-0.75, 0.3],
    [-0.4, 0.75],
    [0.42, 0.72],
    [0.78, 0.25],
    [-0.82, -0.82],
    [0.85, -0.85],
  ] as const) {
    tree(b, x + r.range(-0.06, 0.06), z + r.range(-0.06, 0.06), r.pick(kinds), r.range(0.6, 0.85));
  }
  bench(b, -0.2, 0.5, "z");
  bench(b, 0.2, 0.25, "z");
  lamp(b, 0.15, 0.85, 0.26);
  lamp(b, -0.15, -0.25, 0.26);
};

export const beach: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.sand, S.Plain);
  // Ahşap yürüyüş yolu ve büfe
  b.box(0, G, -0.75, 1.9, 0.02, 0.22, { color: P.wood, top: P.wood, topStyle: S.Planks, ao: false });
  b.box(-0.55, G, -0.4, 0.4, 0.22, 0.3, { color: P.wood, top: P.wood });
  b.cone(-0.55, G + 0.22, -0.4, 0.33, 0.16, 8, lin("#c9a55a"));
  b.box(-0.55, G + 0.14, -0.245, 0.3, 0.04, 0.012, { color: pickColor(r, BRIGHT), style: S.Glow, ao: false });
  // Cankurtaran kulesi
  const lx = 0.7;
  const lz = -0.35;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(lx + sx * 0.07, G, lz + sz * 0.07, 0.02, 0.28, 0.02, { color: P.white, ao: false });
  b.box(lx, G + 0.28, lz, 0.2, 0.12, 0.2, { color: lin("#e05a4e"), top: P.white });
  b.pyramid(lx, G + 0.4, lz, 0.24, 0.24, 0.07, P.white);
  flagPole(b, lx + 0.18, lz, lin("#d8322e"), 0.5);
  // Şemsiyeler ve şezlonglar
  const cols = ["#f3efe6", "#e05a4e", "#2e6fae", "#f0b63e", "#3fb7b0", "#e886b0"];
  for (let i = 0; i < 6; i++) {
    const x = -0.75 + (i % 3) * 0.55 + r.range(-0.05, 0.05);
    const z = 0.15 + Math.floor(i / 3) * 0.45 + r.range(-0.05, 0.05);
    umbrella(b, x, z, pickColor(r, cols), 0.12, 0.18);
    b.box(x + 0.1, G, z + 0.02, 0.07, 0.02, 0.16, { color: P.white, ao: false });
  }
  // Voleybol filesi
  b.box(0.35, G, -0.05, 0.012, 0.16, 0.012, { color: P.steel, ao: false });
  b.box(0.95, G, -0.05, 0.012, 0.16, 0.012, { color: P.steel, ao: false });
  b.box(0.65, G + 0.11, -0.05, 0.6, 0.05, 0.004, { color: P.white, ao: false });
  tree(b, -0.88, -0.38, TreeKind.Palm, 0.8);
  tree(b, 0.9, -0.82, TreeKind.Palm, 0.7);
};

/** Stadyum tribünü (dışa doğru yükselen basamaklar). yaw: tribünün dışa baktığı yön. */
function stand(b: ModelBuilder, cx: number, cz: number, len: number, yaw: number, seat: RGB, wall: RGB): void {
  b.withYaw(yaw, cx, cz, () => {
    for (let k = 0; k < 4; k++) {
      const h = 0.12 + k * 0.17;
      b.box(cx, G, cz + k * 0.2, len + k * 0.32, h, 0.2, { color: wall, top: k % 2 ? seat : shade(seat, 0.88), ao: false });
    }
    // Dış duvar
    b.box(cx, G, cz + 0.8, len + 1.3, 0.78, 0.06, { color: wall, style: S.Industrial, top: P.concrete, vBase: G });
  });
}

export const stadium: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const seat = pickColor(r, ["#d8322e", "#2e6fae", "#3aa38f", "#e8a33a", "#8c6cc4"]);
  const wall = lin("#d6d2ca");
  // Pist ve saha
  b.flat(0, G + 0.004, 0, 2.0, 2.75, lin("#b5523b"));
  field(b, 0, G + 0.008, 0, 1.55, 2.35, lin("#3f8a55"), S.Pitch);
  for (const z of [-1.14, 1.14]) b.box(0, G, z, 0.24, 0.08, 0.02, { color: P.white, ao: false });
  // Tribünler: uzun kenarlar ±x, kısa kenarlar ±z
  stand(b, 1.1, 0, 2.6, Math.PI / 2, seat, wall);
  stand(b, -1.1, 0, 2.6, -Math.PI / 2, seat, wall);
  stand(b, 0, 1.45, 1.8, 0, seat, wall);
  stand(b, 0, -1.45, 1.8, Math.PI, seat, wall);
  // Çatı saçakları (uzun tribünler üzerinde)
  for (const sx of [-1, 1]) {
    b.box(sx * 1.75, G + 1.05, 0, 0.9, 0.04, 3.4, { color: P.white, top: lin("#e6e8ea"), ao: false });
    for (const z of [-1.4, 0, 1.4]) b.box(sx * 2.0, G, z, 0.05, 1.05, 0.05, { color: P.steel, ao: false });
  }
  // Işık kuleleri
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 2.05;
      const z = sz * 2.05;
      b.box(x, G, z, 0.06, 1.65, 0.06, { color: P.steel, ao: false });
      b.boxYaw(x, G + 1.6, z, 0.3, 0.2, 0.04, Math.atan2(-x, -z), { color: lin("#fff6d8"), style: S.Glow, ao: false });
    }
  }
  // Skor tabelası
  b.box(0, G + 0.82, -2.3, 0.8, 0.32, 0.06, { color: P.black, ao: false });
  b.box(0, G + 0.86, -2.265, 0.7, 0.24, 0.01, { color: lin("#5b9cf0"), style: S.Glow, ao: false });
  for (const x of [-2.2, 2.2]) tree(b, x, 2.3, TreeKind.Broadleaf, 0.6);
};

export const sports_hall: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#d9dde1", "#e6e1d6", "#cfd6dc"]);
  const accent = pickColor(r, ["#2e6fae", "#e05a4e", "#3aa38f"]);
  // Ana salon: kavisli çatı
  b.box(-0.4, G, -0.25, 1.9, 0.42, 1.3, { color: wall, style: S.Industrial, top: P.concrete, vBase: G });
  vault(b, -0.4, G + 0.42, -0.25, 1.94, 1.3, 0.3, lin("#9aa5ae"), 10);
  b.box(-0.4, G, 0.4 + 0.006, 0.8, 0.32, 0.012, { color: lin("#a9c3d3"), style: S.Office, ao: false });
  b.box(-0.4, G + 0.32, 0.48, 0.9, 0.03, 0.18, { color: accent, ao: false });
  b.box(-0.4, G + 0.36, 0.406, 0.5, 0.05, 0.01, { color: accent, style: S.Glow, ao: false });
  // Açık tenis kortu
  field(b, 1.0, G + 0.006, -0.15, 0.78, 1.4, lin("#3f7fb8"), S.Court);
  b.box(1.0, G, -0.15, 0.78, 0.06, 0.008, { color: P.white, ao: false });
  fence(b, 0.6, -0.86, 1.42, -0.86, P.steelDark, 0.14);
  fence(b, 0.6, 0.56, 1.42, 0.56, P.steelDark, 0.14);
  fence(b, 1.42, -0.86, 1.42, 0.56, P.steelDark, 0.14);
  tree(b, 1.25, 0.8, TreeKind.Broadleaf, 0.6);
  tree(b, -1.3, 0.75, TreeKind.Broadleaf, 0.6);
  bench(b, 0.4, 0.78);
  lamp(b, 0.0, 0.8, 0.3);
};

export const cinema: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const wall = pickColor(r, ["#3d2f4f", "#2f3d4f", "#4f2f35", "#28403b"]);
  const neon = pickColor(r, ["#f25c8a", "#5bd0f0", "#f0c34c", "#9c7cf2"]);
  b.box(0, G, -0.3, 1.6, 0.66, 1.15, { color: wall, style: S.Plain, top: P.concreteDark, vBase: G });
  parapet(b, 0, G + 0.66, -0.3, 1.6, 1.15, shade(wall, 1.3), 0.05, 0.03);
  // Işıklı saçak (marquee) ve dikey tabela
  const fz = -0.3 + 0.575;
  b.box(0, G + 0.3, fz + 0.12, 1.2, 0.1, 0.24, { color: P.white, ao: false });
  b.box(0, G + 0.3, fz + 0.242, 1.2, 0.1, 0.01, { color: neon, style: S.Glow, ao: false });
  b.box(-0.55, G + 0.42, fz + 0.05, 0.12, 0.5, 0.06, { color: neon, style: S.Glow, ao: false });
  for (const x of [-0.25, 0.05, 0.35]) b.box(x, G + 0.45, fz + 0.006, 0.18, 0.18, 0.01, { color: pickColor(r, BRIGHT), style: S.Glow, ao: false });
  b.box(0, G, fz + 0.006, 0.6, 0.26, 0.012, { color: lin("#a9c3d3"), style: S.Office, ao: false });
  // Bilet gişesi ve meydan
  b.box(0.55, G, 0.6, 0.18, 0.18, 0.16, { color: neon, top: P.white });
  lamp(b, -0.6, 0.7, 0.28);
  tree(b, 0.8, 0.8, TreeKind.Broadleaf, 0.55);
  tree(b, -0.82, 0.82, TreeKind.Bush, 0.6);
};

export const museum: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const white = lin("#f1efe9");
  const stone = pickColor(r, ["#d9cfbd", "#cfc6b6", "#e0d6c6"]);
  // Modern kütleler: taş taban, üstte döndürülmüş beyaz galeri
  b.box(-0.2, G, -0.45, 2.1, 0.5, 1.4, { color: stone, style: S.Plain, top: P.concrete, vBase: G });
  b.box(-0.2, G + 0.12, -0.45 + 0.704, 1.6, 0.2, 0.01, { color: lin("#a9c3d3"), style: S.Office, ao: false });
  b.boxYaw(0.0, G + 0.5, -0.5, 1.7, 0.42, 0.95, 0.26, { color: white, style: S.Plain, top: P.concrete, vBase: G });
  b.withYaw(0.26, 0.0, -0.5, () => b.box(0.0, G + 0.6, -0.5 + 0.48, 1.0, 0.12, 0.01, { color: lin("#a9c3d3"), style: S.Office, ao: false }));
  // Cam atrium
  b.box(-0.95, G, 0.35, 0.6, 0.38, 0.5, { color: lin("#a9c3d3"), style: S.Skylight, top: lin("#a9c3d3"), topStyle: S.Skylight, vBase: G });
  // Yansıma havuzu ve heykel bahçesi
  b.box(0.45, G - 0.004, 0.75, 1.5, 0.02, 0.36, { color: P.stone, top: P.water, topStyle: S.Water, ao: false });
  statue(b, 0.0, 1.15, lin("#a08a5a"));
  statue(b, 0.9, 1.15, lin("#7d8c86"));
  b.box(1.2, G, 0.25, 0.08, 0.36, 0.08, { color: lin("#c8473a"), ao: false });
  b.boxYaw(1.2, G + 0.36, 0.25, 0.3, 0.03, 0.03, 0.6, { color: lin("#c8473a"), ao: false });
  for (const x of [-1.25, 1.3]) tree(b, x, 1.2, TreeKind.Cypress, 0.8);
  lamp(b, -0.45, 1.1, 0.3);
  flagPole(b, 1.3, -1.25, lin("#2f6db5"), 0.7);
};

export const amusement: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  // Giriş kemeri
  b.box(-0.55, G, 1.75, 0.12, 0.6, 0.12, { color: lin("#e05a4e"), ao: false });
  b.box(0.55, G, 1.75, 0.12, 0.6, 0.12, { color: lin("#e05a4e"), ao: false });
  b.box(0, G + 0.6, 1.75, 1.3, 0.14, 0.14, { color: lin("#f0b63e"), ao: false });
  b.box(0, G + 0.62, 1.822, 1.0, 0.1, 0.01, { color: lin("#f25c8a"), style: S.Glow, ao: false });
  // Dönme dolap: ayaklar sabit, çark döner
  const fx = -1.05;
  const fz = -0.95;
  const hub = 1.05;
  for (const sz of [-1, 1]) {
    b.beam([fx - 0.45, G, fz + sz * 0.12], [fx, G + hub, fz + sz * 0.12], 0.04, P.steel);
    b.beam([fx + 0.45, G, fz + sz * 0.12], [fx, G + hub, fz + sz * 0.12], 0.04, P.steel);
  }
  b.box(fx, G, fz, 1.1, 0.04, 0.4, { color: P.concrete, ao: false });
  b.addAnimated("ferris", fx, G + hub, fz, 0, 1, 0.35);
  // Atlıkarınca: taban sabit, üst kısım döner
  const cx = 1.05;
  const cz = 0.75;
  b.cylinder(cx, G, cz, 0.45, 0.05, 16, lin("#f3e6d0"), { top: lin("#d9534f") });
  b.cylinder(cx, G + 0.05, cz, 0.05, 0.4, 8, lin("#f0c34c"));
  b.addAnimated("carousel", cx, G + 0.05, cz, 0, 1, 0.8);
  // Hız treni rayı (kapalı döngü, inişli çıkışlı)
  const n = 28;
  const ox = 0.95;
  const oz = -0.95;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = ox + Math.cos(a) * 0.85;
    const z = oz + Math.sin(a) * 0.62 * (1 + 0.25 * Math.sin(a * 2));
    const y = G + 0.22 + 0.42 * (0.5 + 0.5 * Math.sin(a * 2 + 0.6)) + (i < 6 ? 0.3 * Math.sin((i / 6) * Math.PI) : 0);
    pts.push([x, y, z]);
  }
  const railCol = pickColor(r, ["#2e6fae", "#e05a4e", "#3aa38f"]);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    b.beam(a, c, 0.045, railCol);
    if (i % 2 === 0) b.box(a[0], G, a[2], 0.025, a[1] - G, 0.025, { color: P.white, ao: false });
  }
  // Serbest düşüş kulesi
  b.box(-1.45, G, 0.75, 0.12, 1.6, 0.12, { color: P.steel, top: lin("#f25c8a"), ao: false });
  b.cylinder(-1.45, G + 0.55, 0.75, 0.18, 0.08, 10, lin("#f0b63e"));
  // Yiyecek tezgâhları ve ağaçlar
  for (const [x, z] of [
    [-0.2, 0.5],
    [0.25, 0.5],
    [-0.4, 1.15],
  ] as const) {
    const col = pickColor(r, BRIGHT);
    b.box(x, G, z, 0.22, 0.16, 0.16, { color: P.white, top: col });
    b.quad([x - 0.12, G + 0.16, z + 0.1], [x + 0.12, G + 0.16, z + 0.1], [x + 0.12, G + 0.2, z - 0.02], [x - 0.12, G + 0.2, z - 0.02], col, S.Awning, [
      [-0.12, 0],
      [0.12, 0],
      [0.12, 0.1],
      [-0.12, 0.1],
    ]);
  }
  for (const [x, z] of [
    [-1.75, 1.6],
    [1.75, 1.6],
    [-1.75, -0.1],
    [0.2, -0.1],
  ] as const) {
    tree(b, x, z, TreeKind.Broadleaf, 0.6);
  }
  lamp(b, -0.8, 1.35, 0.3);
  lamp(b, 0.8, 1.35, 0.3);
  umbrella(b, 0.6, 1.2, lin("#e05a4e"), 0.1, 0.16);
};

export const plaza: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.pavingWarm, S.Paving);
  fountain(b, 0, 0, 0.42);
  // Ağaçlı saksılar, banklar, lambalar
  for (const [x, z] of [
    [-1.05, -1.05],
    [1.05, -1.05],
    [-1.05, 1.05],
    [1.05, 1.05],
    [0, -1.15],
    [-1.15, 0],
    [1.15, 0],
  ] as const) {
    b.box(x, G, z, 0.24, 0.06, 0.24, { color: P.stone, top: P.grassDark });
    tree(b, x, z, r.chance(0.5) ? TreeKind.Broadleaf : TreeKind.Olive, 0.62, G + 0.06);
  }
  for (const [x, z, a] of [
    [-0.62, 0, "z"],
    [0.62, 0, "z"],
    [0, -0.62, "x"],
    [0, 0.62, "x"],
  ] as const) {
    bench(b, x, z, a);
  }
  for (const [x, z] of [
    [-0.6, -0.6],
    [0.6, -0.6],
    [-0.6, 0.6],
    [0.6, 0.6],
  ] as const) {
    lamp(b, x, z, 0.3);
  }
  // Saat kulesi ve çiçek kiosku
  b.box(0.75, G, 1.25, 0.16, 0.78, 0.16, { color: lin("#d9cfbd"), top: lin("#5d524b") });
  b.box(0.75, G + 0.6, 1.334, 0.1, 0.1, 0.01, { color: lin("#f7f3e8"), style: S.Glow, ao: false });
  b.pyramid(0.75, G + 0.78, 1.25, 0.2, 0.2, 0.12, lin("#5d524b"));
  b.box(-0.75, G, 1.25, 0.26, 0.18, 0.2, { color: P.green, top: P.white });
  umbrella(b, -0.4, 1.25, pickColor(r, BRIGHT), 0.11, 0.17);
  bench(b, 1.25, 1.35);
};
