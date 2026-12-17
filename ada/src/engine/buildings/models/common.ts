import type { Rng } from "../../../game/core/rng";
import { TreeKind, type TreeKindId } from "../../../game/world/terrain";
import { lin, type RGB } from "../../palette";
import { buildTree } from "../../trees/treeModels";
import { ModelBuilder, S, shade, type StyleId } from "../kit";

/** Modellerde kullanılan ortak renkler (doğrusal). */
export const P = {
  white: lin("#f4f1ea"),
  offWhite: lin("#e9e4d9"),
  cream: lin("#efe2c6"),
  stone: lin("#d9cfbd"),
  stoneDark: lin("#b8ad9a"),
  concrete: lin("#c6c2ba"),
  concreteDark: lin("#97938c"),
  asphalt: lin("#4b4e53"),
  paving: lin("#cdc6b8"),
  pavingWarm: lin("#d8c8aa"),
  grass: lin("#78ad4f"),
  grassDark: lin("#5e9340"),
  hedge: lin("#4d8a3a"),
  wood: lin("#a2724a"),
  woodDark: lin("#6d4a30"),
  brick: lin("#b2603f"),
  terracotta: lin("#c4643f"),
  steel: lin("#8e979f"),
  steelDark: lin("#5d656d"),
  red: lin("#cf4a3e"),
  blue: lin("#3d74bb"),
  navy: lin("#2c3e58"),
  yellow: lin("#f0c34c"),
  orange: lin("#e98a3c"),
  green: lin("#4fa063"),
  teal: lin("#2f8a8a"),
  pink: lin("#e58fb0"),
  purple: lin("#8b6cc4"),
  black: lin("#2a2c30"),
  sand: lin("#ead7a4"),
  water: lin("#3aa7bd"),
  glassBlue: lin("#9fb8c9"),
};

export const WALLS_WARM = ["#f1e6d2", "#ecdcc0", "#f3dbbd", "#e9cba9", "#f2e8dd", "#e6d4c3", "#dfe6dc", "#dbe5ea", "#f4efe6"];
export const WALLS_PASTEL = ["#e8b9a1", "#accbe0", "#f2d792", "#bcd9b6", "#eac5d2", "#cbc3e6", "#f2c690", "#9fd0c7"];
export const ROOFS = ["#b9553a", "#c4643f", "#a4472f", "#5d524b", "#59636e", "#3f7f87", "#7d4c3b", "#8a5a44"];
export const GLASS_TINTS = ["#9db6c8", "#8fb3b7", "#b9a98f", "#a8b2bd", "#7f9fb8"];
export const BRIGHT = ["#e05a4e", "#f0b63e", "#4a90d0", "#5cb87a", "#e886b0", "#8c72d0", "#f08a3a", "#3fb7b0"];

export function tree(b: ModelBuilder, x: number, z: number, kind: TreeKindId = TreeKind.Broadleaf, s = 0.85, y = 0.03): void {
  buildTree(b, kind, x, y, z, s);
}

export function bench(b: ModelBuilder, x: number, z: number, along: "x" | "z" = "x"): void {
  const w = along === "x" ? 0.14 : 0.05;
  const d = along === "x" ? 0.05 : 0.14;
  b.box(x, 0.05, z, w, 0.02, d, { color: P.wood });
  b.box(x, 0.03, z, w * 0.9, 0.02, d * 0.9, { color: P.steelDark });
}

export function lamp(b: ModelBuilder, x: number, z: number, h = 0.3): void {
  b.box(x, 0.03, z, 0.015, h, 0.015, { color: P.steelDark });
  b.box(x, 0.03 + h, z, 0.04, 0.02, 0.04, { color: lin("#fff2c0"), style: S.Glow });
}

export function fence(b: ModelBuilder, x0: number, z0: number, x1: number, z1: number, col: RGB = P.white, h = 0.06): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  b.box(cx, 0.03, cz, alongX ? len : 0.012, h, alongX ? 0.012 : len, { color: col, ao: false });
}

/** Düz çatı korkuluğu. */
export function parapet(b: ModelBuilder, cx: number, y: number, cz: number, w: number, d: number, col: RGB, h = 0.05, t = 0.035): void {
  b.box(cx, y, cz + d / 2 - t / 2, w, h, t, { color: col, ao: false });
  b.box(cx, y, cz - d / 2 + t / 2, w, h, t, { color: col, ao: false });
  b.box(cx + w / 2 - t / 2, y, cz, t, h, d - t * 2, { color: col, ao: false });
  b.box(cx - w / 2 + t / 2, y, cz, t, h, d - t * 2, { color: col, ao: false });
}

/** Çatı üstü klima/kule ayrıntıları. */
export function rooftopUnits(b: ModelBuilder, rng: Rng, cx: number, y: number, cz: number, w: number, d: number, count = 3): void {
  for (let i = 0; i < count; i++) {
    const ux = cx + rng.range(-w * 0.32, w * 0.32);
    const uz = cz + rng.range(-d * 0.32, d * 0.32);
    if (rng.chance(0.35)) {
      b.cylinder(ux, y, uz, 0.07, 0.16, 8, P.steel, { top: P.steelDark });
    } else {
      b.box(ux, y, uz, rng.range(0.1, 0.2), rng.range(0.06, 0.12), rng.range(0.08, 0.16), { color: P.concrete, top: P.steel, ao: false });
    }
  }
}

