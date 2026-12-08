import * as THREE from "three";
import { getBuildingDef } from "../../game/catalog/buildings";
import { DIR8_DX, DIR8_DZ, oppositeDir, TRACK_BY_KEY } from "../../game/catalog/rail";
import type { Building, World } from "../../game/world/world";
import type { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import type { SharedUniforms } from "../shared";
import { AIRFIELD_LIFT, REGIONAL_LAYOUT } from "../air/layout";
import { curveAt, isStraight, stubCurve, tileCurve, tileRoutes, type Curve, type TrackHeights } from "./geometry";

/**
 * Havalimanının hava tarafı yüzeyleri (Aşama 4.6): pist ve taksi yolu kareleri. Raylar gibi kare kare,
 * bağlantılarına göre çizilir; geometri pist ve taksi yolunun gerçek bağlantılarından gelir.
 *
 * - Pist: koyu asfalt şerit, kenar çizgileri, orta hat kesikleri; uçlarda eşik "piyano tuşları" ve pistin
 *   o uçtan kullanılış yönünün numarası (pusula yönü ÷ 10: kuzeye "36", doğuya "09"), uzun pistte
 *   iniş bölgesi ve nişan işaretleri. Gece kenar ışıkları ve yeşil eşik ışıkları yanar.
 * - Taksi yolu: dar asfalt, sarı orta çizgi (kavşaklarda dönüş çizgileri), gece mavi kenar ışıkları.
 *   Park yerinin ya da terminalin önündeki taksi yolu karesi apron betonuyla döşenir.
 *
 * Işıklar ayrı bir ağdadır (`glow`): toplanarak çizilir, gündüz sönük, gece parlak.
 */

type V3 = [number, number, number];

const RUNWAY = TRACK_BY_KEY.runway.id;

/** Ölçüler (kare). Pist 60 m, taksi yolu 30 m genişliğinde çizilir. */
export const AIRFIELD_DIM = {
  runwayHalf: 0.3,
  taxiHalf: 0.15,
} as const;

const LIFT = AIRFIELD_LIFT;

const COL = {
  runway: lin("#3a3d41"),
  taxi: lin("#50545a"),
  apron: lin("#8d9196"),
  white: lin("#e9ecef"),
  yellow: lin("#f0c443"),
  edgeLight: lin("#fff0c8"),
  green: lin("#46f08a"),
  blue: lin("#4a86ff"),
} as const;

/** Yedi parçalı rakamlar (a üst, b sağ üst, c sağ alt, d alt, e sol alt, f sol üst, g orta). */
const DIGITS = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];

/** Pistin bu yönden kullanılışının numarası: 8 yönün pusula açısı ÷ 10 (kuzey 36). */
export function runwayNumber(dir: number): number {
  return Math.round(((dir & 7) * 45) / 10) || 36;
}

interface Frame {
  /** Başlangıç noktası, ilerleme yönü (birim); sağ taraf (−tz, tx). */
  ox: number;
  oz: number;
  tx: number;
  tz: number;
}

/** Yüzü yukarı bakan dörtgen (köşe sırası gerekirse çevrilir). */
function upQuad(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, col: RGB): void {
  const ux = p1[0] - p0[0];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vz = p2[2] - p0[2];
  if (uz * vx - ux * vz >= 0) b.quad(p0, p1, p2, p3, col);
  else b.quad(p3, p2, p1, p0, col);
}

type Height = (x: number, z: number) => number;

/** Çerçevede [u0, u1] boyuna, [v0, v1] enine dikdörtgen. */
function frameQuad(b: ModelBuilder, h: Height, f: Frame, u0: number, u1: number, v0: number, v1: number, lift: number, col: RGB): void {
  const p = (u: number, v: number): V3 => {
    const x = f.ox + f.tx * u - f.tz * v;
    const z = f.oz + f.tz * u + f.tx * v;
    return [x, h(x, z) + lift, z];
  };
  upQuad(b, p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1), col);
}

/** Küçük ışık: yukarı bakan kare, köşeleri (±1, ±1) dokusuyla (ışık ortadan kenara söner). */
function light(glow: ModelBuilder, h: Height, x: number, z: number, col: RGB, size = 0.07): void {
  lightAt(glow, x, h(x, z) + LIFT.light, z, col, size);
}

