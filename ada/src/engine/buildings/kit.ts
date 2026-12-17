import * as THREE from "three";
import type { Rotation } from "../../game/core/math";
import { Rng } from "../../game/core/rng";
import { lin, type RGB } from "../palette";

/**
 * Cephe desenleri: yapılar doku dosyası kullanmaz; pencere, cam giydirme, kiremit,
 * güneş paneli gibi ayrıntıları gölgelendirici bu numaralara bakarak çizer.
 */
export const S = {
  Plain: 0,
  Windows: 1,
  Apartment: 2,
  Office: 3,
  Shop: 4,
  RoofTiles: 5,
  Solar: 6,
  Classical: 7,
  Industrial: 8,
  Pitch: 9,
  Runway: 10,
  Pool: 11,
  Helipad: 12,
  Paving: 13,
  Planks: 14,
  Garage: 15,
  Skylight: 16,
  Court: 17,
  Glow: 18,
  Brick: 19,
  Awning: 20,
  Grass: 21,
  Water: 22,
  Asphalt: 23,
  Containers: 24,
} as const;
export type StyleId = (typeof S)[keyof typeof S];

/** Kat yüksekliği (dünya birimi). 1 kare ≈ 10 m, bir kat ≈ 3 m. */
export const FLOOR = 0.3;

export interface BoxOptions {
  color: RGB;
  /** Üst yüzün rengi (yoksa duvar renginin biraz koyusu). */
  top?: RGB;
  style?: StyleId;
  topStyle?: StyleId;
  /** Duvar diplerini hafif karart (zemin teması). */
  ao?: boolean;
  /** Yüzleri atla: "top", "bottom" vb. */
  skip?: ReadonlyArray<"top" | "front" | "back" | "left" | "right">;
  /** Cephe deseninde dikey referans (kat hizası için). */
  vBase?: number;
}

export interface AnimatedPart {
  kind: "rotor" | "ferris" | "carousel";
  /** Dünya konumu (dönme merkezi). */
  x: number;
  y: number;
  z: number;
  /** Y ekseni etrafında yön (radyan). */
  yaw: number;
  scale: number;
  speed: number;
  phase: number;
}

type V3 = [number, number, number];

/**
 * Prosedürel model kurucu. Modeller yerel koordinatta yazılır (taban merkezi orijinde,
 * ön cephe +z), kurucu döndürme ve taşımayı uygular ve köşe dizilerini doldurur.
 */
