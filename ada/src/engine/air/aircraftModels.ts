import * as THREE from "three";
import type { AircraftId } from "../../game/catalog/air";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { PART, sideStrip } from "../vehicles/models";
import { AIRCRAFT_SCALE, AIRCRAFT_SHAPE } from "./layout";

/**
 * Uçak modelleri (Aşama 4.6): hepsi kodla, halkalardan örülen gövde ve dörtgenlerden kurulur (dosya
 * yok). Üç tür: pervaneli (yüksek kanat, T kuyruk, iki pervane), dar gövdeli jet (alçak ok kanat, iki
 * motor) ve geniş gövdeli jet (daha uzun, daha geniş, büyük motorlar). Genel biçimlerdir; bir üreticinin
 * ya da havayolunun görünüşü değildir. Kuyruk ve gövde şeridi hat rengindedir.
 *
 * Yerel koordinat: gövde ortasının altındaki yer orijinde, burun +z, iskele (sol) kanat +x. Model metre
 * cinsinden kurulur, `AIRCRAFT_SCALE` ile küçültülür. Parça kodları araç gölgelendiricisinindir
 * (`PART`): pencereler yolcu doluluğunu gösterir, fenerler ve iniş ışıkları uçağın durumuyla yanar.
 */

type V3 = [number, number, number];

const BODY = lin("#f3f5f7");
const BELLY = lin("#c7ccd2");
const WING = lin("#d3d8dd");
const WING_UNDER = lin("#a9b0b7");
const ENGINE = lin("#e2e6ea");
const INTAKE = lin("#25292e");
const GLASS = lin("#222c36");
const GEAR = lin("#2b2e33");
const PROP = lin("#3a3e44");
const PAINT: RGB = [1, 1, 1];
const LAMP = lin("#fff4d6");
const RED = lin("#ff4a3d");
const GREEN = lin("#46f08a");

/** Normali `out` yönüne bakan dörtgen (köşegenlerden; köşesi çakışık dörtgende de doğru). */
function face(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, col: RGB, part: number, out: V3): void {
  const ax = p2[0] - p0[0];
  const ay = p2[1] - p0[1];
  const az = p2[2] - p0[2];
  const bx = p3[0] - p1[0];
  const by = p3[1] - p1[1];
  const bz = p3[2] - p1[2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) b.quad(p0, p1, p2, p3, col, part);
  else b.quad(p3, p2, p1, p0, col, part);
}

/** İki yüzlü ince levha (kanat, kuyruk). */
function panel(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, top: RGB, under: RGB, part: number, up: V3): void {
  face(b, p0, p1, p2, p3, top, part, up);
  face(b, p0, p1, p2, p3, under, part, [-up[0], -up[1], -up[2]]);
}

/** Gövde istasyonu: z (m, burun +), yarıçap ve eksenin gövde ekseninden yüksekliği (m). */
interface Station {
  z: number;
  r: number;
  y: number;
}

/**
 * Halkalardan gövde. `paint(i, θ)`: istasyon i ile i+1 arasındaki, açısı θ (0: +x, π/2: üst) olan yüzün
 * rengi ve parça kodu.
 */
function loft(b: ModelBuilder, st: readonly Station[], axisY: number, seg: number, paint: (i: number, th: number) => [RGB, number]): void {
  const ring = (s: Station, th: number): V3 => [s.r * Math.cos(th), axisY + s.y + s.r * Math.sin(th), s.z];
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i];
    const c = st[i + 1];
    for (let j = 0; j < seg; j++) {
      const t0 = (j / seg) * Math.PI * 2;
      const t1 = ((j + 1) / seg) * Math.PI * 2;
      const tm = (t0 + t1) / 2;
      const [col, part] = paint(i, tm);
      face(b, ring(a, t0), ring(a, t1), ring(c, t1), ring(c, t0), col, part, [Math.cos(tm), Math.sin(tm), 0]);
    }
  }
}

