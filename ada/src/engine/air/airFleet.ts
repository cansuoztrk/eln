import { AIRCRAFT, takeoffRollM, taxiMover, virtualDestination, type AircraftDef, type AircraftId } from "../../game/catalog/air";
import { DIR8_DX, DIR8_DZ, stepMeters, TRACK_BY_KEY } from "../../game/catalog/rail";
import type { Game } from "../../game/game";
import type { AirLoad, Flight } from "../../game/sim/AirSystem";
import { AIR } from "../../game/sim/balance";
import { landingPath, runwaySequence, type AirEnd, type AirPlanInfo } from "../../game/transport/airLines";
import { linkHeadings, runwayThreshold, taxiPath, type AirportComplex } from "../../game/transport/airports";
import type { RailNetwork } from "../../game/transport/RailNetwork";
import { SEA_LEVEL, type Building, type World } from "../../game/world/world";
import { buildTrainPath, trainPathAt, type TrainPath } from "../rail/trainPaths";
import { GAME_MINUTES_PER_SECOND } from "../vehicles/fleet";
import { AIRFIELD_LIFT, aircraftLength, pitchLift, REGIONAL_LAYOUT, STAND_LAYOUT } from "./layout";

/**
 * Uçuş hatlarının görsel uçakları (Aşama 4.6; çizimden bağımsız, saf mantık). Uçaklar simülasyonun gün
 * tarifesini (`AirSystem.day()`: gerçekleşen ayrılış, kalkış, teker koyma ve varış saatleri; pist kuyruğu
 * ve kapı beklemeleriyle) ağır çekimde yeniden oynatır: park yerinden itilir, taksi yolunda kalkış ucuna
 * gider, sıra beklenen noktada bekler, piste hizalanır, koşar, kalkar ve tırmanarak uzaklaşır; iniş
 * tersinden: yaklaşma, teker koyma, yavaşlama, pistten çıkış, taksi ve park yerine giriş. Yollar
 * simülasyonun taksi rotalarıdır (taksi yolu ağı); her uçak kendi park yerinden çizilir, süreler
 * tarifeden gelir.
 *
 * Görsel saat araçlarla aynı ağır çekimdedir (`GAME_MINUTES_PER_SECOND`; duraklatılınca durur); oyun
 * saati çok daha hızlı aktığından oynatım oyun saatine bağlı değildir: tarifenin uçuşlu bölümü döngüyle
 * oynatılır, ilk kuruluşta oyunun o anki saatinden başlar. Hattın hizmet saatleri dışında (oyun saatiyle)
 * uçaklar ana üsteki park yerlerinde durur.
 * Havada uçak, tırmanıp uzaklaşırken küçülerek kaybolur; varışta yaklaşma çizgisinde belirir. Filo hiçbir
 * şeyi kaydetmez ve simülasyonu değiştirmez.
 */

/** Oynatılan pencerenin iki ucuna eklenen pay (dk): döngü park hâlinde başlar ve biter. */
const WINDOW_PAD = 15;
/** İtme ve park yerine giriş (dk): taksi süresinin bu payı, en çok bu kadar. */
const PUSH_MAX = 1.2;
const PUSH_SHARE = 0.35;
const STAND_IN_MAX = 0.9;
const STAND_IN_SHARE = 0.3;
/** Yedek sıra noktası: taksi rotası doğrudan pistte başlıyorsa (önünde taksi yolu karesi yoksa) sıra pist başından bu kadar geride beklenir (kare). */
const HOLD_BACK = 1;
/** Sırada bekleyen uçaklar arasındaki aralık (uçak boyunun katı). */
const QUEUE_GAP = 1.2;
/** Kalkıştan sonra ve inişten önce görünen uçuş bacağı (dk; havadaki sürenin yarısını geçmez). */
const LEG_MINUTES = 1.2;
/** Uçuş bacağı: kalkışta düz tırmanış, inişte düz son yaklaşma (kare); dönüş yarıçapı (kare). */
const CLIMB_STRAIGHT = 3;
const FINAL_STRAIGHT = 10;
const TURN_RADIUS = 7;
/** En yüksek görünen irtifa (kare) ve uçağın küçülerek kaybolduğu pay (bacağın sonu ya da başı). */
const MAX_ALT = 4;
const FADE_SHARE = 0.35;
/** Harita kenarından bu kadar dışarıda uçak tamamen kaybolur (kare). */
const EDGE_MARGIN = 8;
/** Kalkışta burun kalkışı, yaklaşmada ve teker koymada burun açısı (radyan; ana tekerlek çevresinde). */
const ROTATE_PITCH = 0.12;
const APPROACH_PITCH = 0.03;
const FLARE_PITCH = 0.07;
/** Dönüşte yatış: yön değişimi (radyan/kare) × bu kat, en çok `MAX_BANK`. */
const BANK_GAIN = 3;
const MAX_BANK = 0.5;
/** Hizmet saatine girip çıkarken geçiş hızı (1/s). */
const ACTIVE_RATE = 2;

const RUNWAY = TRACK_BY_KEY.runway.id;
type P3 = [number, number, number];

/** Bir uçağın o anki görünüşü. */
export interface AirPlane {
  line: number;
  aircraft: AircraftId;
  /** Hat rengi (LINE_COLORS dizini). */
  color: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Ölçek (0–1): uzaklaşan, yaklaşan ya da hizmet saatine girip çıkan uçak küçülür. */
  fade: number;
  /** Pencere doluluğu (yolcu ÷ koltuk; bilinmiyorsa NaN). */
  fill: number;
  /** Seyir fenerleri ve iniş/taksi ışıkları (0–1). Park hâlinde sönük. */
  nav: number;
  lamps: number;
  /** Yerde mi (taksi, koşu, park); yerin yüksekliği (gölge buraya düşer). */
  ground: boolean;
  groundY: number;
  /** Uçuş numarası (park hâlinde ""). */
  flight: string;
}

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

type SegKind = "park" | "move" | "fly" | "hidden" | "spin";

interface Seg {
  t0: number;
  t1: number;
  kind: SegKind;
  /** spin: yerinde dönüş açısı (radyan; `pose.yaw`'dan başlar). */
  turn: number;
  /** park ve spin: sabit duruş. */
  pose: Pose | null;
  /** move/fly: yol ve zaman (0–1) → yay uzunluğu. */
  path: TrainPath | null;
  map: ((u: number) => number) | null;
  /** İtme: burun hareketin tersine bakar. */
  back: boolean;
  /** Koşu: 1 kalkış (sonda burun kalkar), 2 iniş (başta burun iner). */
  run: 0 | 1 | 2;
  /** Uçuş bacağı: 1 kalkış (sonda kaybolur), 2 iniş (başta belirir). */
  leg: 0 | 1 | 2;
  nav: number;
  lamps: number;
  /** Uçuşun dizini (gün tarifesinde; yoksa −1). */
  flight: number;
}