export class ModelBuilder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  facade: number[] = [];
  animated: AnimatedPart[] = [];
  readonly bbox = new THREE.Box3();

  private c = 1;
  private s = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private rot: Rotation = 0;
  /** Yerel ek dönüş (ör. stadyum tribünleri). */
  private lc = 1;
  private ls = 0;
  private lpx = 0;
  private lpz = 0;
  seed = 0;

  constructor(seed = 0) {
    this.seed = seed;
    this.bbox.makeEmpty();
  }

  setTransform(ox: number, oy: number, oz: number, rot: Rotation): void {
    this.ox = ox;
    this.oy = oy;
    this.oz = oz;
    this.rot = rot;
    this.c = [1, 0, -1, 0][rot];
    this.s = [0, 1, 0, -1][rot];
  }

  get rotation(): Rotation {
    return this.rot;
  }

  /** Bir işlem süresince yerel bir pivot etrafında ek dönüş uygular. */
  withYaw(angle: number, px: number, pz: number, fn: () => void): void {
    const pc = this.lc;
    const ps = this.ls;
    const ppx = this.lpx;
    const ppz = this.lpz;
    this.lc = Math.cos(angle);
    this.ls = Math.sin(angle);
    this.lpx = px;
    this.lpz = pz;
    fn();
    this.lc = pc;
    this.ls = ps;
    this.lpx = ppx;
    this.lpz = ppz;
  }

  /** Yerel nokta → dünya. */
  world(x: number, y: number, z: number): V3 {
    if (this.ls !== 0 || this.lc !== 1) {
      const dx = x - this.lpx;
      const dz = z - this.lpz;
      x = this.lpx + dx * this.lc + dz * this.ls;
      z = this.lpz - dx * this.ls + dz * this.lc;
    }
    return [this.ox + x * this.c + z * this.s, this.oy + y, this.oz - x * this.s + z * this.c];
  }

  /** Yerel yön → dünya (normaller için). */
  worldDir(x: number, y: number, z: number): V3 {
    if (this.ls !== 0 || this.lc !== 1) {
      const nx = x * this.lc + z * this.ls;
      const nz = -x * this.ls + z * this.lc;
      x = nx;
      z = nz;
    }
    return [x * this.c + z * this.s, y, -x * this.s + z * this.c];
  }

  /** Yerel yaw açısının dünya karşılığı (animasyonlu parçalar için). */
  worldYaw(localYaw: number): number {
    return localYaw + (this.rot * Math.PI) / 2 + Math.atan2(this.ls, this.lc);
  }

  private vert(p: V3, n: V3, col: RGB, u: number, v: number, style: number): void {
    const w = this.world(p[0], p[1], p[2]);
    this.positions.push(w[0], w[1], w[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.colors.push(col[0], col[1], col[2]);
    this.facade.push(u, v, style, (this.seed % 997) / 997);
    const mn = this.bbox.min;
    const mx = this.bbox.max;
    if (w[0] < mn.x) mn.x = w[0];
    if (w[1] < mn.y) mn.y = w[1];
    if (w[2] < mn.z) mn.z = w[2];
    if (w[0] > mx.x) mx.x = w[0];
    if (w[1] > mx.y) mx.y = w[1];
    if (w[2] > mx.z) mx.z = w[2];
  }

  /** Üçgen: köşeler normal yönünden bakınca saat yönünün tersine sıralı olmalı. */
  tri(a: V3, b: V3, c: V3, col: RGB | [RGB, RGB, RGB], style: number = S.Plain, uvs?: [number, number][]): void {
    const ab: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = ab[1] * ac[2] - ab[2] * ac[1];
    let ny = ab[2] * ac[0] - ab[0] * ac[2];
    let nz = ab[0] * ac[1] - ab[1] * ac[0];
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const n = this.worldDir(nx, ny, nz);
    const cols: [RGB, RGB, RGB] = Array.isArray(col[0]) ? (col as [RGB, RGB, RGB]) : [col as RGB, col as RGB, col as RGB];
    const uv = uvs ?? [
      [a[0], a[2]],
      [b[0], b[2]],
      [c[0], c[2]],
    ];
    this.vert(a, n, cols[0], uv[0][0], uv[0][1], style);
    this.vert(b, n, cols[1], uv[1][0], uv[1][1], style);
    this.vert(c, n, cols[2], uv[2][0], uv[2][1], style);
  }

  /** Dörtgen (p0..p3 saat yönünün tersine). */
  quad(
    p0: V3,
    p1: V3,
    p2: V3,
    p3: V3,
    col: RGB | [RGB, RGB, RGB, RGB],
    style: number = S.Plain,
    uvs?: [number, number][],
  ): void {
    const cs: [RGB, RGB, RGB, RGB] = Array.isArray(col[0]) ? (col as [RGB, RGB, RGB, RGB]) : [col as RGB, col as RGB, col as RGB, col as RGB];
    const uv = uvs ?? [
      [p0[0], p0[2]],
      [p1[0], p1[2]],
      [p2[0], p2[2]],
      [p3[0], p3[2]],
    ];
    this.tri(p0, p1, p2, [cs[0], cs[1], cs[2]], style, [uv[0], uv[1], uv[2]]);
    this.tri(p0, p2, p3, [cs[0], cs[2], cs[3]], style, [uv[0], uv[2], uv[3]]);
  }

  /** Kutu: (cx, cz) merkez, y0 taban, w×h×d boyut. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, o: BoxOptions): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const y1 = y0 + h;
    const style = o.style ?? S.Plain;
    const skip = o.skip ?? [];
    const vb = o.vBase ?? 0;
    const ao = o.ao ?? y0 <= 0.06;
    const bottom: RGB = ao ? [o.color[0] * 0.72, o.color[1] * 0.72, o.color[2] * 0.74] : o.color;
    const top = o.color;
    const wall = (p0: V3, p1: V3, p2: V3, p3: V3, width: number) => {
      this.quad(p0, p1, p2, p3, [bottom, bottom, top, top], style, [
        [-width / 2, p0[1] - vb],
        [width / 2, p1[1] - vb],
        [width / 2, p2[1] - vb],
        [-width / 2, p3[1] - vb],
      ]);
    };
    if (!skip.includes("front")) wall([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], w);
    if (!skip.includes("back")) wall([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], w);
    if (!skip.includes("right")) wall([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], d);
    if (!skip.includes("left")) wall([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], d);
    if (!skip.includes("top")) {
      const tc = o.top ?? ([o.color[0] * 0.86, o.color[1] * 0.86, o.color[2] * 0.86] as RGB);
      this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], tc, o.topStyle ?? S.Plain, [
        [x0 - cx, z1 - cz],
        [x1 - cx, z1 - cz],
        [x1 - cx, z0 - cz],
        [x0 - cx, z0 - cz],
      ]);
    }
  }

  /** Yerel dönüşlü kutu. */
  boxYaw(cx: number, y0: number, cz: number, w: number, h: number, d: number, angle: number, o: BoxOptions): void {
    this.withYaw(angle, cx, cz, () => this.box(cx, y0, cz, w, h, d, o));
  }

  /** Beşik çatı. `axis` sırtın uzandığı eksen. */
  gableRoof(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    axis: "x" | "z",
    roof: RGB,
    gable: RGB,
    overhang = 0.05,
  ): void {
    if (axis === "z") {
      // Sırt z boyunca: x yönünde eğimli iki yüzey
      this.withYaw(Math.PI / 2, cx, cz, () => this.gableRoof(cx, y0, cz, d, w, h, "x", roof, gable, overhang));
      return;
    }
    const x0 = cx - w / 2 - overhang;
    const x1 = cx + w / 2 + overhang;
    const z0 = cz - d / 2 - overhang;
    const z1 = cz + d / 2 + overhang;
    const y1 = y0 + h;
    const ey = y0 - overhang * 0.6;
    const slope = Math.hypot(d / 2 + overhang, h + overhang * 0.6);
    // Ön ve arka eğimli yüzler (kiremit deseni eğim boyunca)
    this.quad([x0, ey, z1], [x1, ey, z1], [x1, y1, cz], [x0, y1, cz], roof, S.RoofTiles, [
      [x0, 0],
      [x1, 0],
      [x1, slope],
      [x0, slope],
    ]);
    this.quad([x1, ey, z0], [x0, ey, z0], [x0, y1, cz], [x1, y1, cz], roof, S.RoofTiles, [
      [x1, 0],
      [x0, 0],
      [x0, slope],
      [x1, slope],
    ]);
    // Alınlıklar
    const gx0 = cx - w / 2;
    const gx1 = cx + w / 2;
    const gz0 = cz - d / 2;
    const gz1 = cz + d / 2;
    this.tri([gx1, y0, gz1], [gx1, y0, gz0], [gx1, y1, cz], gable);
    this.tri([gx0, y0, gz0], [gx0, y0, gz1], [gx0, y1, cz], gable);
  }

  /** Kırma (dört yüzlü) çatı. */
  hipRoof(cx: number, y0: number, cz: number, w: number, d: number, h: number, roof: RGB, overhang = 0.05): void {
    const x0 = cx - w / 2 - overhang;
    const x1 = cx + w / 2 + overhang;
    const z0 = cz - d / 2 - overhang;
    const z1 = cz + d / 2 + overhang;
    const y1 = y0 + h;
    const ey = y0 - overhang * 0.5;
    const ridge = Math.max(0, (w - d) / 2);
    const rz = Math.max(0, (d - w) / 2);
    const a: V3 = [cx - ridge, y1, cz - rz];
    const b: V3 = [cx + ridge, y1, cz + rz];
    const lit = (k: number): RGB => [roof[0] * k, roof[1] * k, roof[2] * k];
    // ön (+z)
    this.quad([x0, ey, z1], [x1, ey, z1], [b[0], y1, b[2]], [a[0], y1, b[2]], lit(1), S.RoofTiles);
    // arka (−z)
    this.quad([x1, ey, z0], [x0, ey, z0], [a[0], y1, a[2]], [b[0], y1, a[2]], lit(1), S.RoofTiles);
    // sağ (+x)
    this.quad([x1, ey, z1], [x1, ey, z0], [b[0], y1, a[2]], [b[0], y1, b[2]], lit(0.95), S.RoofTiles);
    // sol (−x)
    this.quad([x0, ey, z0], [x0, ey, z1], [a[0], y1, b[2]], [a[0], y1, a[2]], lit(0.95), S.RoofTiles);
  }

  pyramid(cx: number, y0: number, cz: number, w: number, d: number, h: number, col: RGB, style: StyleId = S.Plain): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const apex: V3 = [cx, y0 + h, cz];
    this.tri([x0, y0, z1], [x1, y0, z1], apex, col, style);
    this.tri([x1, y0, z1], [x1, y0, z0], apex, col, style);
    this.tri([x1, y0, z0], [x0, y0, z0], apex, col, style);
    this.tri([x0, y0, z0], [x0, y0, z1], apex, col, style);
  }

  /** Silindir / kesik koni. r2 = üst yarıçap. */
  cylinder(
    cx: number,
    y0: number,
    cz: number,
    r: number,
    h: number,
    seg: number,
    col: RGB,
    o: { r2?: number; top?: RGB; style?: StyleId; topStyle?: StyleId; capTop?: boolean; ao?: boolean } = {},
  ): void {
    const r2 = o.r2 ?? r;
    const y1 = y0 + h;
    const bottom: RGB = o.ao ? [col[0] * 0.75, col[1] * 0.75, col[2] * 0.77] : col;
    const circ = 2 * Math.PI * r;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0: V3 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      const p1: V3 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      const p2: V3 = [cx + Math.cos(a1) * r2, y1, cz + Math.sin(a1) * r2];
      const p3: V3 = [cx + Math.cos(a0) * r2, y1, cz + Math.sin(a0) * r2];
      const u0 = (i / seg) * circ;
      const u1 = ((i + 1) / seg) * circ;
      // Yüzeyin dışa bakması için sıra: p1, p0, p3, p2
      if (r2 > 0.0001) {
        this.quad(p1, p0, p3, p2, [bottom, bottom, col, col], o.style ?? S.Plain, [
          [u1, y0],
          [u0, y0],
          [u0, y1],
          [u1, y1],
        ]);
      } else {
        this.tri(p1, p0, [cx, y1, cz], [bottom, bottom, col], o.style ?? S.Plain);
      }
      if (o.capTop !== false && r2 > 0.0001) {
        this.tri([cx, y1, cz], p2, p3, o.top ?? col, o.topStyle ?? S.Plain);
      }
    }
  }

  cone(cx: number, y0: number, cz: number, r: number, h: number, seg: number, col: RGB): void {
    this.cylinder(cx, y0, cz, r, h, seg, col, { r2: 0 });
  }

  /** Küre ya da kubbe (phiMax = π/2 → yarım küre). */
  sphere(
    cx: number,
    cy: number,
    cz: number,
    r: number,
    wSeg: number,
    hSeg: number,
    col: RGB,
    o: { phiMax?: number; sy?: number; style?: StyleId; sx?: number } = {},
  ): void {
    const phiMax = o.phiMax ?? Math.PI;
    const sy = o.sy ?? 1;
    const sx = o.sx ?? 1;
    const pt = (th: number, ph: number): V3 => [
      cx + Math.cos(th) * Math.sin(ph) * r * sx,
      cy + Math.cos(ph) * r * sy,
      cz + Math.sin(th) * Math.sin(ph) * r * sx,
    ];
    for (let j = 0; j < hSeg; j++) {
      const ph0 = (j / hSeg) * phiMax;
      const ph1 = ((j + 1) / hSeg) * phiMax;
      for (let i = 0; i < wSeg; i++) {
        const th0 = (i / wSeg) * Math.PI * 2;
        const th1 = ((i + 1) / wSeg) * Math.PI * 2;
        const a = pt(th0, ph0);
        const b = pt(th1, ph0);
        const c = pt(th1, ph1);
        const d = pt(th0, ph1);
        const shade = 0.92 + 0.08 * Math.cos(ph0);
        const cc: RGB = [col[0] * shade, col[1] * shade, col[2] * shade];
        if (j === 0) this.tri(a, c, d, cc, o.style ?? S.Plain);
        else this.quad(a, b, c, d, cc, o.style ?? S.Plain, undefined);
      }
    }
  }

  /** Dönel yüzey: profile = [yarıçap, yükseklik] listesi (aşağıdan yukarı). */
  lathe(cx: number, y0: number, cz: number, profile: [number, number][], seg: number, col: RGB, style: StyleId = S.Plain, colTop?: RGB): void {
    for (let k = 0; k < profile.length - 1; k++) {
      const [ra, ya] = profile[k];
      const [rb, yb] = profile[k + 1];
      const t = profile.length > 2 ? k / (profile.length - 2) : 0;
      const ca: RGB = colTop ? [col[0] + (colTop[0] - col[0]) * t, col[1] + (colTop[1] - col[1]) * t, col[2] + (colTop[2] - col[2]) * t] : col;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        const p0: V3 = [cx + Math.cos(a0) * ra, y0 + ya, cz + Math.sin(a0) * ra];
        const p1: V3 = [cx + Math.cos(a1) * ra, y0 + ya, cz + Math.sin(a1) * ra];
        const p2: V3 = [cx + Math.cos(a1) * rb, y0 + yb, cz + Math.sin(a1) * rb];
        const p3: V3 = [cx + Math.cos(a0) * rb, y0 + yb, cz + Math.sin(a0) * rb];
        if (ra < 1e-4) this.tri(p2, p3, p0, ca, style);
        else if (rb < 1e-4) this.tri(p1, p0, p3, ca, style);
        else this.quad(p1, p0, p3, p2, ca, style, [
          [(i + 1) * 0.2, ya],
          [i * 0.2, ya],
          [i * 0.2, yb],
          [(i + 1) * 0.2, yb],
        ]);
      }
    }
  }

  /** İki nokta arasında ince çubuk (kare kesitli). */
  beam(a: V3, b: V3, t: number, col: RGB): void {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    if (len < 1e-5) return;
    dir.divideScalar(len);
    const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s1 = new THREE.Vector3().crossVectors(dir, up).normalize().multiplyScalar(t / 2);
    const s2 = new THREE.Vector3().crossVectors(s1, dir).normalize().multiplyScalar(t / 2);
    const corner = (p: V3, i: number): V3 => {
      const sx = i === 0 || i === 3 ? -1 : 1;
      const sy = i < 2 ? -1 : 1;
      return [p[0] + s1.x * sx + s2.x * sy, p[1] + s1.y * sx + s2.y * sy, p[2] + s1.z * sx + s2.z * sy];
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(corner(a, j), corner(a, i), corner(b, i), corner(b, j), col);
    }
  }

  /** Düz, yatay bir yüzey (zemin, saha, havuz). uv yerel koordinattır. */
  flat(cx: number, y: number, cz: number, w: number, d: number, col: RGB, style: StyleId = S.Plain, uvNorm = false): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const uv: [number, number][] = uvNorm
      ? [
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ]
      : [
          [x0 - cx, z1 - cz],
          [x1 - cx, z1 - cz],
          [x1 - cx, z0 - cz],
          [x0 - cx, z0 - cz],
        ];
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col, style, uv);
  }

  /** Dairesel yatay yüzey. */
  disc(cx: number, y: number, cz: number, r: number, seg: number, col: RGB, style: StyleId = S.Plain): void {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri(
        [cx, y, cz],
        [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r],
        [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r],
        col,
        style,
      );
    }
  }

  addAnimated(kind: AnimatedPart["kind"], lx: number, ly: number, lz: number, localYaw: number, scale: number, speed: number): void {
    const p = this.world(lx, ly, lz);
    this.animated.push({ kind, x: p[0], y: p[1], z: p[2], yaw: this.worldYaw(localYaw), scale, speed, phase: (this.seed % 360) * 0.0174 });
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute("aFacade", new THREE.Float32BufferAttribute(this.facade, 4));
    g.computeBoundingSphere();
    return g;
  }
}

