import * as THREE from "three";
import type { BridgeSpan } from "../../game/rules/bridges";
import { SEA_LEVEL, type World } from "../../game/world/world";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { patchShared, type SharedUniforms } from "../shared";
import type { DeckHeights } from "./deck";
import { ROAD_LIFT } from "./RoadLayer";

type V3 = [number, number, number];

const COL = {
  concrete: lin("#b9b6ae"),
  concreteDark: lin("#8f8c85"),
  rail: lin("#e8e6df"),
  stone: lin("#c2a27a"),
  stoneLight: lin("#dcc39c"),
  stoneDark: lin("#9c7f5c"),
  steel: lin("#c8553d"),
  steelDark: lin("#8e3a2a"),
  cable: lin("#d9604a"),
} as const;

/** Tabliye kalınlığı (köprü türüne göre). */
const DECK_THICKNESS: Record<number, number> = { 1: 0.1, 2: 0.12, 3: 0.08 };

/**
 * Bir açıklığın yerel çerçevesi: `s` eksen boyunca açıklığın başından uzaklık (0…L), `c`
 * enine uzaklık (−0,5…0,5). Tabliye yüksekliği tam kare kenarlarında `DeckHeights` ile aynıdır,
 * arada doğrusal (yol dörtgeniyle birebir).
 */
class SpanFrame {
  readonly L: number;
  private readonly x0: number;
  private readonly z0: number;

  constructor(
    readonly span: BridgeSpan,
    world: World,
    private readonly deck: DeckHeights,
  ) {
    this.L = span.tiles.length;
    this.x0 = span.tiles[0] % world.width;
    this.z0 = Math.floor(span.tiles[0] / world.width);
  }

  p(s: number, c: number, y: number): V3 {
    return this.span.axis === 0 ? [this.x0 + s, y, this.z0 + 0.5 + c] : [this.x0 + 0.5 + c, y, this.z0 + s];
  }

  /** Yol yüzeyinin yüksekliği. */
  top(s: number): number {
    const [fx, , fz] = this.p(Math.min(this.L - 1e-4, Math.max(0, s)), 0, 0);
    return (this.deck.heightAt(fx, fz) ?? SEA_LEVEL) + ROAD_LIFT;
  }
}

/**
 * Köprüler: her açıklık türüne özgü bir gövdeyle çizilir. Kiriş köprü düz tabliye, beton
 * kirişler ve ayaklar; kemer köprü taş kemerler, kemer taşları ve ayaklar; asma köprü iki kule,
 * ana halatlar ve askılarla. Tabliyenin üstündeki yol yüzeyini yol katmanı çizer; bu katman
 * tabliyenin yanlarını, altını, korkulukları ve taşıyıcıları çizer. Yollar değişince yeniden
 * kurulur (köprüler az sayıda ve küçük olduğu için bütün katman bir seferde).
 */