interface PlaneRun {
  home: Pose;
  segs: Seg[];
  /** Tarifede uçuşu var mı (yedek uçak hep parktadır). */
  flies: boolean;
}

interface LineRun {
  id: number;
  aircraft: AircraftId;
  color: number;
  first: number;
  last: number;
  planes: PlaneRun[];
  active: number;
}

/** Park yerinden kalkış ucuna (dünya koordinatları). */
interface DepartureGeo {
  park: Pose;
  /** İtme (park yerinden taksi yoluna; uçak geri gider). */
  push: TrainPath;
  /**
   * Taksi yolu park yerinin önünden dümdüz uzaklaşıyorsa itmeden sonra yerinde 180° dönülür (çekici
   * uçağı çevirir); değilse itme eğrisi uçağı taksi yönüne çevirir.
   */
  spin: boolean;
  /** Taksi (itmenin bitiminden sıra bekleme noktasına). */
  taxi: TrainPath;
  /** Bekleme noktasından pist başına, piste hizalanarak. */
  lineUp: TrainPath;
  /** Pist başı ve kalkış yönü (birim). */
  rx: number;
  ry: number;
  rz: number;
  dx: number;
  dz: number;
  /** Kalkış koşusu (kare). */
  roll: number;
}

/** Teker koymadan park yerine. */
interface ArrivalGeo {
  park: Pose;
  tx: number;
  ty: number;
  tz: number;
  dx: number;
  dz: number;
  /** Teker koymadan taksi hızına inilen noktaya (kare). */
  roll: number;
  /** Koşu bitiminden park yerinin önüne. */
  taxi: TrainPath;
  /** Park yerinin önünden içeri (burun önde). */
  standIn: TrainPath;
}

const smooth = (u: number): number => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Nokta dizisinden yol (yatay yay uzunluğuyla; art arda aynı noktalar atlanır). */
export function polyPath(points: readonly P3[]): TrainPath {
  const pts: P3[] = [];
  for (const p of points) {
    const q = pts[pts.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[2] - q[2]) < 1e-6) continue;
    pts.push(p);
  }
  if (pts.length === 1) pts.push([pts[0][0], pts[0][1], pts[0][2] + 1e-4]);
  const n = pts.length;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const zs = new Float32Array(n);
  const cum = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    xs[k] = pts[k][0];
    ys[k] = pts[k][1];
    zs[k] = pts[k][2];
    if (k) cum[k] = cum[k - 1] + Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
  }
  return { xs, ys, zs, cum, centers: new Float32Array(0), length: cum[n - 1] };
}

/** Kübik Bézier eğrisi (yükseklik uçlar arasında yumuşak geçer). */
function bezierPoints(p0: P3, p1: P3, p2: P3, p3: P3, n = 16): P3[] {
  const out: P3[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const a = (1 - t) ** 3;
    const b = 3 * (1 - t) ** 2 * t;
    const c = 3 * (1 - t) * t * t;
    const d = t ** 3;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], p0[1] + (p3[1] - p0[1]) * smooth(t), a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]]);
  }
  return out;
}

/** `a`'dan `h0` yönünde çıkıp `b`'ye `h1` yönünde varan eğri. */
function curveBetween(a: P3, h0: [number, number], b: P3, h1: [number, number], k = 0.45): TrainPath {
  const d = Math.max(0.25, Math.hypot(b[0] - a[0], b[2] - a[2]) * k);
  return polyPath(bezierPoints(a, [a[0] + h0[0] * d, a[1], a[2] + h0[1] * d], [b[0] - h1[0] * d, b[1], b[2] - h1[1] * d], b));
}

/** Köşeleri yuvarlatılmış kırık çizgi. */
function roundedPath(pts: readonly P3[], r: number): TrainPath {
  const out: P3[] = [pts[0]];
  for (let k = 1; k + 1 < pts.length; k++) {
    const a = pts[k - 1];
    const p = pts[k];
    const b = pts[k + 1];
    const la = Math.hypot(p[0] - a[0], p[2] - a[2]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[2] - p[2]) || 1;
    const ra = Math.min(r, la / 2);
    const rb = Math.min(r, lb / 2);
    const s: P3 = [p[0] + ((a[0] - p[0]) * ra) / la, p[1], p[2] + ((a[2] - p[2]) * ra) / la];
    const e: P3 = [p[0] + ((b[0] - p[0]) * rb) / lb, p[1], p[2] + ((b[2] - p[2]) * rb) / lb];
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      const u = 1 - t;
      out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], p[1], u * u * s[2] + 2 * u * t * p[2] + t * t * e[2]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return polyPath(out);
}

/**
 * Uçuş yolu noktaları: (x0, z0)'dan `h` yönünde başlar, `straight` kare düz gider, sonra en çok
 * 1/`TURN_RADIUS` eğrilikle `t` yönüne döner. `len` kare; yükseklik y0 + alt(s).
 */
function flightPoints(x0: number, y0: number, z0: number, hx: number, hz: number, tx: number, tz: number, straight: number, len: number, alt: (s: number) => number): P3[] {
  const n = Math.max(2, Math.ceil(len / 0.5));
  const step = len / n;
  let th = Math.atan2(hx, hz);
  const target = Math.atan2(tx, tz);
  let x = x0;
  let z = z0;
  const pts: P3[] = [[x0, y0 + alt(0), z0]];
  for (let k = 1; k <= n; k++) {
    const s = k * step;
    if (s > straight) {
      const d = wrapAngle(target - th);
      const max = step / TURN_RADIUS;
      th += Math.max(-max, Math.min(max, d));
    }
    x += Math.sin(th) * step;
    z += Math.cos(th) * step;
    pts.push([x, y0 + alt(s), z]);
  }
  return pts;
}

/** Düzgün ivmeli hareket: hız v0'dan v1'e (kare/dk), süre T (dk). Zaman (0–1) → yol. */
function accelMap(v0: number, v1: number, T: number): (u: number) => number {
  return (u) => {
    const t = Math.min(1, Math.max(0, u)) * T;
    return v0 * t + 0.5 * ((v1 - v0) / Math.max(1e-9, T)) * t * t;
  };
}

/** Durup kalkan hareket: sürenin beşte birinde hızlanır, beşte birinde yavaşlar. */
function easeMap(len: number): (u: number) => number {
  const r = 0.2;
  const v = 1 / (1 - r);
  return (u) => {
    const t = Math.min(1, Math.max(0, u));
    if (t < r) return len * ((v * t * t) / (2 * r));
    if (t > 1 - r) return len * (1 - (v * (1 - t) * (1 - t)) / (2 * r));
    return len * v * (t - r / 2);
  };
}

