import type { Rect } from "../../game/core/math";
import { allBridgeSpans, deckHeight, type BridgeSpan } from "../../game/rules/bridges";
import type { World } from "../../game/world/world";

/**
 * Köprü tabliyesinin yüksekliği. Yol yüzeyi, seçim vurgusu, köprü gövdesi ve araçlar aynı
 * hesabı kullanır: tabliye karenin iki kenarında `deckHeight` ile verilen yüksekliktedir, enine
 * düzdür, boyuna iki kenar arasında doğrusal eğimlidir. Köprü kareleri değişince yeniden kurulur.
 */
export class DeckHeights {
  /** Açıklıklar (köprü çizimi için). */
  spans: BridgeSpan[] = [];
  private readonly width: number;
  /** Köprü karesi başına eksen boyunca başlangıç ve bitiş kenarının yüksekliği (köprü değilse NaN). */
  private readonly from: Float32Array;
  private readonly to: Float32Array;
  private readonly axis: Uint8Array;

  /**
   * `layer`: köprü dizisi (yol köprüleri `world.bridge`, ray köprüleri `world.trackBridge`).
   * Aynı sınıf iki köprü türünün de tabliyesini tutar.
   */
  constructor(
    world: World,
    private readonly layer: (w: World) => Uint8Array = (w) => w.bridge,
  ) {
    this.width = world.width;
    const n = world.width * world.height;
    this.from = new Float32Array(n).fill(NaN);
    this.to = new Float32Array(n).fill(NaN);
    this.axis = new Uint8Array(n);
    this.rebuild(world);
  }

  rebuild(world: World): void {
    for (const s of this.spans) {
      for (const t of s.tiles) {
        this.from[t] = NaN;
        this.to[t] = NaN;
      }
    }
    this.spans = allBridgeSpans(world, this.layer(world));
    for (const s of this.spans) {
      const L = s.tiles.length;
      s.tiles.forEach((t, k) => {
        this.from[t] = deckHeight(s, L, k);
        this.to[t] = deckHeight(s, L, k + 1);
        this.axis[t] = s.axis;
      });
    }
  }

  /**
   * Bir dikdörtgenin (bir kare payla) değdiği açıklıkların, uç kareleri dahil kapladığı alan;
   * hiçbirine değmiyorsa null. Arazi ya da yol değişince hangi köprü karelerinin yeniden
   * çizileceğini bulmak için.
   */
  spansNear(r: Rect): Rect | null {
    const W = this.width;
    let out: Rect | null = null;
    for (const s of this.spans) {
      const a = s.tiles[0];
      const b = s.tiles[s.tiles.length - 1];
      const x0 = (a % W) - 1;
      const z0 = Math.floor(a / W) - 1;
      const x1 = (b % W) + 1;
      const z1 = Math.floor(b / W) + 1;
      if (x1 < r.x0 - 1 || x0 > r.x1 + 1 || z1 < r.z0 - 1 || z0 > r.z1 + 1) continue;
      out = out ? { x0: Math.min(out.x0, x0), z0: Math.min(out.z0, z0), x1: Math.max(out.x1, x1), z1: Math.max(out.z1, z1) } : { x0, z0, x1, z1 };
    }
    return out;
  }

  isDeck(tile: number): boolean {
    return !Number.isNaN(this.from[tile]);
  }

  /** Tabliye karesinin köşe yükseklikleri [x0z0, x1z0, x1z1, x0z1]; köprü değilse null. */
  corners(x: number, z: number): [number, number, number, number] | null {
    const t = z * this.width + x;
    const a = this.from[t];
    if (Number.isNaN(a)) return null;
    const b = this.to[t];
    return this.axis[t] === 0 ? [a, b, b, a] : [a, a, b, b];
  }

  /** (fx, fz) noktasındaki tabliye yüksekliği; köprü karesi değilse null. */
  heightAt(fx: number, fz: number): number | null {
    const x = Math.floor(fx);
    const z = Math.floor(fz);
    if (x < 0 || z < 0 || x >= this.width) return null;
    const t = z * this.width + x;
    if (t >= this.from.length) return null;
    const a = this.from[t];
    if (Number.isNaN(a)) return null;
    const f = this.axis[t] === 0 ? fx - x : fz - z;
    return a + (this.to[t] - a) * f;
  }
}
