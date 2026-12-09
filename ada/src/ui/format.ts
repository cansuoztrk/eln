import type { BuildingDef, Stats } from "../game/catalog/buildings";
import { withSuffix } from "../game/core/turkish";
import { formatNumber } from "../game/economy/economy";
import { buildingProfile, tripRoles } from "../game/sim/profile";
import { serviceLimitMinutes, stopWalkMinutes } from "../game/transport/accessibility";

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });

export function formatDate(ms: number): string {
  return dateFmt.format(new Date(ms));
}

export function formatClock(ms: number): string {
  return timeFmt.format(new Date(ms));
}

/** "az önce", "4 dk önce", "2 sa önce", yoksa tarih. */
export function formatAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "az önce";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} sa önce`;
  return formatDate(ms);
}

export function formatPlayTime(sec: number): string {
  const m = Math.floor(sec / 60);
  if (m < 1) return "1 dakikadan az";
  const h = Math.floor(m / 60);
  if (h < 1) return `${m} dk`;
  return `${h} sa ${m % 60} dk`;
}

/** Süre (dk): "4 dk", "1 sa 5 dk"; bir dakikanın altı "1 dk'dan az". */
export function formatMinutes(min: number): string {
  if (!Number.isFinite(min)) return "—";
  if (min < 1) return "1 dk'dan az";
  const m = Math.round(min);
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} sa ${m % 60} dk` : `${h} sa`;
}

/**
 * Atamadan gelen günlük kişi akışı (kesirli olabilir): sıfır "0"; sıfırdan büyük ama yuvarlanınca
 * sıfıra düşen değer "1'den az" (gösterilen satır "0" demesin), öbürleri yuvarlanır.
 */
export function formatFlow(v: number): string {
  if (!(v > 0)) return "0";
  return v < 0.5 ? `${withSuffix(1, "ablative")} az` : formatNumber(Math.round(v));
}

/**
 * Oran (0–1) tam yüzde olarak. Sıfırdan büyük ama yuvarlanınca %0'a düşen oran "%1'den az" yazar
 * (yolcu varken "doluluk %0" denmesin); sıfır, eksi ya da sayı olmayan değer "%0".
 */
export function formatShare(v: number): string {
  if (!(v > 0)) return "%0";
  return v < 0.005 ? `%${withSuffix(1, "ablative")} az` : `%${formatNumber(v * 100, 0)}`;
}

/** Uzunluk (metre girdi): "850 m", "2,4 km". */
export function formatKm(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km`;
}

/** Rayın yolla ilişkisi (çizim kuralı: `rules/rail.ts`). */
export const TRACK_ROAD_TEXT = {
  shared: "Yolun üstünde, araçlarla birlikte gidebilir.",
  viaduct: "Yolun üstünden yalnızca düz bir geçitle geçer.",
  none: "Yola giremez.",
} as const;

/**
 * Panellerde gösterilen katalog değerleri: yalnızca simülasyonun gerçekten kullandıkları.
 * Ziyaretçi, öğrenci ve hasta kapasiteleri trafik atamasında (yolculuk hedefi) kullanılır;
 * ama yalnızca yapı o rolü taşıyorsa (`tripRoles`): örneğin otobüs durağının katalogdaki
 * ziyaretçi değeri hiçbir yolculuğun hedefi olmadığı için gösterilmez. Hizmet yarıçapı
 * simülasyonda yol üzerinden bir süre sınırına, durak yarıçapı yürüme süresine çevrilir;
 * panel de o süreyi gösterir (kuş uçuşu uzaklık gösterilmez).
 */
export const SHOWN_STATS = [
  "residents",
  "jobs",
  "serviceCapacity",
  "serviceRadius",
  "visitors",
  "students",
  "patients",
  "power",
  "water",
  "waterStorage",
] as const satisfies readonly (keyof Stats)[];
export type ShownStat = (typeof SHOWN_STATS)[number];

export interface StatLine {
  key: ShownStat;
  label: string;
  value: string;
  tone: "plus" | "minus" | "neutral";
}

/** Bir yapının hangi katalog değerlerini simülasyonun kullandığı (profil ve yolculuk rollerinden). */
export interface StatUse {
  /** Hizmet veren yapı: hizmet yarıçapı ve kapasitesi. */
  service: boolean;
  /** Toplu taşıma durağı: yarıçap yürüme alanıdır. */
  stop: boolean;
  visitors: boolean;
  students: boolean;
  patients: boolean;
}

export function statUse(def: BuildingDef, level = 1): StatUse {
  const p = buildingProfile(def, level);
  const roles = tripRoles(def, p);
  return {
    service: p.serviceType !== null,
    stop: p.stopRadius > 0,
    visitors: roles.lodging || roles.shop || roles.leisure,
    students: roles.school !== null,
    patients: roles.hospital,
  };
}

const STAT_META: Record<ShownStat, { label: string; unit: string; signed?: boolean }> = {
  residents: { label: "Konut kapasitesi", unit: "kişi" },
  jobs: { label: "İş yeri", unit: "kişi" },
  serviceRadius: { label: "Hizmet alanı", unit: "dk" },
  serviceCapacity: { label: "Hizmet kapasitesi", unit: "kişi" },
  visitors: { label: "Ziyaretçi kapasitesi", unit: "kişi/gün" },
  students: { label: "Öğrenci kapasitesi", unit: "öğrenci" },
  patients: { label: "Hasta kabulü", unit: "kişi/gün" },
  power: { label: "Elektrik", unit: "kW", signed: true },
  water: { label: "Su", unit: "m³/gün", signed: true },
  waterStorage: { label: "Su deposu", unit: "m³" },
};

/**
 * Katalog değerlerini okunur satırlara çevirir (yalnızca simülasyonun o yapı için kullandıkları).
 * Yükseltme farklarında da aynı kural geçerlidir (yarıçap süresi doğrusal olduğu için fark da süredir).
 */
export function statLines(stats: Stats, use: StatUse): StatLine[] {
  const out: StatLine[] = [];
  for (const key of SHOWN_STATS) {
    const v = stats[key];
    if (v === undefined || v === 0) continue;
    if ((key === "serviceRadius" && !use.service && !use.stop) || (key === "serviceCapacity" && !use.service)) continue;
    if ((key === "visitors" && !use.visitors) || (key === "students" && !use.students) || (key === "patients" && !use.patients)) continue;
    const meta = STAT_META[key];
    if (key === "serviceRadius") {
      const stop = use.stop && !use.service;
      const minutes = stop ? stopWalkMinutes(v) : serviceLimitMinutes(v);
      const value = `${stop ? "yürüyerek" : "yol üzerinden"} ${formatNumber(minutes, 1)} dk`;
      out.push({ key, label: stop ? "Durağa yürüme alanı" : meta.label, value, tone: "neutral" });
      continue;
    }
    const num = formatNumber(Math.abs(v), 1);
    const value = meta.signed ? `${v > 0 ? "+" : "−"}${num} ${meta.unit}` : `${num} ${meta.unit}`;
    out.push({ key, label: meta.label, value, tone: meta.signed ? (v > 0 ? "plus" : "minus") : "neutral" });
  }
  return out;
}