/** Yolun [s0, s1] bölümünün noktaları (yay uzunluğu). */
function pathPoints(p: TrainPath, s0: number, s1: number): P3[] {
  const pts: P3[] = [];
  const q = [0, 0, 0, 0, 0];
  trainPathAt(p, s0, q);
  pts.push([q[0], q[1], q[2]]);
  for (let k = 0; k < p.cum.length; k++) if (p.cum[k] > s0 && p.cum[k] < s1) pts.push([p.xs[k], p.ys[k], p.zs[k]]);
  trainPathAt(p, s1, q);
  pts.push([q[0], q[1], q[2]]);
  return pts;
}

/** Yolun bir bölümü: [s0, s1] (yay uzunluğu) ayrı bir yol olarak. */
function subPath(p: TrainPath, s0: number, s1: number): TrainPath {
  return polyPath(pathPoints(p, s0, s1));
}

/** Park yerine girerken ve itmede dönüşün taksi yolu boyunca payı (kare): dönüş park yerinin ortasının bu kadar önünde başlar. */
const TURN_LEAD = 0.45;
/** Pist başında 180° dönüş: dönüş yarıçapı ve dönüşün pist başı karesinin ortasından geriye kayması (kare). */
const UTURN_RADIUS = 0.2;
const UTURN_BACK = 0.1;
/** Kalkış koşusu pist başı karesinin ortasından bu kadar ileride başlar (dönüşten ya da yandan girişten sonra). */
const ROLL_START = 0.5;

/**
 * Bekleme noktasından kalkış koşusunun başına: kalan taksi yolu (gerekirse pistte geri gidiş) ve piste
 * hizalanma. Taksi yolu pistin ucuna değil yanına bağlıysa uçak pistte ters yönde pist başına gider ve uçta
 * 180° döner; yandan girişte pist ekseninde kalkış yönüne döner. Dönüş: yol ve koşunun başladığı nokta.
 */
function lineUpPath(path: TrainPath, sHold: number, s1: number, d: [number, number]): { path: TrainPath; start: P3 } {
  const q = [0, 0, 0, 0, 0];
  trainPathAt(path, s1, q);
  const thr: P3 = [q[0], q[1], q[2]];
  const dot = q[3] * d[0] + q[4] * d[1];
  // Pist ekseni boyunca u, ona dik (sola) v.
  const at = (u: number, v: number): P3 => [thr[0] + d[0] * u - d[1] * v, thr[1], thr[2] + d[1] * u + d[0] * v];
  if (dot > 0.7) {
    // Pist başına kalkış yönünde gelindi: dönüş yok.
    return { path: polyPath(pathPoints(path, sHold, s1)), start: thr };
  }
  const start = at(ROLL_START, 0);
  const k = 0.45;
  if (dot < -0.3) {
    const pts = pathPoints(path, sHold, Math.max(sHold, s1 - ROLL_START));
    const e = pts[pts.length - 1];
    const a = at(-UTURN_BACK, -UTURN_RADIUS);
    const ka = Math.hypot(a[0] - e[0], a[2] - e[2]) * k;
    pts.push(...bezierPoints(e, [e[0] - d[0] * ka, e[1], e[2] - d[1] * ka], [a[0] + d[0] * ka, a[1], a[2] + d[1] * ka], a).slice(1));
    for (let j = 1; j <= 12; j++) {
      const phi = (j / 12) * Math.PI;
      pts.push(at(-UTURN_BACK - UTURN_RADIUS * Math.sin(phi), -UTURN_RADIUS * Math.cos(phi)));
    }
    const b = pts[pts.length - 1];
    const kb = Math.hypot(start[0] - b[0], start[2] - b[2]) * k;
    pts.push(...bezierPoints(b, [b[0] + d[0] * kb, b[1], b[2] + d[1] * kb], [start[0] - d[0] * kb, start[1], start[2] - d[1] * kb], start).slice(1));
    return { path: polyPath(pts), start };
  }
  // Yandan giriş: pist başı karesine girerken kalkış yönüne dönülür.
  const sEnd = Math.max(sHold, s1 - 0.6);
  const pts = pathPoints(path, sHold, sEnd);
  trainPathAt(path, sEnd, q);
  const e = pts[pts.length - 1];
  const ke = Math.max(0.25, Math.hypot(start[0] - e[0], start[2] - e[2]) * k);
  pts.push(...bezierPoints(e, [e[0] + q[3] * ke, e[1], e[2] + q[4] * ke], [start[0] - d[0] * ke, start[1], start[2] - d[1] * ke], start).slice(1));
  return { path: polyPath(pts), start };
}

/** 8 yönün birim vektörü. */
function unitDir(d: number): [number, number] {
  const l = Math.hypot(DIR8_DX[d], DIR8_DZ[d]);
  return [DIR8_DX[d] / l, DIR8_DZ[d] / l];
}

const FRONT: readonly [number, number][] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

/**
 * Havalimanlarının yerdeki yolları: park yeri, itme, taksi, bekleme, hizalanma, koşu ve inişten sonra
 * park yerine dönüş. Havalimanı, park yeri ve uçak türü başına bir kez kurulur.
 */
class AirfieldPaths {
  private readonly deps = new Map<string, DepartureGeo | null>();
  private readonly arrs = new Map<string, ArrivalGeo | null>();
  private readonly q = [0, 0, 0, 0, 0];

  constructor(
    private readonly world: World,
    private readonly rail: RailNetwork,
    private readonly complexes: ReadonlyMap<number, AirportComplex>,
  ) {}

  private readonly height = (i: number, x: number, z: number): number =>
    this.world.surfaceHeight(x, z) + (this.world.track[i] === RUNWAY ? AIRFIELD_LIFT.runway : AIRFIELD_LIFT.taxi);

  /** Hazır havalimanının yerel noktası → dünya (yapının dönüşüyle). */
  private local(b: Building, lx: number, lz: number): P3 {
    const c = [1, 0, -1, 0][b.rot];
    const s = [0, 1, 0, -1][b.rot];
    return [b.x + b.w / 2 + lx * c + lz * s, b.baseHeight + REGIONAL_LAYOUT.ground, b.z + b.d / 2 - lx * s + lz * c];
  }

  private localDir(b: Building, dx: number, dz: number): [number, number] {
    const c = [1, 0, -1, 0][b.rot];
    const s = [0, 1, 0, -1][b.rot];
    return [dx * c + dz * s, -dx * s + dz * c];
  }

