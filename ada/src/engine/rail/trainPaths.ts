import { oppositeDir, trackTypeDef, type TrackLevel } from "../../game/catalog/rail";
import { segmentDistanceAt, stateHeading, stateTile, type SpeedProfile } from "../../game/transport/RailNetwork";
import type { World } from "../../game/world/world";
import { curveAt, isStraight, RAIL_DIM, tileCurve, type Curve } from "./geometry";

/**
 * Trenin bir bacakta izlediği yol (Aşama 4). Bacağın durum dizisi (kare × yön) ray çiziminin
 * kullandığı eğrilerden örneklenir: tren tam rayın üstünden gider. Çift hatta tren gidiş yönünün
 * sağındaki hattadır; tek hatta ortada. Hız profilinin kesimleri kare ortasından kare ortasınadır:
 * `centers[k]`, k. durumun kare ortasına denk gelen yay uzunluğudur. Duran trenin önü ve arkası
 * peronun düz rayında kalır; yolun iki ucunda bunun için düz uzantı vardır.
 *
 * Saf mantıktır (çizim yok): yükseklik bir işlevle verilir, Node'da sınanır.
 */

/** Kare `i`'de, girişi `from` kapısında, çıkışı `to` kapısında olan eğrinin t noktasının ray üstü yüksekliği. */
export type RailHeight = (i: number, x: number, z: number, from: number, to: number, t: number) => number;

export interface TrainPath {
  xs: Float32Array;
  ys: Float32Array;
  zs: Float32Array;
  /** Örneklerin yay uzunluğu (kare). */
  cum: Float32Array;
  /** k. durumun kare ortasındaki yay uzunluğu. */
  centers: Float32Array;
  length: number;
}

/** Bir karenin hat ekseninin sağa kayması: çift hatta yarım hat aralığı, tek hatta 0. */
export function laneOffset(world: World, level: TrackLevel, i: number): number {
  const type = level === 0 ? world.track : world.tunnel;
  return trackTypeDef(type[i])?.tracks === 2 ? RAIL_DIM.spacing / 2 : 0;
}

/**
 * Durum dizisinden yol. `ext`: iki uçtaki düz uzantının boyu (kare). Durum dizisi en az iki
 * durum içermelidir.
 */
