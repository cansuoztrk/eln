import { laneOffset } from "../roads/profile";

/**
 * Bir aracın izlediği çizgi: rotanın karelerinden türetilen noktalar. Yol araçlarında çizgi
 * sağ şeritten gider (sağdan trafik), dönüşler karenin içinde ikinci derece Bézier eğrisiyle
 * yapılır; şerit konumu yol türünün enine kesitinden gelir, iki kare arasındaki sınırda iki
 * türün ortalamasıdır (çizgi kesintisizdir). Çizgi hiçbir zaman rotanın kareleri dışına çıkmaz.
 */
export interface LanePath {
  /** Rotanın kareleri (yol kalkınca aracı bırakmak için). */
  tiles: Int32Array;
  xs: Float32Array;
  zs: Float32Array;
  /** Noktaya kadar birikmiş uzunluk (kare). */
  cum: Float32Array;
  /** Parça j (nokta j → j+1) hangi rota adımında (kare k → k+1); hız ve tıkanıklık için. */
  step: Int32Array;
  /** Parça bir dönüşün içinde mi (araç yavaşlar). */
  turn: Uint8Array;
  length: number;
}

class PathBuilder {
  xs: number[] = [];
  zs: number[] = [];
  step: number[] = [];
  turn: number[] = [];

  /** Yeni nokta; ondan önceki parçanın adımı ve dönüş bilgisi. */
  push(x: number, z: number, step: number, turn: boolean): void {
    const n = this.xs.length;
    if (n > 0 && Math.abs(this.xs[n - 1] - x) < 1e-6 && Math.abs(this.zs[n - 1] - z) < 1e-6) return;
    if (n > 0) {
      this.step.push(step);
      this.turn.push(turn ? 1 : 0);
    }
    this.xs.push(x);
    this.zs.push(z);
  }

  build(tiles: readonly number[]): LanePath | null {
    const n = this.xs.length;
    if (n < 2) return null;
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.zs[i] - this.zs[i - 1]);
    return {
      tiles: Int32Array.from(tiles),
      xs: Float32Array.from(this.xs),
      zs: Float32Array.from(this.zs),
      cum,
      step: Int32Array.from(this.step),
      turn: Uint8Array.from(this.turn),
      length: cum[n - 1],
    };
  }
}

/**
 * Yol rotası → şerit çizgisi. `tiles` dört yönde bitişik yol kareleri (rota motorunun verdiği
 * sıra), `typeOf` karenin yol türü, `lane` şerit (0 ayırıcıya en yakın; büyük değer en dıştaki
 * şeride kırpılır). Rota iki kareden kısaysa ya da kareler bitişik değilse null.
 */
