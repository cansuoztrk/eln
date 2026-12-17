import type * as THREE from "three";
import type { RailModeId } from "../../game/catalog/rail";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { faceQuad, footprint, PART, sideStrip } from "../vehicles/models";
import { carLength } from "./railFleet";

/**
 * Tren vagonları (Aşama 4): hepsi kodla, kutu ve dörtgenlerden kurulur (dosya yok). Yerel
 * koordinat: taban ortası orijinde (ray üstü), ön +z, boy `carLength(mode)`. Her biçimin kendi
 * gövdesi ve burnu vardır: tramvayın alçak tabanı ve yuvarlak burnu, metronun düz alnı, banliyö
 * treninin eğik kabini, hızlı trenin uzun sivri burnu. Vagon türleri:
 *
 * - `lead`: önde kabin (farlar, ön cam, yanan hedef tabelası, hat rengi rozeti);
 * - `middle`: kabinsiz (iki uçta körük);
 * - `trail`: arkada kabin, stop lambaları kırmızı.
 *
 * Parça kodları araç gölgelendiricisiyle aynıdır (`vehicles/models.ts` → `PART`): gövde bandı hat
 * rengine boyanır, yolcu pencereleri o saatin doluluğunu gösterir, farlar ve tabela gece yanar.
 */

export type CarRole = "lead" | "middle" | "trail";
export const CAR_ROLES: readonly CarRole[] = ["lead", "middle", "trail"];

type V3 = [number, number, number];

const WHITE: RGB = [1, 1, 1];
const UNDER = lin("#1b1d20");
const BOGIE = lin("#2a2d31");
const GLASS = lin("#26323d");
const HEAD = lin("#fff4d6");
const TAIL = lin("#e0362c");
const SIGN = lin("#ffcf6e");
const DOOR = lin("#5c636b");
const PANTO = lin("#3a3f45");

interface CarSpec {
  /** En, gövde yüksekliği ve taban yüksekliği (ray üstünden). */
  W: number;
  H: number;
  floor: number;
  body: RGB;
  roof: RGB;
  /** Hat rengine boyanan bantlar (alt ve üst y). */
  stripes: [number, number][];
  /** Yolcu penceresi bandı (taban üstünden). */
  windows: [number, number];
  doors: number;
  /** Kabin burnunun boyu ve biçimi. */
  nose: number;
  shape: "round" | "flat" | "slope" | "bullet";
  /** Pantograf hangi vagonda. */
  pantograph: CarRole | null;
}

const SPECS: Readonly<Record<RailModeId, CarSpec>> = {
  tram: {
    W: 0.104,
    H: 0.1,
    floor: 0.01,
    body: lin("#f1ede3"),
    roof: lin("#d7d3ca"),
    stripes: [
      [0.012, 0.03],
      [0.098, 0.104],
    ],
    windows: [0.042, 0.092],
    doors: 2,
    nose: 0.02,
    shape: "round",
    pantograph: "middle",
  },
  metro: {
    W: 0.114,
    H: 0.108,
    floor: 0.014,
    body: lin("#c9ced4"),
    roof: lin("#aab0b6"),
    stripes: [[0.038, 0.05]],
    windows: [0.056, 0.1],
    doors: 4,
    nose: 0.012,
    shape: "flat",
    pantograph: null,
  },
  rail: {
    W: 0.118,
    H: 0.122,
    floor: 0.016,
    body: lin("#f0f1ef"),
    roof: lin("#9ca2a8"),
    stripes: [
      [0.02, 0.044],
      [0.118, 0.126],
    ],
    windows: [0.06, 0.106],
    doors: 3,
    nose: 0.03,
    shape: "slope",
    pantograph: "lead",
  },
  highSpeedRail: {
    W: 0.11,
    H: 0.108,
    floor: 0.012,
    body: lin("#f5f6f4"),
    roof: lin("#d4d8dc"),
    stripes: [[0.044, 0.052]],
    windows: [0.06, 0.09],
    doors: 1,
    nose: 0.12,
    shape: "bullet",
    pantograph: "middle",
  },
};

/** Boji: iki tekerlek takımı ve çerçeve. */
function bogie(b: ModelBuilder, z: number, W: number): void {
  b.box(0, 0.002, z, W * 0.78, 0.012, 0.07, { color: BOGIE, ao: false });
  for (const dz of [-0.022, 0.022]) {
    for (const s of [-1, 1]) b.box(s * (W * 0.39 + 0.004), 0, z + dz, 0.008, 0.02, 0.026, { color: UNDER, ao: false });
  }
}