  /** Park yerindeki duruş: modülerde burun duruş çubuğunda (arka kenara dönük), hazırda kapıda. */
  park(complex: number, stand: number, a: AircraftId): Pose | null {
    const cx = this.complexes.get(complex);
    if (!cx) return null;
    const L = aircraftLength(a);
    if (cx.regional) {
      const b = this.world.buildings.get(cx.id);
      const gx = REGIONAL_LAYOUT.gates[stand];
      if (!b || gx === undefined) return null;
      const p = this.local(b, gx, REGIONAL_LAYOUT.gateNoseZ - L / 2);
      const [dx, dz] = this.localDir(b, 0, 1);
      return { x: p[0], y: p[1], z: p[2], yaw: Math.atan2(dx, dz) };
    }
    const b = this.world.buildings.get(stand);
    if (!b) return null;
    const [fx, fz] = FRONT[b.rot];
    const off = L / 2 - STAND_LAYOUT.stopBar;
    return { x: b.x + b.w / 2 + fx * off, y: b.baseHeight + STAND_LAYOUT.surface, z: b.z + b.d / 2 + fz * off, yaw: Math.atan2(-fx, -fz) };
  }

  departure(end: AirEnd, stand: number, a: AircraftDef): DepartureGeo | null {
    const key = `${end.complex}|${stand}|${a.id}`;
    if (!this.deps.has(key)) this.deps.set(key, this.buildDeparture(end, stand, a));
    return this.deps.get(key)!;
  }

  arrival(end: AirEnd, stand: number, a: AircraftDef): ArrivalGeo | null {
    const key = `${end.complex}|${stand}|${a.id}`;
    if (!this.arrs.has(key)) this.arrs.set(key, this.buildArrival(end, stand, a));
    return this.arrs.get(key)!;
  }

  private buildDeparture(end: AirEnd, stand: number, a: AircraftDef): DepartureGeo | null {
    const park = this.park(end.complex, stand, a.id);
    const cx = this.complexes.get(end.complex);
    if (!park || !cx) return null;
    const roll = takeoffRollM(a) / 100;
    if (cx.regional) return this.regionalDeparture(cx, stand, park, a, roll);
    const st = cx.stands.find((s) => s.id === stand);
    const r = end.runway;
    if (!st || !r) return null;
    const th = runwayThreshold(r, end.reverse);
    const tp = taxiPath(this.world, this.rail, taxiMover(a), st.entry, linkHeadings(this.world, st.entry), th.tile);
    if (!tp || tp.states.length < 2) return null;
    const path = buildTrainPath(this.world, 0, tp.states, this.height, 1);
    if (!path) return null;
    const q = this.q;
    const c = path.centers;
    const s0 = c[0];
    const s1 = c[c.length - 1];
    trainPathAt(path, s0, q);
    const entry: P3 = [q[0], q[1], q[2]];
    const h0: [number, number] = [q[3], q[4]];
    // İtme: park yerinden kuyruk önde taksi yoluna. Uçak, park yerinin ortası hizasını dönüş payı kadar
    // geçince taksi yönüne dönmüş olarak durur (yol, giriş karesinin gerisindeki düz uzantıyı kullanabilir);
    // taksi yolu park yerinden dümdüz uzaklaşıyorsa geri itilir ve yerinde döndürülür.
    const sb = this.world.buildings.get(stand)!;
    const [fx, fz] = FRONT[sb.rot];
    const spin = h0[0] * fx + h0[1] * fz > 0.7;
    let sB = s0;
    let push: TrainPath;
    if (spin) {
      push = curveBetween([park.x, park.y, park.z], [fx, fz], entry, [fx, fz]);
    } else {
      const along = (sb.x + sb.w / 2 - entry[0]) * h0[0] + (sb.z + sb.d / 2 - entry[2]) * h0[1];
      sB = Math.max(0, s0 + along - TURN_LEAD);
      trainPathAt(path, sB, q);
      push = curveBetween([park.x, park.y, park.z], [fx, fz], [q[0], q[1], q[2]], [-q[3], -q[4]]);
    }
    // Sıra bekleme noktası: piste girmeden önceki son taksi yolu karesi; pist yolun başındaysa pist
    // başından biraz geride.
    const k = tp.states.findIndex((st) => this.world.track[st >> 3] === RUNWAY);
    const sHold = Math.max(sB, k > 0 ? c[k - 1] : s1 - s0 > HOLD_BACK + 0.5 ? s1 - HOLD_BACK : s0 + (s1 - s0) * 0.4);
    const [dx, dz] = unitDir(th.dir);
    const line = lineUpPath(path, sHold, s1, [dx, dz]);
    return {
      park,
      push,
      spin,
      taxi: subPath(path, sB, sHold),
      lineUp: line.path,
      rx: line.start[0],
      ry: line.start[1],
      rz: line.start[2],
      dx,
      dz,
      roll,
    };
  }

  private buildArrival(end: AirEnd, stand: number, a: AircraftDef): ArrivalGeo | null {
    const park = this.park(end.complex, stand, a.id);
    const cx = this.complexes.get(end.complex);
    if (!park || !cx) return null;
    if (cx.regional) return this.regionalArrival(cx, stand, park, a);
    const st = cx.stands.find((s) => s.id === stand);
    const r = end.runway;
    if (!st || !r) return null;
    const seq = runwaySequence(r, end.reverse);
    const dir = runwayThreshold(r, end.reverse).dir;
    const step = stepMeters(dir);
    const exit = Math.min(seq.length - 1, Math.ceil(takeoffRollM(a) / step - 1e-9));
    const lp = landingPath(this.world, this.rail, a, st, r, end.reverse);
    if (!lp || lp.states.length < 2) return null;
    const path = buildTrainPath(this.world, 0, lp.states, this.height, 1);
    if (!path) return null;
    const q = this.q;
    const c = path.centers;
    const W = this.world.width;
    const t0 = seq[0];
    const tx = (t0 % W) + 0.5;
    const tz = Math.floor(t0 / W) + 0.5;
    const ty = this.height(t0, tx, tz);
    const [dx, dz] = unitDir(dir);
    // Park yerine dönüş, park yerinin ortası hizasından dönüş payı kadar önce başlar (gerekirse giriş
    // karesinin ötesindeki düz uzantıda); taksi yolu park yerine dümdüz geliyorsa girişten düz girilir.
    const sEnd = c[c.length - 1];
    trainPathAt(path, sEnd, q);
    const sb = this.world.buildings.get(stand)!;
    const [fx, fz] = FRONT[sb.rot];
    const into = -(q[3] * fx + q[4] * fz) > 0.7;
    const along = into ? 0 : (sb.x + sb.w / 2 - q[0]) * q[3] + (sb.z + sb.d / 2 - q[2]) * q[4] - TURN_LEAD;
    const sA = Math.min(path.length, Math.max(c[0], sEnd + along));
    trainPathAt(path, sA, q);
    return {
      park,
      tx,
      ty,
      tz,
      dx,
      dz,
      roll: (exit * step) / 100,
      taxi: subPath(path, c[0], sA),
      standIn: curveBetween([q[0], q[1], q[2]], [q[3], q[4]], [park.x, park.y, park.z], [Math.sin(park.yaw), Math.cos(park.yaw)]),
    };
  }

