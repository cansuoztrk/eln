import { DIR8_DX, DIR8_DZ, oppositeDir, trackTypeDef, turnSteps, type TrackLevel } from "../../game/catalog/rail";
import type { World } from "../../game/world/world";

/**
 * Rayın kare içindeki geometrisi (Aşama 4). Ray çizimi ve trenlerin hareketi aynı eğrileri
 * kullanır, böylece tren tam rayın üstünde gider.
 *
 * Bir ray karesinde her bağlantı yönünün bir "kapısı" vardır: kenar komşusuna giden yönde kenarın
 * ortası, çapraz komşuya giden yönde karenin köşesi. Karede izinli bir dönüşle birleşen iki kapı
 * arasında ray, denetim noktası karenin ortası olan ikinci derece bir Bézier eğrisidir: düz geçişte
 * doğru, 45° ve 90° dönüşte yumuşak bir kavis. Eğrinin uçtaki teğeti bağlantı yönündedir; komşu
 * karedeki eğri de aynı kapıdan aynı teğetle başladığından ray kareden kareye kırılmadan sürer.
 */

/** Ölçüler (dünya birimi; bir kare = 1). Görünüm ölçeğidir; simülasyon uzunlukları metredir. */
export const RAIL_DIM = {
  /** Ray açıklığı (iki ray arası). */
  gauge: 0.078,
  /** Çift hatta iki hattın eksenleri arası. */
  spacing: 0.2,
  /** Balast yatağının üst yarı genişliği (çift / tek hat) ve şev payı. */
  bedTop: [0.13, 0.25] as const,
  bedFoot: 0.07,
  bedHeight: 0.03,
  railHeight: 0.014,
  railWidth: 0.012,
  /** Traversler arası. */
  sleeperStep: 0.075,
  /** Yol üstü geçidin yüksekliği (rayın araziden yüksekliği). */
  viaductLift: 0.42,
  /** Katener telinin raydan yüksekliği. */
  wireHeight: 0.34,
} as const;

export interface Curve {
  ax: number;
  az: number;
  cx: number;
  cz: number;
  bx: number;
  bz: number;
}

/** Karenin `d` yönündeki kapısı (kenar ortası ya da köşe). */
export function portOf(x: number, z: number, d: number): [number, number] {
  return [x + 0.5 + DIR8_DX[d] * 0.5, z + 0.5 + DIR8_DZ[d] * 0.5];
}

/** `from` kapısından girip `to` kapısından çıkan eğri. */
export function tileCurve(x: number, z: number, from: number, to: number): Curve {
  const [ax, az] = portOf(x, z, from);
  const [bx, bz] = portOf(x, z, to);
  return { ax, az, cx: x + 0.5, cz: z + 0.5, bx, bz };
}

/** Yarım eğri: kapıdan karenin ortasına (ray sonu ya da tek bağlantı). */
export function stubCurve(x: number, z: number, d: number): Curve {
  const [ax, az] = portOf(x, z, d);
  const cx = x + 0.5;
  const cz = z + 0.5;
  return { ax, az, cx: (ax + cx) / 2, cz: (az + cz) / 2, bx: cx, bz: cz };
}

/** Eğrinin t (0–1) noktasındaki konumu ve birim teğeti: out = [x, z, tx, tz]. */
export function curveAt(c: Curve, t: number, out: Float64Array | number[]): void {
  const u = 1 - t;
  out[0] = u * u * c.ax + 2 * u * t * c.cx + t * t * c.bx;
  out[1] = u * u * c.az + 2 * u * t * c.cz + t * t * c.bz;
  let tx = 2 * u * (c.cx - c.ax) + 2 * t * (c.bx - c.cx);
  let tz = 2 * u * (c.cz - c.az) + 2 * t * (c.bz - c.cz);
  const len = Math.hypot(tx, tz);
  if (len < 1e-9) {
    tx = c.bx - c.ax;
    tz = c.bz - c.az;
  }
  const l2 = Math.hypot(tx, tz) || 1;
  out[2] = tx / l2;
  out[3] = tz / l2;
}

/** Eğri düz mü (denetim noktası uçları birleştiren doğrunun üstünde). */
export function isStraight(c: Curve): boolean {
  const ux = c.bx - c.ax;
  const uz = c.bz - c.az;
  return Math.abs(ux * (c.cz - c.az) - uz * (c.cx - c.ax)) < 1e-9;
}

/** Eğrinin yaklaşık uzunluğu (dünya birimi). */
export function curveLength(c: Curve, samples = 12): number {
  const p = [0, 0, 0, 0];
  let len = 0;
  let px = c.ax;
  let pz = c.az;
  for (let k = 1; k <= samples; k++) {
    curveAt(c, k / samples, p);
    len += Math.hypot(p[0] - px, p[1] - pz);
    px = p[0];
    pz = p[1];
  }
  return len;
}

