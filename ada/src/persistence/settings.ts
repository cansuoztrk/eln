import type { Resolution, ShadowQuality } from "../engine/Engine";
import { TIME } from "../game/sim/balance";

/** Oyuncunun tercihleri: bu cihazda (localStorage) saklanır, kayıtlardan bağımsızdır. */
export interface Settings {
  shadows: ShadowQuality;
  resolution: Resolution;
  reducedMotion: boolean;
  /** Oyun saatine göre gün ışığı, gece ve araç farları (yalnızca görünüm). */
  dayNight: boolean;
  /** Yollarda araçlar, otobüsler ve feribotlar (yalnızca görünüm; simülasyon her durumda çalışır). */
  vehicles: boolean;
  /** Otomatik kayıt aralığı (dakika); 0 = kapalı. */
  autosaveMinutes: 0 | 1 | 2 | 5 | 10;
  /** Yerleştirirken imlecin çevresinde kare ızgarası. */
  showGrid: boolean;
  /** Yapıyı yerleştirirken ön cephesini kendiliğinden yola/denize çevir. */
  autoRotate: boolean;
  /** Fare tekerleğinin yönünü ters çevir. */
  invertWheel: boolean;
  /** 1× hızda bir oyun gününün gerçek süresi (saniye). */
  daySeconds: DaySeconds;
}

export type DaySeconds = (typeof TIME.daySecondsChoices)[number];

export const AUTOSAVE_CHOICES: readonly Settings["autosaveMinutes"][] = [0, 1, 2, 5, 10];
export const DAY_SECONDS_CHOICES: readonly DaySeconds[] = TIME.daySecondsChoices;

const KEY = "ada.settings.v1";

function media(query: string): boolean {
  try {
    return typeof matchMedia !== "undefined" && matchMedia(query).matches;
  } catch {
    return false;
  }
}

export function defaultSettings(): Settings {
  const coarse = media("(pointer: coarse)");
  return {
    shadows: coarse ? "low" : "high",
    resolution: "auto",
    reducedMotion: media("(prefers-reduced-motion: reduce)"),
    dayNight: true,
    vehicles: true,
    autosaveMinutes: 2,
    showGrid: true,
    autoRotate: true,
    invertWheel: false,
    daySeconds: TIME.defaultDaySeconds as DaySeconds,
  };
}

function pick<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function readStored(): unknown {
  try {
    const text = localStorage.getItem(KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Kayıtlı tercihleri okur; bozuk ya da eksik alanlar varsayılana döner. */
export function loadSettings(): Settings {
  const d = defaultSettings();
  const raw = readStored();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  return {
    shadows: pick(r.shadows, ["off", "low", "high"] as const, d.shadows),
    resolution: pick(r.resolution, ["auto", "low", "high"] as const, d.resolution),
    reducedMotion: typeof r.reducedMotion === "boolean" ? r.reducedMotion : d.reducedMotion,
    dayNight: typeof r.dayNight === "boolean" ? r.dayNight : d.dayNight,
    vehicles: typeof r.vehicles === "boolean" ? r.vehicles : d.vehicles,
    autosaveMinutes: pick(r.autosaveMinutes, AUTOSAVE_CHOICES, d.autosaveMinutes),
    showGrid: typeof r.showGrid === "boolean" ? r.showGrid : d.showGrid,
    autoRotate: typeof r.autoRotate === "boolean" ? r.autoRotate : d.autoRotate,
    invertWheel: typeof r.invertWheel === "boolean" ? r.invertWheel : d.invertWheel,
    daySeconds: pick(r.daySeconds, DAY_SECONDS_CHOICES, d.daySeconds),
  };
}

export function storeSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Depolama kapalıysa tercihler yalnızca bu oturumda geçerli kalır.
  }
}

/** Küçük bayraklar (ör. "kontroller bir kez gösterildi"). */
export function readFlag(name: string): boolean {
  try {
    return localStorage.getItem(`ada.flag.${name}`) === "1";
  } catch {
    return false;
  }
}

export function writeFlag(name: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(`ada.flag.${name}`, "1");
    else localStorage.removeItem(`ada.flag.${name}`);
  } catch {
    // yok sayılır
  }
}