  /** Hazır havalimanı: kapıdan itme, taksi yolu boyunca batıya, bağlantıdan pist başına; kalkış +x. */
  private regionalDeparture(cx: AirportComplex, slot: number, park: Pose, a: AircraftDef, roll: number): DepartureGeo | null {
    const b = this.world.buildings.get(cx.id);
    const R = REGIONAL_LAYOUT;
    const gx = R.gates[slot];
    if (!b || gx === undefined) return null;
    const L = aircraftLength(a.id);
    const gz = R.gateNoseZ - L / 2;
    const tz = R.taxiZ;
    const holdZ = (R.taxiZ + R.runwayZ + R.runwayHalf) / 2 - 0.1;
    const pushEnd = this.local(b, gx + 0.45, tz);
    const pushDir = this.localDir(b, 1, 0);
    const push = curveBetween(this.local(b, gx, gz), this.localDir(b, 0, -1), pushEnd, pushDir);
    const taxi = roundedPath([pushEnd, this.local(b, R.lineUpX, tz), this.local(b, R.lineUpX, holdZ)], 0.25);
    const thr = this.local(b, R.lineUpX + 0.35, R.runwayZ);
    const [dx, dz] = this.localDir(b, 1, 0);
    return {
      park,
      push,
      spin: false,
      taxi,
      lineUp: curveBetween(this.local(b, R.lineUpX, holdZ), this.localDir(b, 0, -1), thr, [dx, dz], 0.5),
      rx: thr[0],
      ry: thr[1],
      rz: thr[2],
      dx,
      dz,
      roll,
    };
  }

  private regionalArrival(cx: AirportComplex, slot: number, park: Pose, a: AircraftDef): ArrivalGeo | null {
    const b = this.world.buildings.get(cx.id);
    const R = REGIONAL_LAYOUT;
    const gx = R.gates[slot];
    if (!b || gx === undefined) return null;
    const L = aircraftLength(a.id);
    const roll = takeoffRollM(a) / 100;
    const td = this.local(b, R.touchdownX, R.runwayZ);
    const [dx, dz] = this.localDir(b, 1, 0);
    const rollEnd = Math.min(R.exitX - 0.6, R.touchdownX + roll);
    const before = this.local(b, gx + 0.6, R.taxiZ);
    const taxi = roundedPath([this.local(b, rollEnd, R.runwayZ), this.local(b, R.exitX, R.runwayZ), this.local(b, R.exitX, R.taxiZ), before], 0.3);
    return {
      park,
      tx: td[0],
      ty: td[1],
      tz: td[2],
      dx,
      dz,
      roll: rollEnd - R.touchdownX,
      taxi,
      standIn: curveBetween(before, this.localDir(b, -1, 0), this.local(b, gx, R.gateNoseZ - L / 2), this.localDir(b, 0, 1)),
    };
  }

}

function makeSeg(t0: number, t1: number, kind: SegKind, extra: Partial<Seg>): Seg {
  return { t0, t1, kind, turn: 0, pose: null, path: null, map: null, back: false, run: 0, leg: 0, nav: 0, lamps: 0, flight: -1, ...extra };
}

function samePose(a: Pose | null, b: Pose): boolean {
  return !!a && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6 && Math.abs(wrapAngle(a.yaw - b.yaw)) < 1e-6;
}

/** Saatte km → kare/dk. */
const tilesPerMinute = (kmh: number): number => kmh / 6;

/** Kalkıştan sonra tırmanış ve inişte süzülüş yüksekliği (kare; yol boyunca, kalkıştan ya da teker koymadan). */
const climbAlt = (s: number): number => Math.min(MAX_ALT, 0.07 * s + 0.0009 * s * s);
const glideAlt = (s: number): number => Math.min(MAX_ALT, 0.06 * s);

export class AirFleet {
  readonly planes: AirPlane[] = [];
  private readonly pool: AirPlane[] = [];
  /** Görsel saat (1× hızda saniye; duraklatılmışken durur). */
  vt = 0;
  private lines: LineRun[] = [];
  private flights: Flight[] = [];
  private world: World | null = null;
  private key = "";
  /** Oynatılan pencere (oyun dakikası) ve döngünün başlangıç kayması. */
  private w0 = 0;
  private w1 = 0;
  private offset = 0;
  private synced = false;
  private readonly fill = new Map<string, number>();
  private fillFrom: AirLoad | null = null;
  private readonly p = [0, 0, 0, 0, 0];
  private readonly q = [0, 0, 0, 0, 0];

  clear(): void {
    this.pool.push(...this.planes);
    this.planes.length = 0;
    this.lines = [];
    this.flights = [];
    this.key = "";
    this.synced = false;
  }

  /** Oynatılan tarifenin şu anki dakikası. */
  get minute(): number {
    const L = this.w1 - this.w0;
    if (!(L > 0)) return this.w0;
    const t = this.vt * GAME_MINUTES_PER_SECOND + this.offset;
    return this.w0 + (((t % L) + L) % L);
  }

  /** Oynatılan pencere (oyun dakikası; uçuş yoksa [0, 0]). */
  get window(): [number, number] {
    return [this.w0, this.w1];
  }

  /** Görünen uçakları günceller. `dtv`: görsel saniye (oyun hızıyla çarpılmış), `dt`: gerçek saniye. */
  update(game: Game, dtv: number, dt: number, load: AirLoad | null): void {
    this.vt += Math.max(0, dtv);
    this.ensure(game);
    this.updateFill(load);
    const hour = Math.floor(game.sim.time.minutes / 60) % 24;
    this.place(this.minute, hour, dt);
  }

  /** Tarifenin `m` dakikasındaki görünüş, oyun saati `hour` iken (geçişler beklenmeden). Testler için. */
  sample(game: Game, m: number, hour: number, load: AirLoad | null = null): AirPlane[] {
    this.ensure(game);
    this.updateFill(load);
    this.place(m, hour, 1e6);
    return this.planes;
  }

  /**
   * Oynatımı tarifenin `m` dakikasına taşır; oynatım oradan kendi saatiyle sürer. Yalnızca test kancası
   * içindir (kalkışı ve inişi saatlerce ağır çekim beklemeden izlemek için); simülasyona ve tarifeye
   * dokunmaz. Uçuş yoksa ya da `m` oynatılan pencerenin dışındaysa hiçbir şey yapmaz (false).
   */
  seek(game: Game, m: number): boolean {
    this.ensure(game);
    const L = this.w1 - this.w0;
    if (!(L > 0) || !(m >= this.w0 && m < this.w1)) return false;
    const off = m - this.w0 - this.vt * GAME_MINUTES_PER_SECOND;
    this.offset = ((off % L) + L) % L;
    this.synced = true;
    return true;
  }

  private ensure(game: Game): void {
    const sim = game.sim;
    const key = `${sim.transit.version}|${sim.transport.rail.version}|${game.revision}`;
    if (key === this.key) return;
    this.key = key;
    this.build(game);
  }