export function roadLanePath(tiles: readonly number[], width: number, typeOf: (tile: number) => number, lane: number): LanePath | null {
  const n = tiles.length;
  if (n < 2) return null;
  const dx: number[] = [];
  const dz: number[] = [];
  for (let k = 0; k + 1 < n; k++) {
    const a = tiles[k];
    const b = tiles[k + 1];
    const ddx = (b % width) - (a % width);
    const ddz = Math.floor(b / width) - Math.floor(a / width);
    if (Math.abs(ddx) + Math.abs(ddz) !== 1) return null;
    dx.push(ddx);
    dz.push(ddz);
  }
  const off = tiles.map((t) => laneOffset(typeOf(t), lane));
  const cx = (t: number) => (t % width) + 0.5;
  const cz = (t: number) => Math.floor(t / width) + 0.5;
  const p = new PathBuilder();
  // Sağ: yön (dx, dz) için (−dz, dx).
  const first = tiles[0];
  p.push(cx(first) - dz[0] * off[0], cz(first) + dx[0] * off[0], 0, false);
  for (let i = 0; i < n; i++) {
    const t = tiles[i];
    const x = cx(t);
    const z = cz(t);
    if (i === 0) {
      const o = (off[0] + off[1]) / 2;
      p.push(x + dx[0] * 0.5 - dz[0] * o, z + dz[0] * 0.5 + dx[0] * o, 0, false);
      continue;
    }
    const ix = dx[i - 1];
    const iz = dz[i - 1];
    if (i === n - 1) {
      p.push(x - iz * off[i], z + ix * off[i], i - 1, false);
      break;
    }
    const ox = dx[i];
    const oz = dz[i];
    const oE = (off[i - 1] + off[i]) / 2;
    const oX = (off[i] + off[i + 1]) / 2;
    const ex = x - ix * 0.5 - iz * oE;
    const ez = z - iz * 0.5 + ix * oE;
    const xx = x + ox * 0.5 - oz * oX;
    const xz = z + oz * 0.5 + ox * oX;
    if (ix === ox && iz === oz) {
      p.push(x - iz * off[i], z + ix * off[i], i - 1, false);
      p.push(xx, xz, i, false);
    } else if (ix === -ox && iz === -oz) {
      // Geri dönüş (çıkmaz uçta): karenin ortasında yarım tur.
      p.push(x + ix * 0.15 - iz * oE, z + iz * 0.15 + ix * oE, i - 1, true);
      p.push(x + ix * 0.22, z + iz * 0.22, i - 1, true);
      p.push(x + ix * 0.15 - oz * oX, z + iz * 0.15 + ox * oX, i, true);
      p.push(xx, xz, i, true);
    } else {
      // Dönüş: giriş ve çıkış şerit çizgilerinin kesiştiği nokta denetim noktasıdır.
      const px = x - iz * off[i] - oz * off[i];
      const pz = z + ix * off[i] + ox * off[i];
      for (const u of [0.25, 0.5, 0.75, 1]) {
        const a = (1 - u) * (1 - u);
        const b = 2 * u * (1 - u);
        const c = u * u;
        p.push(a * ex + b * px + c * xx, a * ez + b * pz + c * xz, u <= 0.5 ? i - 1 : i, true);
      }
    }
  }
  return p.build(tiles);
}

/**
 * Deniz rotası → yumuşak çizgi: kare ortalarından geçen kırık çizgi iki kez Chaikin ile
 * yumuşatılır (uçlar sabit). Rota sekiz yönde bitişik su karelerinden oluşur; yumuşatılmış
 * çizgi her köşeyi içeriden keser, kıyıya değil suya doğru kalır.
 */
export function seaPath(tiles: readonly number[], width: number): LanePath | null {
  if (tiles.length < 2) return null;
  let pts: [number, number][] = tiles.map((t) => [(t % width) + 0.5, Math.floor(t / width) + 0.5]);
  for (let it = 0; it < 2 && pts.length > 2; it++) {
    const out: [number, number][] = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      if (i > 0) out.push([0.75 * ax + 0.25 * bx, 0.75 * az + 0.25 * bz]);
      if (i + 2 < pts.length) out.push([0.25 * ax + 0.75 * bx, 0.25 * az + 0.75 * bz]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  const p = new PathBuilder();
  for (const [x, z] of pts) p.push(x, z, 0, false);
  return p.build(tiles);
}

/** Çizgi üzerinde `s` uzaklığının parçası (`hint`ten başlayarak arar; araçlar ileri gider). */
export function segmentAt(path: LanePath, s: number, hint = 0): number {
  const cum = path.cum;
  const last = cum.length - 2;
  let j = Math.min(Math.max(0, hint), last);
  while (j < last && cum[j + 1] <= s) j++;
  while (j > 0 && cum[j] > s) j--;
  return j;
}

/** `s` uzaklığındaki nokta ve yön (çıktı dizisine: x, z, yön x, yön z). */
export function pointAt(path: LanePath, s: number, j: number, out: Float64Array): void {
  const x0 = path.xs[j];
  const z0 = path.zs[j];
  const x1 = path.xs[j + 1];
  const z1 = path.zs[j + 1];
  const len = path.cum[j + 1] - path.cum[j];
  const u = len > 1e-9 ? Math.min(1, Math.max(0, (s - path.cum[j]) / len)) : 0;
  out[0] = x0 + (x1 - x0) * u;
  out[1] = z0 + (z1 - z0) * u;
  const d = Math.hypot(x1 - x0, z1 - z0) || 1;
  out[2] = (x1 - x0) / d;
  out[3] = (z1 - z0) / d;
}