export function car(b: ModelBuilder, x: number, z: number, col: RGB, along: "x" | "z" = "x"): void {
  const L = 0.16;
  const W = 0.08;
  const w = along === "x" ? L : W;
  const d = along === "x" ? W : L;
  b.box(x, 0.035, z, w, 0.045, d, { color: col, top: col, ao: false });
  b.box(x, 0.08, z, w * 0.55, 0.03, d * 0.9, { color: lin("#2b3440"), top: col, ao: false });
}

export function umbrella(b: ModelBuilder, x: number, z: number, col: RGB, r = 0.09, h = 0.15): void {
  b.box(x, 0.03, z, 0.012, h, 0.012, { color: P.white });
  b.cylinder(x, 0.03 + h - 0.03, z, r, 0.05, 8, col, { r2: 0.006 });
}

export function flagPole(b: ModelBuilder, x: number, z: number, col: RGB, h = 0.6): void {
  b.box(x, 0.03, z, 0.012, h, 0.012, { color: P.steel });
  b.box(x + 0.06, 0.03 + h - 0.1, z, 0.11, 0.07, 0.006, { color: col, ao: false });
}

export function columns(b: ModelBuilder, x0: number, x1: number, z: number, y: number, h: number, n: number, col: RGB, r = 0.035): void {
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1);
    b.cylinder(x, y, z, r, h, 8, col, { capTop: false });
    b.box(x, y + h - 0.02, z, r * 2.6, 0.03, r * 2.6, { color: col, ao: false });
  }
}

/** Alınlık (üçgen kalkan) — ön cephe +z. */
export function pediment(b: ModelBuilder, cx: number, y: number, z0: number, z1: number, w: number, h: number, col: RGB): void {
  b.gableRoof(cx, y, (z0 + z1) / 2, w, z1 - z0, h, "z", shade(col, 0.9), col, 0.03);
}

/** Merdiven basamakları (+z yönüne iner). */
export function steps(b: ModelBuilder, cx: number, z: number, w: number, n: number, col: RGB): void {
  for (let i = 0; i < n; i++) {
    b.box(cx, 0.02, z + i * 0.04, w, 0.03 * (n - i), 0.04, { color: shade(col, 1 - i * 0.03), ao: false });
  }
}

/** Beşik tonoz (yarım silindir çatı), uzun ekseni x. */
export function vault(b: ModelBuilder, cx: number, y: number, cz: number, len: number, span: number, rise: number, col: RGB, seg = 8, style: number = S.Plain): void {
  const x0 = cx - len / 2;
  const x1 = cx + len / 2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI;
    const a1 = ((i + 1) / seg) * Math.PI;
    const z0 = cz + (Math.cos(a0) * span) / 2;
    const z1 = cz + (Math.cos(a1) * span) / 2;
    const y0 = y + Math.sin(a0) * rise;
    const y1 = y + Math.sin(a1) * rise;
    b.quad([x0, y0, z0], [x0, y1, z1], [x1, y1, z1], [x1, y0, z0], col, style, [
      [x0 - cx, i * 0.2],
      [x0 - cx, (i + 1) * 0.2],
      [x1 - cx, (i + 1) * 0.2],
      [x1 - cx, i * 0.2],
    ]);
  }
  // Uç kalkanlar
  for (const x of [x0, x1]) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI;
      const a1 = ((i + 1) / seg) * Math.PI;
      b.tri([x, y, cz], [x, y + Math.sin(a0) * rise, cz + (Math.cos(a0) * span) / 2], [x, y + Math.sin(a1) * rise, cz + (Math.cos(a1) * span) / 2], shade(col, 0.85));
    }
  }
}

/** Yatay silindir (ör. uçak gövdesi): a'dan b'ye. */
export function tube(b: ModelBuilder, a: [number, number, number], c: [number, number, number], r: number, seg: number, col: RGB, r2 = r): void {
  const dx = c[0] - a[0];
  const dy = c[1] - a[1];
  const dz = c[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const d = [dx / len, dy / len, dz / len];
  const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
  const ul = Math.hypot(u[0], u[1], u[2]);
  u[0] /= ul;
  u[1] /= ul;
  u[2] /= ul;
  const v = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]];
  const ring = (p: [number, number, number], rr: number, ang: number): [number, number, number] => [
    p[0] + (u[0] * Math.cos(ang) + v[0] * Math.sin(ang)) * rr,
    p[1] + (u[1] * Math.cos(ang) + v[1] * Math.sin(ang)) * rr,
    p[2] + (u[2] * Math.cos(ang) + v[2] * Math.sin(ang)) * rr,
  ];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    b.quad(ring(a, r, a0), ring(a, r, a1), ring(c, r2, a1), ring(c, r2, a0), col);
    b.tri(a, ring(a, r, a1), ring(a, r, a0), col);
    if (r2 > 1e-4) b.tri(c, ring(c, r2, a0), ring(c, r2, a1), col);
  }
}

/**
 * Spor sahası (futbol/basketbol/tenis): gölgelendirici sahayı uzun kenarı dokunun
 * v ekseninde olacak biçimde çizer; burada uzun kenar hangi eksendeyse ona çevrilir.
 */
export function field(b: ModelBuilder, cx: number, y: number, cz: number, w: number, d: number, col: RGB, style: StyleId): void {
  if (d >= w) {
    b.flat(cx, y, cz, w, d, col, style, true);
    return;
  }
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col, style, [
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ]);
}