/** z ekseni boyunca silindir (motor gövdesi): önde koyu ağız, arkada daralan çıkış. */
function nacelle(b: ModelBuilder, x: number, y: number, z0: number, z1: number, r: number, seg: number, col: RGB): void {
  const st: Station[] = [
    { z: z1, r: r * 0.92, y: 0 },
    { z: z1 - (z1 - z0) * 0.12, r, y: 0 },
    { z: z0 + (z1 - z0) * 0.25, r: r * 0.92, y: 0 },
    { z: z0, r: r * 0.55, y: 0 },
  ];
  const ring = (s: Station, th: number): V3 => [x + s.r * Math.cos(th), y + s.r * Math.sin(th), s.z];
  for (let i = 0; i + 1 < st.length; i++) {
    for (let j = 0; j < seg; j++) {
      const t0 = (j / seg) * Math.PI * 2;
      const t1 = ((j + 1) / seg) * Math.PI * 2;
      const tm = (t0 + t1) / 2;
      face(b, ring(st[i], t0), ring(st[i], t1), ring(st[i + 1], t1), ring(st[i + 1], t0), col, PART.Fixed, [Math.cos(tm), Math.sin(tm), 0]);
    }
  }
  // Ağız (öne bakan koyu disk) ve çıkış (arkaya bakan koyu disk).
  for (const [z, rr, dir] of [
    [z1 + 0.01, r * 0.86, 1],
    [z0 - 0.01, r * 0.5, -1],
  ] as const) {
    for (let j = 0; j < seg; j++) {
      const t0 = (j / seg) * Math.PI * 2;
      const t1 = ((j + 1) / seg) * Math.PI * 2;
      const p0: V3 = [x, y, z];
      const p1: V3 = [x + rr * Math.cos(t0), y + rr * Math.sin(t0), z];
      const p2: V3 = [x + rr * Math.cos(t1), y + rr * Math.sin(t1), z];
      face(b, p0, p1, p2, p2, INTAKE, PART.Fixed, [0, 0, dir]);
    }
  }
}

/** Kanat ya da yatay kuyruk: kökten uca ok açılı yamuk, iki yanda. */
function wing(b: ModelBuilder, root: number, tip: number, y: number, dihedral: number, zLead: number, chordRoot: number, chordTip: number, sweep: number, top: RGB, under: RGB, part: number = PART.Fixed): void {
  for (const s of [-1, 1]) {
    const a: V3 = [s * root, y, zLead];
    const t: V3 = [s * tip, y + dihedral, zLead - sweep];
    const t2: V3 = [s * tip, y + dihedral, zLead - sweep - chordTip];
    const a2: V3 = [s * root, y, zLead - chordRoot];
    panel(b, a, t, t2, a2, top, under, part, [0, 1, 0]);
  }
}

interface Spec {
  /** Gövde istasyonları (z: burundan kuyruğa, uzunluğun payı; r: gövde yarıçapının payı; y: eksen kayması, yarıçapın payı). */
  body: readonly [number, number, number][];
  /** Kabin penceresi: önden arkaya (uzunluğun payı). */
  cabin: [number, number];
  /** Kokpit camı: bu istasyon aralığında üst ön yüzler. */
  cockpit: number;
  wing: { root: number; y: number; dihedral: number; lead: number; chordRoot: number; chordTip: number; sweep: number };
  tail: { y: number; lead: number; span: number; chordRoot: number; chordTip: number; sweep: number };
  fin: { z0: number; z1: number; h: number; sweep: number };
  engines: { x: number; y: number; z: number; len: number; r: number; prop: boolean }[];
  /** Ana iniş takımı (x: yarı açıklığın payı; z: `AIRCRAFT_SHAPE.gearZ`) ve burun takımı z'si. */
  gear: { x: number; nose: number };
}

const JET_BODY: readonly [number, number, number][] = [
  [0.5, 0.02, -0.12],
  [0.485, 0.45, -0.08],
  [0.45, 0.8, -0.03],
  [0.4, 0.97, 0],
  [0.34, 1, 0],
  [-0.22, 1, 0],
  [-0.34, 0.82, 0.16],
  [-0.44, 0.45, 0.42],
  [-0.5, 0.08, 0.56],
];