export class BridgeLayer {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private mesh: THREE.Mesh | null = null;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private readonly deck: DeckHeights,
  ) {
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material.onBeforeCompile = (shader) => patchShared(shader, shared);
    this.material.customProgramCacheKey = () => "ada-bridge";
    this.rebuild();
  }

  rebuild(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    if (!this.deck.spans.length) return;
    const b = new ModelBuilder(0);
    for (const span of this.deck.spans) this.buildSpan(b, new SpanFrame(span, this.world, this.deck));
    const g = b.toGeometry();
    g.deleteAttribute("aFacade");
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.mesh = mesh;
    this.group.add(mesh);
  }

  /** Dışa bakan yüz: köşe sırası, istenen normal yönüne göre ayarlanır. */
  private face(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, col: RGB | [RGB, RGB, RGB, RGB], out: V3): void {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) b.quad(p0, p1, p2, p3, col);
    else b.quad(p3, p2, p1, p0, Array.isArray(col[0]) ? ([...(col as [RGB, RGB, RGB, RGB])].reverse() as [RGB, RGB, RGB, RGB]) : col);
  }

  /** Enine doğrultu (c'nin arttığı yön) ve eksen yönü. */
  private dirs(f: SpanFrame): { across: V3; along: V3 } {
    return f.span.axis === 0 ? { across: [0, 0, 1], along: [1, 0, 0] } : { across: [1, 0, 0], along: [0, 0, 1] };
  }

  /** Eksen boyunca ve enine kutu (dünya eksenlerine hizalı). */
  private box(b: ModelBuilder, f: SpanFrame, s: number, c: number, y0: number, alongLen: number, acrossLen: number, h: number, col: RGB, top?: RGB): void {
    const [x, , z] = f.p(s, c, 0);
    const w = f.span.axis === 0 ? alongLen : acrossLen;
    const d = f.span.axis === 0 ? acrossLen : alongLen;
    b.box(x, y0, z, w, h, d, { color: col, top: top ?? col, ao: false });
  }

  /** Tabliye: iki yan yüz, alt yüz ve iki yanda korkuluk. */
  private deckSlab(b: ModelBuilder, f: SpanFrame, thick: number, side: RGB, under: RGB, rail: RGB): void {
    const { across } = this.dirs(f);
    const neg: V3 = [-across[0], -across[1], -across[2]];
    const steps = f.L * 2;
    for (let i = 0; i < steps; i++) {
      const s0 = (i / steps) * f.L;
      const s1 = ((i + 1) / steps) * f.L;
      const t0 = f.top(s0);
      const t1 = f.top(s1);
      for (const c of [0.5, -0.5]) {
        this.face(b, f.p(s0, c, t0 - thick), f.p(s1, c, t1 - thick), f.p(s1, c, t1), f.p(s0, c, t0), side, c > 0 ? across : neg);
      }
      this.face(b, f.p(s0, -0.5, t0 - thick), f.p(s1, -0.5, t1 - thick), f.p(s1, 0.5, t1 - thick), f.p(s0, 0.5, t0 - thick), under, [0, -1, 0]);
    }
    // Korkuluk: dikmeler ve üst küpeşte.
    const railH = 0.075;
    for (const c of [0.465, -0.465]) {
      for (let i = 0; i < f.L; i++) {
        b.beam(f.p(i, c, f.top(i) + railH), f.p(i + 1, c, f.top(i + 1) + railH), 0.018, rail);
        for (let k = 0; k < 4; k++) {
          const s = i + (k + 0.5) / 4;
          b.beam(f.p(s, c, f.top(s)), f.p(s, c, f.top(s) + railH), 0.012, rail);
        }
      }
    }
  }

  private ground(f: SpanFrame, s: number, c = 0): number {
    const [x, , z] = f.p(s, c, 0);
    return this.world.surfaceHeight(x, z);
  }

  private buildSpan(b: ModelBuilder, f: SpanFrame): void {
    const type = f.span.type;
    const thick = DECK_THICKNESS[type] ?? 0.1;
    if (type === 2) {
      this.deckSlab(b, f, thick, COL.stone, COL.stoneDark, COL.stoneLight);
      this.arches(b, f, thick);
    } else if (type === 3) {
      this.deckSlab(b, f, thick, COL.concrete, COL.concreteDark, COL.rail);
      this.suspension(b, f, thick);
    } else {
      this.deckSlab(b, f, thick, COL.concrete, COL.concreteDark, COL.rail);
      this.beams(b, f, thick);
    }
  }

  /** Kiriş köprü: tabliye altında iki boyuna kiriş, iki karede bir başlıklı ayak. */
  private beams(b: ModelBuilder, f: SpanFrame, thick: number): void {
    for (const c of [0.28, -0.28]) {
      for (let i = 0; i < f.L; i++) {
        b.beam(f.p(i, c, f.top(i) - thick - 0.035), f.p(i + 1, c, f.top(i + 1) - thick - 0.035), 0.07, COL.concreteDark);
      }
    }
    const piers: number[] = [];
    for (let s = 2; s <= f.L - 1; s += 2) piers.push(s);
    if (!piers.length && f.L >= 2) piers.push(f.L / 2);
    for (const s of piers) {
      const bottom = Math.min(this.ground(f, s, -0.3), this.ground(f, s, 0.3)) - 0.05;
      const capTop = f.top(s) - thick - 0.07;
      if (capTop - bottom < 0.08) continue;
      this.box(b, f, s, 0, capTop - 0.06, 0.24, 0.86, 0.06, COL.concrete);
      for (const c of [0.26, -0.26]) this.box(b, f, s, c, bottom, 0.14, 0.14, capTop - 0.06 - bottom, COL.concreteDark, COL.concrete);
    }
  }

  /** Kemer köprü: açıklık yaklaşık 2,5 karelik kemerlere bölünür; kemer taşı bandı açık renkli. */
  private arches(b: ModelBuilder, f: SpanFrame, thick: number): void {
    const n = Math.max(1, Math.round(f.L / 2.5));
    const { across } = this.dirs(f);
    const neg: V3 = [-across[0], -across[1], -across[2]];
    const spring = SEA_LEVEL - 0.04;
    for (let a = 0; a < n; a++) {
      const sa = (a / n) * f.L;
      const sb = ((a + 1) / n) * f.L;
      const crown = Math.min(f.top((sa + sb) / 2) - thick - 0.04, spring + (sb - sa) * 0.5);
      const arc = (s: number) => spring + (crown - spring) * Math.sin((Math.PI * (s - sa)) / (sb - sa));
      const seg = Math.max(6, Math.round((sb - sa) * 4));
      for (let i = 0; i < seg; i++) {
        const s0 = sa + ((sb - sa) * i) / seg;
        const s1 = sa + ((sb - sa) * (i + 1)) / seg;
        const y0 = arc(s0);
        const y1 = arc(s1);
        const d0 = f.top(s0) - thick;
        const d1 = f.top(s1) - thick;
        const ring = 0.09;
        for (const c of [0.5, -0.5]) {
          const out = c > 0 ? across : neg;
          // Kemer taşı bandı ve üstündeki dolgu duvarı.
          this.face(b, f.p(s0, c, y0), f.p(s1, c, y1), f.p(s1, c, Math.min(d1, y1 + ring)), f.p(s0, c, Math.min(d0, y0 + ring)), COL.stoneLight, out);
          if (y0 + ring < d0 || y1 + ring < d1) {
            this.face(b, f.p(s0, c, Math.min(d0, y0 + ring)), f.p(s1, c, Math.min(d1, y1 + ring)), f.p(s1, c, d1), f.p(s0, c, d0), COL.stone, out);
          }
        }
        // Kemerin iç yüzü (aşağı bakar).
        this.face(b, f.p(s0, -0.5, y0), f.p(s1, -0.5, y1), f.p(s1, 0.5, y1), f.p(s0, 0.5, y0), COL.stoneDark, [0, -1, 0]);
      }
    }
    // Kemerlerin arasındaki ayaklar (deniz tabanına iner).
    for (let a = 1; a < n; a++) {
      const s = (a / n) * f.L;
      const bottom = Math.min(this.ground(f, s, -0.4), this.ground(f, s, 0.4)) - 0.05;
      if (spring + 0.02 - bottom > 0.02) this.box(b, f, s, 0, bottom, 0.34, 1.02, spring + 0.02 - bottom, COL.stoneDark, COL.stone);
    }
  }

  /** Asma köprü: iki kule, ana halatlar (kuleler arasında sarkık), askılar. */
  private suspension(b: ModelBuilder, f: SpanFrame, thick: number): void {
    const L = f.L;
    const sa = Math.max(1, Math.round(L * 0.2));
    const sb = Math.max(sa + 1, L - sa);
    const towerTop = Math.max(f.top(sa), f.top(sb)) + 1.35;
    // Tabliye kenarında çelik kafes bandı.
    for (const c of [0.5, -0.5]) {
      for (let i = 0; i < L; i++) b.beam(f.p(i, c * 1.02, f.top(i) - thick * 0.5), f.p(i + 1, c * 1.02, f.top(i + 1) - thick * 0.5), 0.05, COL.steelDark);
    }
    for (const s of [sa, sb]) {
      const bottom = Math.min(this.ground(f, s, -0.5), this.ground(f, s, 0.5)) - 0.05;
      for (const c of [0.54, -0.54]) {
        this.box(b, f, s, c, bottom, 0.13, 0.13, towerTop - bottom, COL.steel, COL.steelDark);
      }
      // Yatay kirişler: tabliye altı, orta ve tepe.
      for (const y of [f.top(s) - thick - 0.08, (f.top(s) + towerTop) / 2 + 0.1, towerTop - 0.12]) {
        this.box(b, f, s, 0, y, 0.1, 1.16, 0.08, COL.steel, COL.steelDark);
      }
    }
    // Ana halat: uçlarda tabliyeye bağlanır, kulelere çıkar, kuleler arasında sarkar.
    const anchorA = f.top(0) + 0.06;
    const anchorB = f.top(L) + 0.06;
    const sag = Math.min(towerTop - 0.3, Math.max(f.top((sa + sb) / 2) + 0.14, towerTop - (sb - sa) * 0.09));
    const cableY = (s: number): number => {
      if (s <= sa) return anchorA + (towerTop - anchorA) * Math.pow(s / sa, 1.4);
      if (s >= sb) return anchorB + (towerTop - anchorB) * Math.pow((L - s) / (L - sb), 1.4);
      const u = (s - sa) / (sb - sa);
      return sag + (towerTop - sag) * Math.pow(2 * u - 1, 2);
    };
    const step = 0.5;
    for (const c of [0.54, -0.54]) {
      for (let s = 0; s < L - 1e-6; s += step) {
        const s1 = Math.min(L, s + step);
        b.beam(f.p(s, c, cableY(s)), f.p(s1, c, cableY(s1)), 0.035, COL.cable);
      }
      // Askılar
      for (let s = step; s < L - 1e-6; s += step) {
        if (Math.abs(s - sa) < 0.2 || Math.abs(s - sb) < 0.2) continue;
        const y = cableY(s);
        if (y - f.top(s) < 0.06) continue;
        b.beam(f.p(s, c * 0.93, f.top(s)), f.p(s, c, y), 0.012, COL.rail);
      }
    }
  }

  dispose(): void {
    if (this.mesh) this.mesh.geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}