  private updateFill(load: AirLoad | null): void {
    if (load === this.fillFrom) return;
    this.fillFrom = load;
    this.fill.clear();
    if (!load) return;
    for (const f of load.flights) if (f.seats > 0) this.fill.set(f.no, f.pax / f.seats);
  }

  private build(game: Game): void {
    const sim = game.sim;
    const world = game.world;
    this.world = world;
    const day = sim.air.day();
    const complexes = new Map(sim.transport.airports().map((c) => [c.id, c] as [number, AirportComplex]));
    const geo = new AirfieldPaths(world, sim.transport.rail, complexes);
    this.flights = day.flights;
    // Uçak başına uçuşlar (zincir sırasıyla) ve karşı uçtaki park yerlerinden ayrılışlar (hat → park yeri → [ayrılış, itme bitişi]).
    const byPlane = new Map<string, number[]>();
    const leaves = new Map<string, [number, number][]>();
    day.flights.forEach((f, i) => {
      const k = `${f.line}|${f.plane}`;
      const list = byPlane.get(k);
      if (list) list.push(i);
      else byPlane.set(k, [i]);
      const away = day.plans.get(f.line)?.air?.away;
      if (!f.out && f.fromStand >= 0 && away) {
        const lk = `${f.line}|${f.fromStand}`;
        const l = leaves.get(lk) ?? [];
        l.push([f.dep, f.dep + Math.min(PUSH_MAX, PUSH_SHARE * away.taxiOutMinutes)]);
        leaves.set(lk, l);
      }
    });
    // Pist kuyruğu: aynı pist başından kalkmak için sırada bekleyen uçaklar bekleme noktasının gerisine
    // dizilir (uçuş → bekleme noktasına vardığında önünde hâlâ bekleyen uçak sayısı).
    const ahead = new Map<number, number>();
    const queues = new Map<string, number[]>();
    day.flights.forEach((f, i) => {
      const air = day.plans.get(f.line)?.air;
      const end = air ? (f.out ? air.home : air.away) : null;
      if (!end || f.fromStand < 0) return;
      const k = `${end.complex}|${end.runway ? runwayThreshold(end.runway, end.reverse).tile : -1}`;
      const l = queues.get(k);
      if (l) l.push(i);
      else queues.set(k, [i]);
    });
    for (const list of queues.values()) {
      list.sort((x, y) => day.flights[x].takeoff - day.flights[y].takeoff || x - y);
      for (let k = 1; k < list.length; k++) {
        const f = day.flights[list[k]];
        const air = day.plans.get(f.line)!.air!;
        const atHold = f.dep + (f.out ? air.home : air.away!).taxiOutMinutes;
        let n = 0;
        for (let j = k - 1; j >= 0 && day.flights[list[j]].takeoff - AIR.lineUpMinutes > atHold; j--) n++;
        if (n) ahead.set(list[k], n);
      }
    }
    const prev = new Map(this.lines.map((r) => [r.id, r.active]));
    const lines: LineRun[] = [];
    for (const plan of [...day.plans.values()].sort((a, b) => a.line.id - b.line.id)) {
      const air = plan.air;
      if (!air) continue;
      const a = AIRCRAFT[air.aircraft];
      const planes: PlaneRun[] = [];
      for (let j = 0; j < air.stands.length; j++) {
        const home = geo.park(air.home.complex, air.stands[j], a.id);
        if (!home) continue;
        const list = byPlane.get(`${plan.line.id}|${j}`) ?? [];
        planes.push({ home, flies: list.length > 0, segs: this.timeline(geo, plan.line.id, air, a, list, home, leaves, ahead) });
      }
      lines.push({ id: plan.line.id, aircraft: a.id, color: plan.line.color, first: plan.line.firstHour, last: plan.line.lastHour, planes, active: prev.get(plan.line.id) ?? 0 });
    }
    this.lines = lines;
    let w0 = Infinity;
    let w1 = -Infinity;
    for (const f of day.flights) {
      w0 = Math.min(w0, f.dep);
      w1 = Math.max(w1, f.arr);
    }
    if (!Number.isFinite(w0)) {
      this.w0 = this.w1 = 0;
      this.synced = false;
      return;
    }
    this.w0 = w0 - WINDOW_PAD;
    this.w1 = w1 + WINDOW_PAD;
    if (!this.synced) {
      // İlk kuruluşta oynatım oyunun o anki saatinden başlar (uçuşlu pencerenin içindeyse); sonra kendi
      // ağır çekim saatiyle sürer, ağ değişse de kaymaz.
      this.synced = true;
      const L = this.w1 - this.w0;
      let now = sim.time.minutes % 1440;
      if (now < this.w0 && now + 1440 <= this.w1) now += 1440;
      const target = Math.min(this.w1, Math.max(this.w0, now));
      const off = target - this.w0 - this.vt * GAME_MINUTES_PER_SECOND;
      this.offset = ((off % L) + L) % L;
    }
  }

