import { TIME } from "./balance";
import { MINUTES_PER_DAY } from "./calendar";

/** 0: duraklatıldı, 1–3: hız çarpanı. */
export type Speed = 0 | 1 | 2 | 3;

export const SPEED_LABELS: Record<Speed, string> = { 0: "Duraklatıldı", 1: "1×", 2: "2×", 3: "3×" };

export function isSpeed(v: unknown): v is Speed {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

/**
 * Oyun saati. Gerçek zamanı sabit boyutlu simülasyon adımlarına çevirir: çizim hızı
 * (FPS) ne olursa olsun aynı gerçek sürede aynı sayıda adım işlenir. Duraklatılmışken
 * hiç adım üretmez; kare süresi sınırlandığı için sekme arka plandan dönünce zaman sıçramaz.
 */
export class TimeSystem {
  /** 01.01.2026 00:00'dan bu yana geçen oyun dakikası (adım katı). */
  minutes: number;
  speed: Speed;
  /** 1× hızda bir oyun gününün gerçek süresi (s). */
  daySeconds: number = TIME.defaultDaySeconds;
  /** Henüz adıma dönüşmemiş oyun dakikası. */
  private pending = 0;

  constructor(minutes = 0, speed: Speed = 1) {
    this.minutes = Math.max(0, Math.floor(minutes / TIME.stepMinutes) * TIME.stepMinutes);
    this.speed = speed;
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    if (speed === 0) this.pending = 0;
  }

  setDaySeconds(seconds: number): void {
    if (Number.isFinite(seconds) && seconds > 0) this.daySeconds = seconds;
  }

  /** 1× hızda gerçek saniye başına oyun dakikası. */
  get minutesPerSecond(): number {
    return MINUTES_PER_DAY / this.daySeconds;
  }

  /**
   * Geçen gerçek süreyi (s) adım sayısına çevirir. Adımları çağıran işler; böylece
   * simülasyon her adımı tek tek ve aynı sırayla görür.
   */
  consume(realSeconds: number): number {
    if (this.speed === 0) return 0;
    const dt = Math.min(TIME.maxFrameSeconds, Math.max(0, Number.isFinite(realSeconds) ? realSeconds : 0));
    this.pending += dt * this.minutesPerSecond * this.speed;
    let steps = Math.floor(this.pending / TIME.stepMinutes);
    if (steps > TIME.maxStepsPerFrame) {
      // Yetişemiyorsak birikmiş zamanı bırak: ardı ardına donmaktansa yavaşlamak daha iyi.
      steps = TIME.maxStepsPerFrame;
      this.pending = 0;
    } else {
      this.pending -= steps * TIME.stepMinutes;
    }
    return steps;
  }

  /** Bir sonraki adıma ne kadar kaldı (0–1); saat göstergesini yumuşatmak için. */
  get stepFraction(): number {
    return Math.min(1, this.pending / TIME.stepMinutes);
  }
}