const SPECS: Readonly<Record<AircraftId, Spec>> = {
  turboprop: {
    body: [
      [0.5, 0.03, -0.1],
      [0.475, 0.5, -0.06],
      [0.43, 0.88, -0.02],
      [0.37, 1, 0],
      [-0.18, 1, 0],
      [-0.32, 0.8, 0.18],
      [-0.44, 0.45, 0.45],
      [-0.5, 0.1, 0.6],
    ],
    cabin: [0.3, -0.16],
    cockpit: 1,
    wing: { root: 0, y: 1.05, dihedral: 0, lead: 0.08, chordRoot: 0.11, chordTip: 0.07, sweep: 0.02 },
    tail: { y: 1.0, lead: -0.36, span: 0.27, chordRoot: 0.08, chordTip: 0.05, sweep: 0.03 },
    fin: { z0: -0.2, z1: -0.46, h: 2.3, sweep: 0.14 },
    engines: [
      { x: 0.3, y: 0.95, z: 0.16, len: 0.2, r: 0.4, prop: true },
      { x: -0.3, y: 0.95, z: 0.16, len: 0.2, r: 0.4, prop: true },
    ],
    gear: { x: 0.12, nose: 0.4 },
  },
  narrowbody: {
    body: JET_BODY,
    cabin: [0.36, -0.26],
    cockpit: 1,
    wing: { root: 0, y: -0.45, dihedral: 0.06, lead: 0.12, chordRoot: 0.17, chordTip: 0.05, sweep: 0.2 },
    tail: { y: 0.25, lead: -0.32, span: 0.36, chordRoot: 0.1, chordTip: 0.04, sweep: 0.1 },
    fin: { z0: -0.25, z1: -0.48, h: 3, sweep: 0.15 },
    engines: [
      { x: 0.33, y: -0.85, z: 0.15, len: 0.12, r: 0.55, prop: false },
      { x: -0.33, y: -0.85, z: 0.15, len: 0.12, r: 0.55, prop: false },
    ],
    gear: { x: 0.14, nose: 0.39 },
  },
  widebody: {
    body: JET_BODY,
    cabin: [0.37, -0.27],
    cockpit: 1,
    wing: { root: 0, y: -0.45, dihedral: 0.05, lead: 0.13, chordRoot: 0.18, chordTip: 0.045, sweep: 0.22 },
    tail: { y: 0.25, lead: -0.33, span: 0.36, chordRoot: 0.1, chordTip: 0.04, sweep: 0.1 },
    fin: { z0: -0.26, z1: -0.48, h: 3.2, sweep: 0.15 },
    engines: [
      { x: 0.3, y: -0.85, z: 0.16, len: 0.12, r: 0.55, prop: false },
      { x: -0.3, y: -0.85, z: 0.16, len: 0.12, r: 0.55, prop: false },
    ],
    gear: { x: 0.12, nose: 0.4 },
  },
};