  /**
   * Bir uçağın günü: ana üste park; her uçuşta kalkış (itme, taksi, sıra bekleme, hizalanma, koşu,
   * tırmanış) ve varış (yaklaşma, koşu, taksi, kapı bekleme, park yerine giriş); varış yerinde park, harita
   * dışındaki varışta görünmez. Kesimler zaman sırasıyla ve boşluksuzdur.
   */
  private timeline(geo: AirfieldPaths, line: number, air: AirPlanInfo, a: AircraftDef, list: number[], home: Pose, leaves: Map<string, [number, number][]>, ahead: Map<number, number>): Seg[] {
    const segs: Seg[] = [];
    let restKind: SegKind = "park";
    let restPose: Pose | null = home;
    let restStart = -Infinity;
    const flush = (until: number) => {
      if (until > restStart) segs.push(makeSeg(restStart, until, restKind, { pose: restPose }));
      restStart = Math.max(restStart, until);
    };
    const vRot = tilesPerMinute(a.rotateKmh);
    const vTaxi = tilesPerMinute(a.taxiKmh);
    const roll = air.rollMinutes;
    const legMin = Math.min(LEG_MINUTES, air.airMinutes / 2);
    const p = this.p;
    const toward = (fx: number, fz: number, tx: number, tz: number): [number, number] => {
      const l = Math.hypot(tx - fx, tz - fz) || 1;
      return [(tx - fx) / l, (tz - fz) / l];
    };
    for (const i of list) {
      const f = this.flights[i];
      const depEnd = f.out ? air.home : air.away;
      const arrEnd = f.out ? air.away : air.home;
      const dep = depEnd && f.fromStand >= 0 ? geo.departure(depEnd, f.fromStand, a) : null;
      const arr = arrEnd && f.toStand >= 0 ? geo.arrival(arrEnd, f.toStand, a) : null;
      const dest = virtualDestination(f.virtual);
      // Uçuş yönü: harita dışındaki varışın pusula yönü (0 kuzey, −z), ya da öbür havalimanı.
      const bearing: [number, number] | null = dest ? [Math.sin((dest.bearing * Math.PI) / 180), -Math.cos((dest.bearing * Math.PI) / 180)] : null;
      const liftX = dep ? dep.rx + dep.dx * dep.roll : 0;
      const liftZ = dep ? dep.rz + dep.dz * dep.roll : 0;

      if (dep && depEnd) {
        const taxiOut = depEnd.taxiOutMinutes;
        const push = Math.min(PUSH_MAX, PUSH_SHARE * taxiOut);
        const t0 = f.dep;
        // Sırada önünde bekleyen uçak varsa bekleme noktasının o kadar uçak boyu gerisinde durulur.
        let taxi = dep.taxi;
        let lineUp = dep.lineUp;
        const q = ahead.get(i) ?? 0;
        if (q > 0) {
          const sQ = Math.max(0, taxi.length - q * (aircraftLength(a.id) * QUEUE_GAP + 0.1));
          taxi = subPath(dep.taxi, 0, sQ);
          lineUp = polyPath([...pathPoints(dep.taxi, sQ, dep.taxi.length), ...pathPoints(dep.lineUp, 0, dep.lineUp.length)]);
        }
        // Hizalanma pistteki geri gidişi de kapsar (tarifenin taksi süresinden pay alır): pist boşalana
        // kadar uçak pistin dışında bekler.
        const lineDur = Math.max(AIR.lineUpMinutes, lineUp.length / vTaxi);
        const lineStart = Math.max(t0 + push, f.takeoff - lineDur);
        const taxiEnd = Math.min(t0 + taxiOut, lineStart);
        flush(t0);
        if (dep.spin) {
          // Geri itme, sonra çekici uçağı yerinde taksi yönüne çevirir.
          const tm = t0 + push * 0.55;
          segs.push(makeSeg(t0, tm, "move", { path: dep.push, map: easeMap(dep.push.length), back: true, nav: 1, flight: i }));
          trainPathAt(dep.push, dep.push.length, p);
          const yaw = Math.atan2(p[3], p[4]) + Math.PI;
          segs.push(makeSeg(tm, t0 + push, "spin", { pose: { x: p[0], y: p[1], z: p[2], yaw }, turn: Math.PI, nav: 1, flight: i }));
        } else {
          segs.push(makeSeg(t0, t0 + push, "move", { path: dep.push, map: easeMap(dep.push.length), back: true, nav: 1, flight: i }));
        }
        segs.push(makeSeg(t0 + push, taxiEnd, "move", { path: taxi, map: easeMap(taxi.length), nav: 1, lamps: 0.6, flight: i }));
        trainPathAt(taxi, taxi.length, p);
        segs.push(makeSeg(taxiEnd, lineStart, "park", { pose: { x: p[0], y: p[1], z: p[2], yaw: Math.atan2(p[3], p[4]) }, nav: 1, lamps: 0.6, flight: i }));
        segs.push(makeSeg(lineStart, f.takeoff, "move", { path: lineUp, map: easeMap(lineUp.length), nav: 1, lamps: 1, flight: i }));
        const runway = polyPath([
          [dep.rx, dep.ry, dep.rz],
          [liftX, dep.ry, liftZ],
        ]);
        segs.push(makeSeg(f.takeoff, f.takeoff + roll, "move", { path: runway, map: accelMap(0, (2 * dep.roll) / Math.max(1e-6, roll), roll), run: 1, nav: 1, lamps: 1, flight: i }));
        // Tırmanış: kalkış yönünde düz, sonra varışa doğru döner; hızlanır, küçülerek kaybolur.
        let [tx, tz] = bearing ?? [dep.dx, dep.dz];
        if (!bearing && arr) [tx, tz] = toward(liftX, liftZ, arr.tx, arr.tz);
        const v1 = vRot * 1.4;
        const len = legMin * (vRot + v1) * 0.5;
        const path = polyPath(flightPoints(liftX, dep.ry, liftZ, dep.dx, dep.dz, tx, tz, CLIMB_STRAIGHT, len, climbAlt));
        const t1 = f.takeoff + roll;
        segs.push(makeSeg(t1, t1 + legMin, "fly", { path, map: accelMap(vRot, v1, legMin), leg: 1, nav: 1, lamps: 1, flight: i }));
        restKind = "hidden";
        restPose = null;
        restStart = t1 + legMin;
      } else if (restKind !== "hidden") {
        // Kalkışı çizilemeyen uçuş (harita dışından gelen ya da yolu bulunamayan): uçak görünmez.
        flush(f.dep);
        restKind = "hidden";
        restPose = null;
      }

      if (arr && arrEnd) {
        // Yaklaşma: son yaklaşma çizgisinde belirir, alçalarak pist başına iner.
        const vTd = Math.max(vTaxi, (2 * arr.roll) / Math.max(1e-6, roll) - vTaxi);
        let [ox, oz] = bearing ?? [-arr.dx, -arr.dz];
        if (!bearing && dep) [ox, oz] = toward(arr.tx, arr.tz, liftX, liftZ);
        const v0 = vTd * 1.3;
        const len = legMin * (v0 + vTd) * 0.5;
        const pts = flightPoints(arr.tx, arr.ty, arr.tz, -arr.dx, -arr.dz, ox, oz, FINAL_STRAIGHT, len, glideAlt).reverse();
        const t0 = f.landing - legMin;
        flush(t0);
        segs.push(makeSeg(t0, f.landing, "fly", { path: polyPath(pts), map: accelMap(v0, vTd, legMin), leg: 2, nav: 1, lamps: 1, flight: i }));
        const runway = polyPath([
          [arr.tx, arr.ty, arr.tz],
          [arr.tx + arr.dx * arr.roll, arr.ty, arr.tz + arr.dz * arr.roll],
        ]);
        segs.push(makeSeg(f.landing, f.landing + roll, "move", { path: runway, map: accelMap(vTd, vTaxi, roll), run: 2, nav: 1, lamps: 1, flight: i }));
        const taxiIn = arrEnd.taxiInMinutes;
        const standIn = Math.min(STAND_IN_MAX, STAND_IN_SHARE * taxiIn);
        const taxiStart = f.landing + roll;
        const taxiStop = Math.max(taxiStart, f.landing + roll + taxiIn - standIn);
        segs.push(makeSeg(taxiStart, taxiStop, "move", { path: arr.taxi, map: easeMap(arr.taxi.length), nav: 1, lamps: 0.6, flight: i }));
        // Kapı beklemesi: park yerindeki önceki uçak itilip çıkana kadar önünde beklenir.
        let inStart = Math.max(taxiStop, f.arr - standIn);
        for (const [d, done] of leaves.get(`${line}|${f.toStand}`) ?? []) if (f.out && d <= f.arr + 1e-9) inStart = Math.max(inStart, done);
        trainPathAt(arr.taxi, arr.taxi.length, p);
        segs.push(makeSeg(taxiStop, inStart, "park", { pose: { x: p[0], y: p[1], z: p[2], yaw: Math.atan2(p[3], p[4]) }, nav: 1, lamps: 0.3, flight: i }));
        segs.push(makeSeg(inStart, inStart + standIn, "move", { path: arr.standIn, map: easeMap(arr.standIn.length), nav: 1, lamps: 0.3, flight: i }));
        restKind = "park";
        restPose = arr.park;
        restStart = inStart + standIn;
      }
    }
    segs.push(makeSeg(restStart, Infinity, restKind, { pose: restPose }));
    // Güvenlik: sıralı ve örtüşmesiz (tarifenin saatleri zaten sıralıdır).
    for (let k = 1; k < segs.length; k++) {
      if (segs[k].t0 < segs[k - 1].t1) segs[k].t0 = segs[k - 1].t1;
      if (segs[k].t1 < segs[k].t0) segs[k].t1 = segs[k].t0;
    }
    return segs;
  }