function lightAt(glow: ModelBuilder, x: number, y: number, z: number, col: RGB, size = 0.07): void {
  const s = size / 2;
  glow.quad([x - s, y, z + s], [x + s, y, z + s], [x + s, y, z - s], [x - s, y, z - s], col, 0, [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ]);
}

/**
 * Işık malzemesi: toplanarak çizilir; gündüz sönük, gece parlak, bilgi katmanında söner.
 * Renk tepe rengidir; köşelere doğru karesiyle azalır (yuvarlak bir ışık lekesi).
 */
export function airfieldGlowMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: shared.uNight, uInfoOn: shared.uInfoOn },
    vertexColors: true,
    vertexShader: /* glsl */ `
      attribute vec4 aFacade;
      varying vec3 vCol;
      varying vec2 vUv;
      void main() {
        vCol = color;
        vUv = aFacade.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform float uInfoOn;
      varying vec3 vCol;
      varying vec2 vUv;
      void main() {
        float r = clamp(1.0 - length(vUv), 0.0, 1.0);
        float a = r * r * (0.12 + 1.7 * uNight) * (1.0 - 0.9 * uInfoOn);
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Eğri boyunca `half` yarı genişlikte şerit. */
function curveStrip(b: ModelBuilder, h: Height, c: Curve, half: number, lift: number, col: RGB, t0 = 0, t1 = 1): void {
  const n = isStraight(c) ? 1 : 8;
  const p = [0, 0, 0, 0];
  let prev: [V3, V3] | null = null;
  for (let k = 0; k <= n; k++) {
    curveAt(c, t0 + ((t1 - t0) * k) / n, p);
    const lx = p[0] + p[3] * half;
    const lz = p[1] - p[2] * half;
    const rx = p[0] - p[3] * half;
    const rz = p[1] + p[2] * half;
    const cur: [V3, V3] = [
      [lx, h(lx, lz) + lift, lz],
      [rx, h(rx, rz) + lift, rz],
    ];
    if (prev) upQuad(b, prev[0], prev[1], cur[1], cur[0], col);
    prev = cur;
  }
}

function linkDirs(mask: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < 8; d++) if (mask & (1 << d)) out.push(d);
  return out;
}

/** `d` yönündeki komşu bağlı bir pist karesi mi. */
function runwayTowards(w: World, x: number, z: number, d: number): boolean {
  const nx = x + DIR8_DX[d];
  const nz = z + DIR8_DZ[d];
  return w.inBounds(nx, nz) && w.track[nz * w.width + nx] === RUNWAY && w.trackLinked(0, nz * w.width + nx, oppositeDir(d));
}

/** `d` yönünde art arda kaç pist karesi var (bu kare hariç). */
function runwayRun(w: World, x: number, z: number, d: number): number {
  let n = 0;
  let cx = x;
  let cz = z;
  while (n < 400 && w.trackLinked(0, cz * w.width + cx, d) && runwayTowards(w, cx, cz, d)) {
    cx += DIR8_DX[d];
    cz += DIR8_DZ[d];
    n++;
  }
  return n;
}

/** Karenin kenar komşularından biri park yeri ya da terminal mi (taksi yolu apron betonuyla döşenir). */
function nextToApron(w: World, x: number, z: number): boolean {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    if (!w.inBounds(x + dx, z + dz)) continue;
    const b = w.buildingAt(x + dx, z + dz);
    const kind = b ? getBuildingDef(b.defId).air?.kind : undefined;
    if (kind === "stand" || kind === "terminal") return true;
  }
  return false;
}

/** Pist numarası: iki yedi parçalı rakam, yaklaşan pilotun okuyacağı yönde. */
function designator(b: ModelBuilder, h: Height, f: Frame, u0: number, num: number): void {
  const w = 0.085;
  const hh = 0.16;
  const t = 0.022;
  const gap = 0.035;
  const segs: Record<string, [number, number, number, number]> = {
    a: [0, hh - t, w, hh],
    b: [w - t, hh / 2, w, hh],
    c: [w - t, 0, w, hh / 2],
    d: [0, 0, w, t],
    e: [0, 0, t, hh / 2],
    f: [0, hh / 2, t, hh],
    g: [0, hh / 2 - t / 2, w, hh / 2 + t / 2],
  };
  const text = String(num).padStart(2, "0");
  for (let k = 0; k < 2; k++) {
    const v0 = k === 0 ? -gap / 2 - w : gap / 2;
    for (const s of DIGITS[Number(text[k])]) {
      const [x0, y0, x1, y1] = segs[s];
      frameQuad(b, h, f, u0 + y0, u0 + y1, v0 + x0, v0 + x1, LIFT.mark, COL.white);
    }
  }
}

/** Pist karesi: yüzey, çizgiler, uç işaretleri, yandan bağlanan taksi yolları ve ışıklar. */
function runwayTile(b: ModelBuilder, glow: ModelBuilder, w: World, h: Height, x: number, z: number, mask: number): void {
  const dirs = linkDirs(mask);
  const along = dirs.filter((d) => runwayTowards(w, x, z, d));
  const RH = AIRFIELD_DIM.runwayHalf;
  // Eksen: iki pist komşusu varsa onların doğrultusu; tek komşulu uç karede içeri bakan yön.
  const end = along.length === 1;
  const axis = along.length ? along[0] : dirs.length ? dirs[0] : 2;
  const len = axis & 1 ? Math.SQRT2 : 1;
  const tx = DIR8_DX[axis] / len;
  const tz = DIR8_DZ[axis] / len;
  const cx = x + 0.5;
  const cz = z + 0.5;
  const f: Frame = { ox: cx - (DIR8_DX[axis] / 2), oz: cz - (DIR8_DZ[axis] / 2), tx, tz };

  // Yandan bağlanan taksi yolları (pistin altında kalan kısmı pist örter).
  for (const d of dirs) {
    if (along.includes(d)) continue;
    const dl = d & 1 ? Math.SQRT2 : 1;
    const side: Frame = { ox: cx + DIR8_DX[d] / 2, oz: cz + DIR8_DZ[d] / 2, tx: -DIR8_DX[d] / dl, tz: -DIR8_DZ[d] / dl };
    frameQuad(b, h, side, 0, dl / 2, -AIRFIELD_DIM.taxiHalf, AIRFIELD_DIM.taxiHalf, LIFT.taxi, COL.taxi);
    frameQuad(b, h, side, 0, Math.max(0.02, dl / 2 - RH), -0.008, 0.008, LIFT.mark, COL.yellow);
  }

  frameQuad(b, h, f, 0, len, -RH, RH, LIFT.runway, COL.runway);
  if (!along.length) return;
  // Kenar çizgileri ve kenar ışıkları.
  frameQuad(b, h, f, 0, len, -RH + 0.022, -RH + 0.038, LIFT.mark, COL.white);
  frameQuad(b, h, f, 0, len, RH - 0.038, RH - 0.022, LIFT.mark, COL.white);
  for (const u of [0.25, 0.75]) {
    for (const s of [-1, 1]) {
      const v = s * (RH + 0.012);
      light(glow, h, f.ox + tx * u * len - tz * v, f.oz + tz * u * len + tx * v, COL.edgeLight);
    }
  }
  const back = runwayRun(w, x, z, oppositeDir(axis));
  const ahead = runwayRun(w, x, z, axis);
  const total = back + ahead + 1;
  if (end) {
    // Eşik: piyano tuşları, pist numarası ve yeşil eşik ışıkları.
    for (const v of [0.05, 0.11, 0.17, 0.23]) {
      for (const s of [-1, 1]) frameQuad(b, h, f, 0.05, 0.34, s * v - 0.016, s * v + 0.016, LIFT.mark, COL.white);
    }
    designator(b, h, f, 0.42, runwayNumber(axis));
    for (let k = 0; k < 9; k++) {
      const v = -0.26 + (k * 0.52) / 8;
      light(glow, h, f.ox + tx * 0.02 - tz * v, f.oz + tz * 0.02 + tx * v, COL.green);
    }
    return;
  }
  // Orta hat kesiği.
  frameQuad(b, h, f, 0.2 * len, 0.7 * len, -0.01, 0.01, LIFT.mark, COL.white);
  // Uzun pistte iniş bölgesi (uçtan 3. kare) ve nişan işareti (4. kare), iki uçtan da.
  if (total >= 10) {
    const fromEnd = Math.min(back, ahead);
    if (fromEnd === 2) {
      for (const v of [0.1, 0.16]) for (const s of [-1, 1]) frameQuad(b, h, f, 0.3 * len, 0.7 * len, s * v - 0.014, s * v + 0.014, LIFT.mark, COL.white);
    } else if (fromEnd === 3) {
      for (const s of [-1, 1]) frameQuad(b, h, f, 0.1 * len, 0.9 * len, s * 0.085, s * 0.2, LIFT.mark, COL.white);
    }
  }
}

/** Taksi yolu karesi: asfalt, sarı orta çizgi, kenar ışıkları; park yerinin önündeyse apron. */
function taxiTile(b: ModelBuilder, glow: ModelBuilder, w: World, h: Height, x: number, z: number, i: number, mask: number): void {
  const apron = nextToApron(w, x, z);
  if (apron) {
    const p = (fx: number, fz: number): V3 => [fx, h(fx, fz) + LIFT.apron, fz];
    upQuad(b, p(x, z), p(x + 1, z), p(x + 1, z + 1), p(x, z + 1), COL.apron);
  }
  const TH = AIRFIELD_DIM.taxiHalf;
  if (!mask) {
    const f: Frame = { ox: x + 0.5 - TH, oz: z + 0.5, tx: 1, tz: 0 };
    frameQuad(b, h, f, 0, 2 * TH, -TH, TH, LIFT.taxi, COL.taxi);
    return;
  }
  const { routes, stubs } = tileRoutes(w, 0, i, mask);
  const p = [0, 0, 0, 0];
  const curves: Curve[] = [...routes.map(([a, c]) => tileCurve(x, z, a, c)), ...stubs.map((d) => stubCurve(x, z, d))];
  for (const c of curves) if (!apron) curveStrip(b, h, c, TH, LIFT.taxi, COL.taxi);
  for (const c of curves) curveStrip(b, h, c, 0.008, LIFT.mark, COL.yellow);
  if (apron) return;
  for (const [a, c] of routes) {
    const cv = tileCurve(x, z, a, c);
    if (!isStraight(cv)) continue;
    curveAt(cv, 0.5, p);
    for (const s of [-1, 1]) {
      const o = s * (TH + 0.014);
      light(glow, h, p[0] - p[3] * o, p[1] + p[2] * o, COL.blue, 0.06);
    }
  }
}

/** Hava tarafı karesi (pist ya da taksi yolu). */
export function airfieldTile(b: ModelBuilder, glow: ModelBuilder, w: World, heights: TrackHeights, x: number, z: number, i: number): void {
  const h: Height = (fx, fz) => heights.base(i, fx, fz);
  const mask = w.trackMask(0, i);
  if (w.track[i] === RUNWAY) runwayTile(b, glow, w, h, x, z, mask);
  else taxiTile(b, glow, w, h, x, z, i, mask);
}

/**
 * Hazır (bölgesel) havalimanının pist ışıkları: pistini yapı modeli çizer, ışıklar modüler pistle aynı ağda
 * (gündüz sönük, gece parlak). Yerleşim `REGIONAL_LAYOUT`'tan, yapının dönüşüyle dünyaya çevrilir.
 */
export function regionalRunwayLights(glow: ModelBuilder, b: Building): void {
  const RL = REGIONAL_LAYOUT;
  const c = [1, 0, -1, 0][b.rot];
  const s = [0, 1, 0, -1][b.rot];
  const ox = b.x + b.w / 2;
  const oz = b.z + b.d / 2;
  const y = b.baseHeight + RL.ground + (LIFT.light - LIFT.runway);
  const at = (lx: number, lz: number, col: RGB) => lightAt(glow, ox + lx * c + lz * s, y, oz - lx * s + lz * c, col);
  const [x0, x1] = RL.runwayEnds;
  const v = RL.runwayHalf - 0.05;
  const n = Math.max(2, Math.round((x1 - x0) / 0.6));
  for (let k = 0; k <= n; k++) {
    const lx = x0 + ((x1 - x0) * k) / n;
    at(lx, RL.runwayZ - v, COL.edgeLight);
    at(lx, RL.runwayZ + v, COL.edgeLight);
  }
  for (const lx of [x0 + 0.03, x1 - 0.03]) for (let k = -2; k <= 2; k++) at(lx, RL.runwayZ + (k / 2.5) * v, COL.green);
}