/** Bir uçak türünün modeli (metre; sonra ölçeklenir). */
function aircraft(b: ModelBuilder, id: AircraftId): void {
  const shape = AIRCRAFT_SHAPE[id];
  const s = SPECS[id];
  const L = shape.lengthM;
  const R = shape.bodyM / 2;
  const Y = shape.bodyY;
  const half = shape.spanM / 2;
  const st: Station[] = s.body.map(([z, r, y]) => ({ z: z * L, r: r * R, y: y * R }));
  // Gövde: üst beyaz, alt gri; kokpit camı burnun üst ön yüzlerinde.
  loft(b, st, Y, 12, (i, th) => {
    if (i === s.cockpit && Math.sin(th) > 0.15 && Math.abs(Math.cos(th)) < 0.85) return [GLASS, PART.Glass];
    return [Math.sin(th) < -0.35 ? BELLY : BODY, PART.Fixed];
  });
  // Kabin pencereleri (doluluk) ve altında hat renginde şerit, iki yanda.
  const c0 = s.cabin[0] * L;
  const c1 = s.cabin[1] * L;
  const len = c0 - c1;
  for (const side of [-1, 1]) {
    const x = side * (R + 0.02);
    sideStrip(b, x, c1, c0, Y + 0.1 * R, Y + 0.32 * R, BODY, PART.Cabin, len, c0);
    sideStrip(b, x, c1 - 0.04 * L, c0 + 0.03 * L, Y - 0.12 * R, Y - 0.02 * R, PAINT, PART.Paint, len, c0);
  }
  // Kanatlar.
  const w = s.wing;
  const wy = Y + w.y * R;
  wing(b, R * 0.6, half, wy, w.dihedral * half, w.lead * L, w.chordRoot * L, w.chordTip * L, w.sweep * L, WING, WING_UNDER);
  // Yatay kuyruk (pervanelide dikey kuyruğun tepesinde: T kuyruk).
  const t = s.tail;
  const ty = id === "turboprop" ? Y + R * 0.5 + s.fin.h * R : Y + t.y * R;
  const tl = id === "turboprop" ? s.fin.z1 * L + t.chordRoot * L + 0.02 * L : t.lead * L;
  wing(b, id === "turboprop" ? 0 : R * 0.35, t.span * L * 0.5, ty, 0.1, tl, t.chordRoot * L, t.chordTip * L, t.sweep * L, PAINT, WING_UNDER, PART.Paint);
  // Dikey kuyruk: hat rengi.
  const f = s.fin;
  const finBase = Y + R * 0.55;
  const finTop = Y + R * 0.5 + f.h * R;
  const fz0 = f.z0 * L;
  const fz1 = f.z1 * L;
  panel(b, [0, finBase, fz0], [0, finBase, fz1], [0, finTop, fz1 - f.sweep * L * 0.3], [0, finTop, fz0 - f.sweep * L], PAINT, PAINT, PART.Paint, [1, 0, 0]);
  // Motorlar: jetlerde kanadın altında ve önünde, pervanelide kanatta pervaneyle.
  for (const e of s.engines) {
    const ex = e.x * half;
    const ey = Y + e.y * R;
    const ez = e.z * L;
    const er = e.r * R;
    const el = e.len * L;
    nacelle(b, ex, ey, ez - el, ez, er, 10, ENGINE);
    if (e.prop) {
      // Pervane: iki ince koyu kanat (çapraz).
      const pr = er * 3.2;
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        const ca = Math.cos(a) * pr;
        const sa = Math.sin(a) * pr;
        panel(b, [ex - ca, ey - sa, ez + 0.12], [ex + ca, ey + sa, ez + 0.12], [ex + ca, ey + sa + 0.12, ez + 0.12], [ex - ca, ey - sa + 0.12, ez + 0.12], PROP, PROP, PART.Fixed, [0, 0, 1]);
      }
    }
  }
  // İniş takımı: burun ve ana tekerlekler (gövdeyi yere oturtur).
  const g = s.gear;
  const bottom = Y - R;
  b.box(0, 0, g.nose * L, 0.5, bottom, 0.6, { color: GEAR, ao: false });
  const gearTop = id === "turboprop" ? Y - R * 0.5 : wy - 0.3;
  for (const side of [-1, 1]) b.box(side * g.x * half, 0, shape.gearZ * L, 0.9, gearTop, 1.6, { color: GEAR, ao: false });
  // İniş ışıkları (öne bakar), kanat ucu fenerleri (iskele kırmızı, sancak yeşil), gövde çakarları.
  b.box(0, bottom * 0.55, g.nose * L + 0.32, 0.5, 0.3, 0.05, { color: LAMP, style: PART.AirLamp, ao: false });
  for (const side of [-1, 1]) {
    const x = side * R * 1.1;
    b.box(x, wy - 0.05, w.lead * L + 0.05, 0.6, 0.25, 0.08, { color: LAMP, style: PART.AirLamp, ao: false });
    const tipZ = w.lead * L - w.sweep * L - w.chordTip * L * 0.4;
    b.box(side * (half - 0.15), wy + w.dihedral * half, tipZ, 0.3, 0.3, 0.45, { color: side > 0 ? RED : GREEN, style: side > 0 ? PART.AirRed : PART.AirGreen, ao: false });
  }
  b.box(0, Y + R * 0.98, -0.05 * L, 0.35, 0.25, 0.45, { color: RED, style: PART.AirRed, ao: false });
  b.box(0, Y - R * 1.02 - 0.2, 0.05 * L, 0.35, 0.2, 0.45, { color: RED, style: PART.AirRed, ao: false });
}