/** Pantograf: tavanda taban, iki kol ve tel çubuğu. */
function pantograph(b: ModelBuilder, y: number, z: number, W: number): void {
  b.box(0, y, z, W * 0.4, 0.006, 0.03, { color: PANTO, ao: false });
  const top = y + 0.05;
  b.beam([0, y + 0.006, z - 0.012], [0, top - 0.02, z + 0.018], 0.004, PANTO);
  b.beam([0, top - 0.02, z + 0.018], [0, top, z - 0.006], 0.004, PANTO);
  b.beam([-W * 0.3, top, z - 0.006], [W * 0.3, top, z - 0.006], 0.004, PANTO);
}

/**
 * Kabin burnu: gövde kesitinden (z0) uca (z1) daralan ve alçalan dört yüz; `dir` +1 önde, −1
 * arkada. Uçta küçük bir alın yüzü kalır.
 */
function taperedNose(b: ModelBuilder, s: CarSpec, z0: number, z1: number, dir: 1 | -1, tipW: number, tipTop: number): void {
  const y0 = s.floor;
  const y1 = s.floor + s.H;
  const hw = s.W / 2;
  const tw = tipW / 2;
  const zz = (z: number) => z * dir;
  // Arka yüz yönü dir'e göre değişir: köşeler dışarıdan bakınca saat yönünün tersine olmalı.
  const quad = (p0: V3, p1: V3, p2: V3, p3: V3, col: RGB, part: number) => {
    if (dir > 0) b.quad(p0, p1, p2, p3, col, part);
    else b.quad(p1, p0, p3, p2, col, part);
  };
  // Sağ (+x) ve sol (−x) yanlar.
  quad([hw, y0, zz(z0)], [tw, y0, zz(z1)], [tw, tipTop, zz(z1)], [hw, y1, zz(z0)], s.body, PART.Fixed);
  quad([-tw, y0, zz(z1)], [-hw, y0, zz(z0)], [-hw, y1, zz(z0)], [-tw, tipTop, zz(z1)], s.body, PART.Fixed);
  // Üst eğim: arkası tavan rengi, önü cam.
  const zm = z0 + (z1 - z0) * 0.45;
  const ym = y1 - (y1 - tipTop) * 0.45;
  const wm = hw - (hw - tw) * 0.45;
  quad([-hw, y1, zz(z0)], [hw, y1, zz(z0)], [wm, ym, zz(zm)], [-wm, ym, zz(zm)], s.roof, PART.Fixed);
  quad([-wm, ym, zz(zm)], [wm, ym, zz(zm)], [tw, tipTop, zz(z1)], [-tw, tipTop, zz(z1)], GLASS, PART.Glass);
  // Uçtaki alın.
  quad([tw, y0, zz(z1)], [-tw, y0, zz(z1)], [-tw, tipTop, zz(z1)], [tw, tipTop, zz(z1)], s.body, PART.Fixed);
}

/** Bir vagon. */
function railCar(b: ModelBuilder, mode: RailModeId, role: CarRole): void {
  const s = SPECS[mode];
  const L = carLength(mode);
  const W = s.W;
  const hw = W / 2;
  const f = L / 2;
  const y0 = s.floor;
  const y1 = s.floor + s.H;
  const cab = role === "lead" ? 1 : role === "trail" ? -1 : 0;
  footprint(b, W, L);
  // Alt şasi ve bojiler.
  b.box(0, 0.008, 0, W * 0.86, y0 - 0.006 + 0.004, L * 0.94, { color: UNDER, ao: false, skip: ["top"] });
  for (const z of [f - L * 0.2, -(f - L * 0.2)]) bogie(b, z, W);
  // Gövde: kabinli uçta burun boyu kadar kısalır.
  const zFront = cab === 1 ? f - s.nose : f;
  const zBack = cab === -1 ? -(f - s.nose) : -f;
  const len = zFront - zBack;
  const mid = (zFront + zBack) / 2;
  b.box(0, y0, mid, W, s.H, len, { color: s.body, top: s.roof, ao: false });
  // Hat rengi bantları (gövde boyu).
  for (const [a, c] of s.stripes) {
    for (const side of [-1, 1]) sideStrip(b, side * hw, zBack + 0.003, zFront - 0.003, y0 + a, y0 + Math.min(c, s.H - 0.001), WHITE, PART.Paint, L, f);
  }
  // Yolcu pencereleri: önden arkaya doluluk.
  const wz0 = zBack + (cab === -1 ? 0.02 : 0.012);
  const wz1 = zFront - (cab === 1 ? 0.02 : 0.012);
  for (const side of [-1, 1]) sideStrip(b, side * hw, wz0, wz1, y0 + s.windows[0], y0 + s.windows[1], GLASS, PART.Load, L, f);
  // Kapılar: pencere bandının önünde koyu dikdörtgenler.
  for (let k = 0; k < s.doors; k++) {
    const zc = wz0 + ((k + 0.5) * (wz1 - wz0)) / s.doors;
    for (const side of [-1, 1]) {
      const x = side * (hw + 0.0016);
      const dz = 0.011;
      if (side > 0) b.quad([x, y0 + 0.006, zc + dz], [x, y0 + 0.006, zc - dz], [x, y0 + s.windows[1], zc - dz], [x, y0 + s.windows[1], zc + dz], DOOR, PART.Fixed);
      else b.quad([x, y0 + 0.006, zc - dz], [x, y0 + 0.006, zc + dz], [x, y0 + s.windows[1], zc + dz], [x, y0 + s.windows[1], zc - dz], DOOR, PART.Fixed);
    }
  }
  // Körükler: kabinsiz uçlarda koyu bağlantı.
  for (const end of [1, -1] as const) {
    if (end === cab) continue;
    b.box(0, y0 + 0.008, end * (f - 0.002), W * 0.62, s.H * 0.78, 0.006, { color: UNDER, ao: false });
  }
  // Kabin.
  if (cab !== 0) cabEnd(b, mode, s, cab as 1 | -1, zFront, zBack);
  if (s.pantograph === role) pantograph(b, y1, role === "middle" ? 0 : -cab * L * 0.25, W);
}

