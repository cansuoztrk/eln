/**
 * Oyun takvimi: zaman, 1 Ocak 2026 00:00'dan bu yana geçen **oyun dakikası** olarak tutulur.
 * Gerçek (Gregoryen) takvim kullanılır: ayların gün sayısı ve artık yıllar doğrudur.
 * Hesaplar UTC üzerinden yapılır; tarayıcının saat dilimi sonucu değiştirmez.
 */

export const MINUTES_PER_HOUR = 60;
export const MINUTES_PER_DAY = 24 * 60;

/** Takvimin başlangıcı: 01.01.2026 00:00. */
export const EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

export const MONTH_NAMES = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"] as const;
export const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"] as const;
/** Haftanın günleri, pazartesiden başlar. */
export const WEEKDAY_NAMES = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"] as const;

export interface DateParts {
  year: number;
  /** 0 = Ocak … 11 = Aralık */
  month: number;
  /** Ayın günü, 1'den başlar. */
  day: number;
  hour: number;
  minute: number;
  /** 0 = pazartesi … 6 = pazar */
  weekday: number;
}

export function dateParts(minutes: number): DateParts {
  const d = new Date(EPOCH_MS + Math.floor(minutes) * 60_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: (d.getUTCDay() + 6) % 7,
  };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Takvim başlangıcından bu yana geçen ay sayısı (Ocak 2026 = 0). */
export function monthIndex(minutes: number): number {
  const p = dateParts(minutes);
  return (p.year - 2026) * 12 + p.month;
}

/** Verilen ayın ilk dakikası (oyun dakikası). */
export function monthStart(year: number, month: number): number {
  return Math.round((Date.UTC(year, month, 1) - EPOCH_MS) / 60_000);
}

/** Şu anki ayın bitimine (bir sonraki ayın başına) kalan oyun dakikası. */
export function minutesToMonthEnd(minutes: number): number {
  const p = dateParts(minutes);
  return monthStart(p.year, p.month + 1) - minutes;
}

/** Gün sayısı (takvim başlangıcından bu yana), 0'dan başlar. */
export function dayIndex(minutes: number): number {
  return Math.floor(minutes / MINUTES_PER_DAY);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "01.01.2026" */
export function formatDateNumeric(minutes: number): string {
  const p = dateParts(minutes);
  return `${pad(p.day)}.${pad(p.month + 1)}.${p.year}`;
}

/** "1 Ocak 2026" */
export function formatDateLong(minutes: number): string {
  const p = dateParts(minutes);
  return `${p.day} ${MONTH_NAMES[p.month]} ${p.year}`;
}

/** "1 Oca" */
export function formatDateShort(minutes: number): string {
  const p = dateParts(minutes);
  return `${p.day} ${MONTH_SHORT[p.month]}`;
}

/** "08:40" */
export function formatTime(minutes: number): string {
  const p = dateParts(minutes);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** "Ocak 2026" */
export function formatMonth(year: number, month: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}