/** Model yazarken kullanılan bağlam. */
export interface ModelContext {
  /** Döndürülmemiş alan genişliği (x) ve derinliği (z), kare cinsinden. */
  w: number;
  d: number;
  level: number;
  seed: number;
  rng: Rng;
  /** Temelin zeminden ne kadar aşağı inmesi gerektiği (eğimli arazide istinat duvarı). */
  plinth: number;
  /** Deniz yüzeyinin yerel yüksekliği (taban 0 kabul edilir; kıyı yapıları için). */
  waterY: number;
}

export type ModelFn = (b: ModelBuilder, ctx: ModelContext) => void;

/** Seed'e göre listeden renk seç. */
export function pickColor(rng: Rng, list: readonly string[]): RGB {
  return lin(rng.pick(list));
}

export function shade(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Arsa üst yüzünün yüksekliği: modellerdeki yapılar bu düzlemden başlar. */
export const LOT_TOP = 0.03;

/** Arsa zemini + temel (eğimli arazide istinat duvarı). */
export function lot(b: ModelBuilder, ctx: ModelContext, col: RGB, style: StyleId = S.Plain, inset = 0.02): void {
  const w = ctx.w - inset * 2;
  const d = ctx.d - inset * 2;
  const depth = Math.max(0.05, ctx.plinth + 0.05);
  b.box(0, -depth, 0, w, depth + LOT_TOP, d, {
    color: lin("#a39e93"),
    top: col,
    topStyle: style,
    ao: false,
  });
}