function cabEnd(b: ModelBuilder, mode: RailModeId, s: CarSpec, dir: 1 | -1, zFront: number, zBack: number): void {
  const L = carLength(mode);
  const f = L / 2;
  const W = s.W;
  const hw = W / 2;
  const y0 = s.floor;
  const y1 = s.floor + s.H;
  const base = dir === 1 ? zFront : -zBack;
  const lights = dir === 1 ? HEAD : TAIL;
  const lightPart = dir === 1 ? PART.Head : PART.Tail;
  if (s.shape === "bullet") {
    taperedNose(b, s, base, f, dir, W * 0.3, y0 + s.H * 0.32);
    // Farlar burnun alt yanlarında.
    for (const side of [-1, 1]) {
      const x = side * W * 0.24;
      const z = (base + (f - base) * 0.72) * dir;
      b.box(x, y0 + 0.012, z, 0.014, 0.008, 0.012, { color: lights, style: lightPart, topStyle: lightPart, ao: false });
    }
    return;
  }
  const front = dir === 1;
  if (s.shape === "round") {
    b.box(0, y0, dir * (base + s.nose / 2), W * 0.9, s.H * 0.96, s.nose, { color: s.body, top: s.roof, ao: false });
  } else if (s.shape === "slope") {
    taperedNose(b, s, base, f, dir, W * 0.92, y1 - 0.034);
  } else {
    b.box(0, y0, dir * (base + s.nose / 2), W, s.H, s.nose, { color: s.body, top: s.roof, ao: false });
  }
  const face = dir * f;
  const fw = s.shape === "round" ? hw * 0.9 : s.shape === "slope" ? hw * 0.92 : hw;
  // Ön cam (eğik burunda cam üst yüzdedir), tabela, rozet ve lambalar.
  if (s.shape !== "slope") faceQuad(b, face, front, -fw + 0.008, fw - 0.008, y0 + s.windows[0] - 0.006, y0 + s.windows[1] - 0.012, GLASS, PART.Glass);
  const signTop = s.shape === "slope" ? y1 - 0.036 : y1 - 0.004;
  if (front) {
    faceQuad(b, face, true, -fw * 0.62, fw * 0.36, signTop - 0.012, signTop - 0.002, SIGN, PART.Head);
    faceQuad(b, face, true, fw * 0.44, fw * 0.8, signTop - 0.013, signTop - 0.001, WHITE, PART.Paint);
  }
  for (const side of [-1, 1]) {
    const xa = side * (fw - 0.008);
    const xb = side * (fw - 0.024);
    faceQuad(b, face, front, Math.min(xa, xb), Math.max(xa, xb), y0 + 0.012, y0 + 0.022, lights, lightPart);
  }
}

/** Vagon geometrisi (biçim ve tür başına bir kez kurulur). */
export function trainCarGeometry(mode: RailModeId, role: CarRole): THREE.BufferGeometry {
  const b = new ModelBuilder(0);
  railCar(b, mode, role);
  return b.toGeometry();
}

/** Uzak görünüşte vagonun kutu ölçüleri (en, yükseklik, boy). */
export function farCarShape(mode: RailModeId): [number, number, number] {
  const s = SPECS[mode];
  return [s.W, s.floor + s.H, carLength(mode) * 0.96];
}

/** Gövde rengi (uzak kutunun rengi hat rengiyle bununla karışır). */
export function carBodyColor(mode: RailModeId): RGB {
  return SPECS[mode].body;
}
