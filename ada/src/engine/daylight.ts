/**
 * Gün ışığı eğrisi (yalnızca görünüm). Oyun saatinden gecenin payını ve alacakaranlığın
 * sıcaklığını verir; simülasyon bunu hiç okumaz. Gün doğumu ve batımı sabittir (mevsim yok).
 */

/** Gecenin bitip gündüzün başladığı aralık (saat). */
export const DAWN: readonly [number, number] = [5, 7];
/** Gündüzün bitip gecenin başladığı aralık (saat). */
export const DUSK: readonly [number, number] = [18.5, 20.5];

export interface Daylight {
  /** 0: tam gündüz, 1: tam gece. */
  night: number;
  /** 0–1: şafak ve gün batımındaki sıcak ışığın payı. */
  twilight: number;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function bump(x: number, center: number, radius: number): number {
  const d = Math.abs(x - center);
  return d >= radius ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / radius);
}

/** Günün saati (0–24, kesirli) → gece payı ve alacakaranlık. */
export function daylight(hour: number): Daylight {
  const h = ((hour % 24) + 24) % 24;
  const night = h < 12 ? 1 - smooth(DAWN[0], DAWN[1], h) : smooth(DUSK[0], DUSK[1], h);
  const twilight = Math.max(bump(h, (DAWN[0] + DAWN[1]) / 2, 1.6), bump(h, (DUSK[0] + DUSK[1]) / 2, 1.6));
  return { night, twilight };
}