/** Eğrinin sağına (gidiş yönüne göre) `offset` kadar kaydırılmış nokta: out = [x, z]. */
export function offsetPoint(p: ArrayLike<number>, offset: number, out: number[]): void {
  // Gidiş yönü (tx, tz); yukarıdan bakınca sağ taraf (−tz, tx).
  out[0] = p[0] - p[3] * offset;
  out[1] = p[1] + p[2] * offset;
}

/**
 * Bir karede izin verilen dönüş: kavşak kuralıyla aynı (rayın ve iki komşunun türlerinden
 * en büyüğü; `rules/rail.ts` → `junctionProblem`).
 */
function allowedTurn(world: World, level: TrackLevel, i: number, a: number, b: number): number {
  const type = level === 0 ? world.track : world.tunnel;
  const x = i % world.width;
  const z = (i - x) / world.width;
  let t: number = trackTypeDef(type[i])?.maxTurn ?? 0;
  for (const d of [a, b]) {
    const nx = x + DIR8_DX[d];
    const nz = z + DIR8_DZ[d];
    if (world.inBounds(nx, nz)) t = Math.max(t, trackTypeDef(type[nz * world.width + nx])?.maxTurn ?? 0);
  }
  return t;
}

/**
 * Karedeki geçişler: izinli bir dönüşle birleşen kapı çiftleri [giriş, çıkış] (her çift bir kez).
 * Hiçbir geçişe katılmayan bağlantılar `stubs` listesindedir (ray sonu).
 */
export function tileRoutes(world: World, level: TrackLevel, i: number, mask: number): { routes: [number, number][]; stubs: number[] } {
  const dirs: number[] = [];
  for (let d = 0; d < 8; d++) if (mask & (1 << d)) dirs.push(d);
  const routes: [number, number][] = [];
  const used = new Set<number>();
  for (let p = 0; p < dirs.length; p++) {
    for (let q = p + 1; q < dirs.length; q++) {
      const a = dirs[p];
      const b = dirs[q];
      if (turnSteps(oppositeDir(a), b) <= allowedTurn(world, level, i, a, b)) {
        routes.push([a, b]);
        used.add(a);
        used.add(b);
      }
    }
  }
  return { routes, stubs: dirs.filter((d) => !used.has(d)) };
}

/** Yüzey rayı yol üstü geçit mi (demiryolu yolu düz bir geçitle aşar). */
export function isViaductTile(world: World, i: number): boolean {
  if (!world.track[i] || !world.road[i] || world.trackBridge[i]) return false;
  return trackTypeDef(world.track[i])?.road === "viaduct";
}

/**
 * Yüzey rayının yükseklik kuralları: ray köprüsünde tabliye, yol köprüsündeki tramvayda yol
 * tabliyesi, başka yerde arazi; yol üstü geçitte ve ona bağlanan rampa karesinde ek yükseklik.
 */
export interface DeckLookup {
  heightAt(fx: number, fz: number): number | null;
}

export class TrackHeights {
  constructor(
    private readonly world: World,
    private readonly roadDeck: DeckLookup,
    private readonly railDeck: DeckLookup,
  ) {}

  /**
   * Kare `i` içindeki (fx, fz) noktasının taban yüksekliği (yatak ya da tabliye üstü hariç).
   * Nokta karenin içine kısılır: köşedeki kapı komşu köprünün tabliyesine kaçmaz.
   */
  base(i: number, fx: number, fz: number): number {
    const w = this.world;
    const x = i % w.width;
    const z = (i - x) / w.width;
    const cx = Math.min(x + 0.9999, Math.max(x, fx));
    const cz = Math.min(z + 0.9999, Math.max(z, fz));
    if (w.trackBridge[i]) {
      const h = this.railDeck.heightAt(cx, cz);
      if (h !== null) return h;
    } else if (w.bridge[i]) {
      const h = this.roadDeck.heightAt(cx, cz);
      if (h !== null) return h;
    }
    return w.surfaceHeight(fx, fz);
  }

  /** Kare `i`'nin `d` kapısındaki geçit yüksekliği (kare ya da kapıdaki komşu geçitse). */
  portLift(i: number, d: number): number {
    const w = this.world;
    if (isViaductTile(w, i)) return RAIL_DIM.viaductLift;
    const x = i % w.width;
    const z = (i - x) / w.width;
    const nx = x + DIR8_DX[d];
    const nz = z + DIR8_DZ[d];
    if (!w.inBounds(nx, nz)) return 0;
    const j = nz * w.width + nx;
    return w.trackLinked(0, i, d) && isViaductTile(w, j) ? RAIL_DIM.viaductLift : 0;
  }
}