const cache = new Map<AircraftId, THREE.BufferGeometry>();

/** Uçak geometrisi (tür başına bir kez kurulur; kare ölçeğinde). */
export function aircraftGeometry(id: AircraftId): THREE.BufferGeometry {
  const hit = cache.get(id);
  if (hit) return hit.clone();
  const b = new ModelBuilder(0);
  aircraft(b, id);
  const g = b.toGeometry();
  g.scale(AIRCRAFT_SCALE, AIRCRAFT_SCALE, AIRCRAFT_SCALE);
  g.computeBoundingSphere();
  cache.set(id, g);
  return g.clone();
}

/** Uçağın yere düşen gölgesi: gövde, kanatlar ve kuyruğun düz izdüşümü (kare ölçeğinde). */
export function aircraftShadowGeometry(id: AircraftId): THREE.BufferGeometry {
  const shape = AIRCRAFT_SHAPE[id];
  const s = SPECS[id];
  const L = shape.lengthM;
  const R = shape.bodyM / 2;
  const half = shape.spanM / 2;
  const pos: number[] = [];
  const quad = (p: [number, number][]) => {
    // Yukarı bakan iki üçgen (x, z düzleminde; köşeler saat yönünün tersine, üstten).
    const tri = (a: [number, number], b2: [number, number], c: [number, number]) => {
      const cross = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]);
      const [q, r] = cross <= 0 ? [b2, c] : [c, b2];
      pos.push(a[0], 0, a[1], q[0], 0, q[1], r[0], 0, r[1]);
    };
    tri(p[0], p[1], p[2]);
    tri(p[0], p[2], p[3]);
  };
  // Parçalar üst üste binmez (yarı saydam gölge iki kat koyulaşmasın): kanatlar gövde kenarından başlar.
  const bw = R * 0.85;
  quad([
    [-bw, 0.4 * L],
    [bw, 0.4 * L],
    [bw, -0.47 * L],
    [-bw, -0.47 * L],
  ]);
  quad([
    [-R * 0.3, 0.5 * L],
    [R * 0.3, 0.5 * L],
    [bw, 0.4 * L],
    [-bw, 0.4 * L],
  ]);
  const w = s.wing;
  const t = s.tail;
  const tl = id === "turboprop" ? s.fin.z1 * L + t.chordRoot * L + 0.02 * L : t.lead * L;
  for (const sd of [-1, 1]) {
    const k = bw / half;
    quad([
      [sd * bw, w.lead * L - w.sweep * L * k],
      [sd * half, w.lead * L - w.sweep * L],
      [sd * half, w.lead * L - w.sweep * L - w.chordTip * L],
      [sd * bw, w.lead * L - w.sweep * L * k - w.chordRoot * L],
    ]);
    const th = t.span * L * 0.5;
    const kt = Math.min(0.9, bw / th);
    quad([
      [sd * bw, tl - t.sweep * L * kt],
      [sd * th, tl - t.sweep * L],
      [sd * th, tl - t.sweep * L - t.chordTip * L],
      [sd * bw, tl - t.sweep * L * kt - t.chordRoot * L],
    ]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.scale(AIRCRAFT_SCALE, AIRCRAFT_SCALE, AIRCRAFT_SCALE);
  return g;
}
