/**
 * Durumu kaydedilebilen tohumlu rastgele sayı üreteci (mulberry32). Simülasyonun bütün
 * rastgeleliği buradan gelir; kayıttan devam eden oyun aynı sonuçları üretir.
 */
export class SimRng {
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** [0, 1) */
  float(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Ağırlıklara göre bir sıra numarası seçer. */
  weighted(weights: readonly number[]): number {
    let sum = 0;
    for (const w of weights) sum += Math.max(0, w);
    if (sum <= 0) return 0;
    let r = this.float() * sum;
    for (let i = 0; i < weights.length; i++) {
      r -= Math.max(0, weights[i]);
      if (r < 0) return i;
    }
    return weights.length - 1;
  }
}