  private place(m: number, hour: number, dt: number): void {
    this.pool.push(...this.planes);
    this.planes.length = 0;
    for (const r of this.lines) {
      const on = hour >= r.first && hour < r.last;
      r.active = Math.max(0, Math.min(1, r.active + (on ? 1 : -1) * Math.max(0, dt) * ACTIVE_RATE));
      for (const p of r.planes) {
        if (!p.flies || r.active <= 0) {
          this.emitPose(r, p.home, 1, "", NaN);
          continue;
        }
        const seg = this.find(p.segs, m);
        if (seg.kind === "park" && samePose(seg.pose, p.home)) {
          this.emitPose(r, p.home, 1, "", NaN);
          continue;
        }
        this.emitSeg(r, seg, m, r.active);
        if (r.active < 1) this.emitPose(r, p.home, 1 - r.active, "", NaN);
      }
    }
  }

  /** `m` anındaki kesim: başlangıcı `m`'den önce ya da `m`'de olan son kesim (ilk kesim −∞'dan başlar). */
  private find(segs: Seg[], m: number): Seg {
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segs[mid].t0 <= m) lo = mid;
      else hi = mid - 1;
    }
    return segs[lo];
  }

  private plane(r: LineRun): AirPlane {
    const t = this.pool.pop() ?? ({} as AirPlane);
    t.line = r.id;
    t.aircraft = r.aircraft;
    t.color = r.color;
    t.pitch = 0;
    t.roll = 0;
    t.nav = 0;
    t.lamps = 0;
    t.ground = true;
    t.flight = "";
    t.fill = NaN;
    return t;
  }

  private emitPose(r: LineRun, pose: Pose, fade: number, flight: string, fill: number): AirPlane {
    const t = this.plane(r);
    t.x = pose.x;
    t.y = pose.y;
    t.z = pose.z;
    t.yaw = pose.yaw;
    t.groundY = pose.y;
    t.fade = fade;
    t.flight = flight;
    t.fill = fill;
    this.planes.push(t);
    return t;
  }

  private emitSeg(r: LineRun, seg: Seg, m: number, scale: number): void {
    if (seg.kind === "hidden") return;
    const f = seg.flight >= 0 ? this.flights[seg.flight] : null;
    const no = f ? f.no : "";
    const fill = f ? (this.fill.get(f.no) ?? NaN) : NaN;
    const span = seg.t1 - seg.t0;
    const u = span > 1e-9 ? Math.min(1, Math.max(0, (m - seg.t0) / span)) : 1;
    if (seg.kind === "park" || seg.kind === "spin" || !seg.path || !seg.map) {
      if (!seg.pose) return;
      const t = this.emitPose(r, seg.pose, scale, no, fill);
      if (seg.kind === "spin") t.yaw = seg.pose.yaw + seg.turn * smooth(u);
      t.nav = seg.nav;
      t.lamps = seg.lamps;
      return;
    }
    const path = seg.path;
    const s = Math.min(path.length, Math.max(0, seg.map(u)));
    const p = this.p;
    trainPathAt(path, s, p);
    const t = this.plane(r);
    t.x = p[0];
    t.y = p[1];
    t.z = p[2];
    t.yaw = Math.atan2(p[3], p[4]) + (seg.back ? Math.PI : 0);
    t.nav = seg.nav;
    t.lamps = seg.lamps;
    t.flight = no;
    t.fill = fill;
    t.fade = scale;
    t.groundY = p[1];
    if (seg.kind === "move") {
      const k = path.length > 1e-9 ? s / path.length : 1;
      if (seg.run === 1) t.pitch = ROTATE_PITCH * smooth((k - 0.85) / 0.15);
      else if (seg.run === 2) t.pitch = FLARE_PITCH * (1 - smooth(k / 0.25));
      t.y += pitchLift(r.aircraft, t.pitch);
      this.planes.push(t);
      return;
    }
    // Havada: burun açısı, dönüşte yatış, uzaklaşırken (ya da harita dışında) küçülme; gölge yerde.
    t.ground = false;
    const w = this.world;
    t.groundY = w ? Math.max(SEA_LEVEL, w.surfaceHeight(t.x, t.z)) : p[1];
    const q = this.q;
    trainPathAt(path, Math.max(0, s - 1), q);
    const ya = Math.atan2(q[3], q[4]);
    trainPathAt(path, Math.min(path.length, s + 1), q);
    const yb = Math.atan2(q[3], q[4]);
    t.roll = Math.max(-MAX_BANK, Math.min(MAX_BANK, -wrapAngle(yb - ya) * 0.5 * BANK_GAIN));
    let fade: number;
    if (seg.leg === 1) {
      t.pitch = ROTATE_PITCH * (1 - 0.55 * u);
      t.lamps = 1 - smooth(u / 0.6);
      fade = 1 - smooth((u - (1 - FADE_SHARE)) / FADE_SHARE);
    } else {
      t.pitch = APPROACH_PITCH + (FLARE_PITCH - APPROACH_PITCH) * smooth((u - 0.85) / 0.15);
      fade = smooth(u / FADE_SHARE);
    }
    t.y += pitchLift(r.aircraft, t.pitch);
    t.fade = scale * fade * this.edgeFade(t.x, t.z);
    if (t.fade <= 0.001) {
      this.pool.push(t);
      return;
    }
    this.planes.push(t);
  }

  /** Harita dışına çıkan uçak kenardan uzaklaştıkça küçülür. */
  private edgeFade(x: number, z: number): number {
    const w = this.world;
    if (!w) return 1;
    const d = Math.max(0, -x, x - w.width, -z, z - w.height);
    return Math.max(0, 1 - d / EDGE_MARGIN);
  }
}
