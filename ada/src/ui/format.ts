import type { Stats } from "../game/catalog/buildings";
import { formatNumber } from "../game/economy/economy";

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

export interface StatLine {
  key: keyof Stats;
  label: string;
  value: string;
  tone: "plus" | "minus" | "neutral";
}

const STAT_META: Record<keyof Stats, { label: string; unit: string; signed?: boolean }> = {
  residents: { label: "Konut kapasitesi", unit: "kişi" },
  jobs: { label: "İş yeri", unit: "kişi" },
  visitors: { label: "Ziyaretçi kapasitesi", unit: "kişi/gün" },
  students: { label: "Öğrenci kapasitesi", unit: "öğrenci" },
  patients: { label: "Hasta kapasitesi", unit: "yatak" },
  serviceRadius: { label: "Hizmet yarıçapı", unit: "kare" },
  power: { label: "Elektrik", unit: "kW", signed: true },
  water: { label: "Su", unit: "m³/gün", signed: true },
};

const ORDER: (keyof Stats)[] = ["residents", "jobs", "visitors", "students", "patients", "serviceRadius", "power", "water"];

/** Katalog değerlerini okunur satırlara çevirir (yalnızca tanımlı olanlar). */
export function statLines(stats: Stats): StatLine[] {
  const out: StatLine[] = [];
  for (const key of ORDER) {
    const v = stats[key];
    if (v === undefined || v === 0) continue;
    const meta = STAT_META[key];
    const num = formatNumber(Math.abs(v), 1);
    const value = meta.signed ? `${v > 0 ? "+" : "−"}${num} ${meta.unit}` : `${num} ${meta.unit}`;
    out.push({ key, label: meta.label, value, tone: meta.signed ? (v > 0 ? "plus" : "minus") : "neutral" });
  }
  return out;
}