export function buildTrainPath(world: World, level: TrackLevel, states: readonly number[], height: RailHeight, ext: number): TrainPath | null {
  const m = states.length - 1;
  if (m < 1) return null;
  const W = world.width;
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const centers: number[] = new Array(m + 1).fill(0);
  const p = [0, 0, 0, 0];
  const centerIdx: number[] = new Array(m + 1).fill(0);
  /** Eğrinin [t0, t1] aralığını örnekler; ilk nokta önceki eğrinin sonuyla aynıysa atlanır. */
  const sample = (i: number, c: Curve, from: number, to: number, t0: number, t1: number, centerAt: number | null) => {
    const n = isStraight(c) ? 1 : 4;
    const steps = Math.max(1, Math.round(((t1 - t0) / 0.5) * n));
    const off = laneOffset(world, level, i);
    for (let k = 0; k <= steps; k++) {
      if (k === 0 && xs.length) {
        if (centerAt !== null && t0 === 0.5) centerIdx[centerAt] = xs.length - 1;
        continue;
      }
      const t = t0 + ((t1 - t0) * k) / steps;
      curveAt(c, t, p);
      const x = p[0] - p[3] * off;
      const z = p[1] + p[2] * off;
      if (centerAt !== null && Math.abs(t - 0.5) < 1e-9) centerIdx[centerAt] = xs.length;
      xs.push(x);
      zs.push(z);
      ys.push(height(i, p[0], p[1], from, to, t));
    }
  };
  for (let k = 0; k <= m; k++) {
    const i = stateTile(states[k]);
    const x = i % W;
    const z = (i - x) / W;
    const h = stateHeading(states[k]);
    const from = oppositeDir(h);
    const to = k < m ? stateHeading(states[k + 1]) : h;
    const c = tileCurve(x, z, from, to);
    if (k === 0) sample(i, c, from, to, 0.5, 1, 0);
    else if (k === m) sample(i, c, from, to, 0, 0.5, m);
    else sample(i, c, from, to, 0, 1, k);
  }
  // Uçlara düz uzantı: başta geriye, sonda ileriye (ilk ve son örneğin teğeti boyunca).
  const extend = (atStart: boolean) => {
    const a = atStart ? 0 : xs.length - 1;
    const b = atStart ? 1 : xs.length - 2;
    let dx = xs[a] - xs[b];
    let dz = zs[a] - zs[b];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const n = Math.max(1, Math.ceil(ext / 0.5));
    const pts: [number, number, number][] = [];
    for (let k = 1; k <= n; k++) pts.push([xs[a] + (dx * ext * k) / n, ys[a], zs[a] + (dz * ext * k) / n]);
    if (atStart) {
      pts.reverse();
      xs.unshift(...pts.map((q) => q[0]));
      ys.unshift(...pts.map((q) => q[1]));
      zs.unshift(...pts.map((q) => q[2]));
      for (let k = 0; k <= m; k++) centerIdx[k] += n;
    } else {
      xs.push(...pts.map((q) => q[0]));
      ys.push(...pts.map((q) => q[1]));
      zs.push(...pts.map((q) => q[2]));
    }
  };
  extend(true);
  extend(false);
  const cum = new Float32Array(xs.length);
  for (let k = 1; k < xs.length; k++) cum[k] = cum[k - 1] + Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
  for (let k = 0; k <= m; k++) centers[k] = cum[centerIdx[k]];
  return {
    xs: Float32Array.from(xs),
    ys: Float32Array.from(ys),
    zs: Float32Array.from(zs),
    cum,
    centers: Float32Array.from(centers),
    length: cum[cum.length - 1],
  };
}

/** Yolun `s` yay uzunluğundaki noktası: out = [x, y, z, tx, tz] (teğet birim, yatay). */
export function trainPathAt(p: TrainPath, s: number, out: number[] | Float64Array): void {
  const cum = p.cum;
  const n = cum.length;
  const ss = Math.max(0, Math.min(p.length, s));
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= ss) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const f = seg > 1e-9 ? (ss - cum[lo]) / seg : 0;
  out[0] = p.xs[lo] + (p.xs[hi] - p.xs[lo]) * f;
  out[1] = p.ys[lo] + (p.ys[hi] - p.ys[lo]) * f;
  out[2] = p.zs[lo] + (p.zs[hi] - p.zs[lo]) * f;
  const dx = p.xs[hi] - p.xs[lo];
  const dz = p.zs[hi] - p.zs[lo];
  const l = Math.hypot(dx, dz) || 1;
  out[3] = dx / l;
  out[4] = dz / l;
}

/** Hız profilinin kesim başlangıç zamanları (s): ikili arama için. */
export function profileStarts(p: SpeedProfile): Float64Array {
  const out = new Float64Array(p.time.length + 1);
  for (let k = 0; k < p.time.length; k++) out[k + 1] = out[k] + p.time[k];
  return out;
}

/**
 * Profilde `t` saniye sonra alınan yolun kesimi ve kesim içi oranı (`profilePosition` ile aynı
 * sonuç; ikili aramayla). out = [kesim, oran].
 */
export function profileAt(p: SpeedProfile, starts: Float64Array, t: number, out: number[]): void {
  const m = p.len.length;
  if (m === 0) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  const tt = Math.max(0, Math.min(starts[m], t));
  let lo = 0;
  let hi = m;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= tt) lo = mid;
    else hi = mid;
  }
  const k = Math.min(lo, m - 1);
  const d = segmentDistanceAt(p.v[k], p.v[k + 1], p.vmax[k], p.accel, p.decel, p.len[k], Math.min(tt - starts[k], p.time[k]));
  out[0] = k;
  out[1] = p.len[k] > 0 ? d / p.len[k] : 1;
}
