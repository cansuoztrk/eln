/**
 * Havacılık kataloğu (Aşama 4.6): uçak türleri, harita dışındaki varış noktaları ve havalimanı
 * yapılarının değerleri. Raylı katalog gibi tek kaynaktır: yeni bir uçak ya da varış bu tablolara bir
 * satır eklenerek gelir; uçağın hangi piste inebileceği, hangi varışa uçabileceği ve hattın gideri
 * buradaki veriden hesaplanır.
 *
 * Ölçek: 1 kare = 100 m. Hız km/sa, ivme m/s², uzunluk m, uzaklık km, bedel ₺, süre dk.
 */

import type { TrackTypeKey } from "./rail";

// ───────────── Uçaklar ─────────────

export type AircraftId = "turboprop" | "narrowbody" | "widebody";
export const AIRCRAFT_IDS: readonly AircraftId[] = ["turboprop", "narrowbody", "widebody"];

export interface AircraftDef {
  id: AircraftId;
  name: string;
  /** İngilizce küçük üst etiket (lang="en"). */
  eyebrow: string;
  seats: number;
  /** Kalkış ve iniş için gereken en kısa pist (m): kalkış koşusu ve güvenlik payı. */
  minRunwayM: number;
  /** Menzil (km): daha uzaktaki bir varışa uçamaz. */
  rangeKm: number;
  /** Seyir hızı (km/sa). */
  cruiseKmh: number;
  /** Kalkıştan seyre ve seyirden inişe geçiş için seyir süresine eklenen dakika (tırmanış, alçalma, yaklaşma). */
  climbDescentMinutes: number;
  /** Taksi yolunda en yüksek hız (km/sa). */
  taxiKmh: number;
  /** Pistte tekerleklerin yerden kesildiği hız (km/sa): kalkış koşusu ve iniş hızı. */
  rotateKmh: number;
  /** Yer hizmeti (yolcu indirme ve bindirme, temizlik, yakıt): bir uçuştan sonra ötekine hazırlık (dk). */
  turnaroundMinutes: number;
  /** Satın alma bedeli (₺). */
  price: number;
  /** Uçak başına günlük sabit gider (₺; mürettebat, bakım, sigorta): hattın çalıştığı her gün. */
  dailyCost: number;
  /** Uçulan kilometre başına gider (₺; yakıt, iniş ve yer hizmeti payı). */
  costPerKm: number;
  /** Çizim: pervaneli ya da jet motorlu. */
  engines: "prop" | "jet";
}

export const AIRCRAFT: Readonly<Record<AircraftId, AircraftDef>> = {
  turboprop: {
    id: "turboprop",
    name: "Pervaneli uçak",
    eyebrow: "Turboprop",
    seats: 70,
    minRunwayM: 800,
    rangeKm: 1_500,
    cruiseKmh: 500,
    climbDescentMinutes: 14,
    taxiKmh: 30,
    rotateKmh: 180,
    turnaroundMinutes: 25,
    price: 1_200_000,
    dailyCost: 2_500,
    costPerKm: 1.2,
    engines: "prop",
  },
  narrowbody: {
    id: "narrowbody",
    name: "Dar gövdeli jet",
    eyebrow: "Narrow-body",
    seats: 180,
    minRunwayM: 1_800,
    rangeKm: 5_500,
    cruiseKmh: 800,
    climbDescentMinutes: 22,
    taxiKmh: 35,
    rotateKmh: 270,
    turnaroundMinutes: 40,
    price: 3_400_000,
    dailyCost: 6_000,
    costPerKm: 3.6,
    engines: "jet",
  },
  widebody: {
    id: "widebody",
    name: "Geniş gövdeli jet",
    eyebrow: "Wide-body",
    seats: 320,
    minRunwayM: 2_500,
    rangeKm: 13_000,
    cruiseKmh: 870,
    climbDescentMinutes: 28,
    taxiKmh: 35,
    rotateKmh: 300,
    turnaroundMinutes: 60,
    price: 7_500_000,
    dailyCost: 12_000,
    costPerKm: 6.5,
    engines: "jet",
  },
};

export function isAircraftId(v: unknown): v is AircraftId {
  return typeof v === "string" && (AIRCRAFT_IDS as readonly string[]).includes(v);
}

/** Uçakların taksi yolunda gidebildiği ray türleri (taksi yolu ve pist; ray ağı ve rota motoru ortaktır). */
export const AIR_TRACKS: readonly TrackTypeKey[] = ["taxiway", "runway"];

/** Taksi için ray ağı aracı: taksi yolu ve pistte, taksi hızıyla, yumuşak hızlanma ve frenle. */
export function taxiMover(a: AircraftDef): { tracks: readonly TrackTypeKey[]; maxSpeedKmh: number; accel: number; decel: number } {
  return { tracks: AIR_TRACKS, maxSpeedKmh: a.taxiKmh, accel: 0.5, decel: 0.7 };
}

/**
 * Kalkış koşusu (m): uçak pistte durduğu yerden `rotateKmh` hızına bu kadar yolda çıkar. En kısa pistin
 * bu payıdır; kalanı güvenlik payıdır.
 */
export const TAKEOFF_ROLL_SHARE = 0.6;
export function takeoffRollM(a: AircraftDef): number {
  return a.minRunwayM * TAKEOFF_ROLL_SHARE;
}

/** Pistin uçağa uygunluğu. */
export function runwayFits(a: AircraftDef, runwayM: number): boolean {
  return runwayM + 1e-6 >= a.minRunwayM;
}

// ───────────── Harita dışındaki varışlar ─────────────

/**
 * Harita dışındaki bir varış noktası. Arayüzde her zaman "harita dışı" diye yazılır: oyuncunun kurduğu bir
 * yer değildir, yalnızca uçuşların gittiği yönü, uzaklığı ve yolcuların oraya gitme eğilimini belirler.
 */
export interface VirtualDestinationDef {
  id: string;
  name: string;
  /** Uzaklık (km): uçuş süresi, menzil ve bilet ücreti bundan hesaplanır. */
  km: number;
  /** Yön (derece): 0 kuzey (−z), 90 doğu (+x), saat yönünde. Uçaklar haritadan bu yönde çıkar. */
  bearing: number;
  /** Talep ağırlığı: havalimanı yolcularının bu varışı seçme payı (göreli; bütün varışlar içinde). */
  weight: number;
}

export const VIRTUAL_DESTINATIONS: readonly VirtualDestinationDef[] = [
  { id: "anakent", name: "Anakent", km: 180, bearing: 10, weight: 12 },
  { id: "baskent", name: "Başkent", km: 420, bearing: 45, weight: 8 },
  { id: "sahil", name: "Sahil Kenti", km: 260, bearing: 170, weight: 4 },
  { id: "kuzey", name: "Kuzey Adaları", km: 140, bearing: 315, weight: 2 },
  { id: "dogu", name: "Doğu Metropolü", km: 950, bearing: 95, weight: 6 },
  { id: "bati", name: "Batı Başkenti", km: 2_300, bearing: 285, weight: 5 },
  { id: "uzakdogu", name: "Uzak Doğu Kavşağı", km: 7_800, bearing: 75, weight: 3 },
];

export function virtualDestination(id: unknown): VirtualDestinationDef | null {
  return VIRTUAL_DESTINATIONS.find((d) => d.id === id) ?? null;
}

// ───────────── Havalimanı yapıları ─────────────

/**
 * Bir yapının havalimanındaki rolü:
 * - `terminal`: yolcu binası; arka cephesi (hava tarafı) park yerlerine ya da taksi yoluna, ön cephesi yola bakar.
 * - `stand`: apron park yeri; ön cephesindeki taksi yoluna bağlanır. Terminale bitişikse köprülü kapıdır.
 * - `tower`: kontrol kulesi; pistlere yakın olmalı, pistin saatlik hareket kapasitesini belirler.
 * - `regional`: kendi pisti, park yerleri, terminali ve kulesi olan hazır küçük havalimanı.
 */
export type AirFacilityKind = "terminal" | "stand" | "tower" | "regional";

export interface AirFacilityDef {
  kind: AirFacilityKind;
  /** Terminal (ve hazır havalimanı): saatte işleyebildiği yolcu (geliş + gidiş). */
  passengersPerHour?: number;
  /** Kule (ve hazır havalimanı): pistlerin saatte kaldırabildiği hareket (kalkış + iniş). */
  movementsPerHour?: number;
  /** Kule: en yakın pist karesine en çok bu kadar kare uzakta olabilir. */
  range?: number;
  /** Hazır havalimanı: yerleşik pistin uzunluğu (m) ve park yeri sayısı. */
  runwayM?: number;
  stands?: number;
}

/** Havacılık sabitleri (talep ve süre sabitleri `sim/balance.ts` → `AIR` içinde). */
export const AIRPORT = {
  /** Terminale bitişik olmayan (uzak) park yerinde yolcular otobüsle taşınır: hazırlık bu kadar uzar (dk). */
  remoteStandMinutes: 10,
  /** Harita dışındaki varışta yerde geçen taksi süresi (dk; iki yönde toplam). */
  virtualTaxiMinutes: 12,
  /** İki havalimanı arasındaki en kısa uçuş (km): daha yakın havalimanları arasında hat kurulamaz. */
  minRouteKm: 3,
  /** Hazır bölgesel havalimanında park yeriyle pist arasındaki taksi (dk; yerleşik kısa taksi yolu). */
  regionalTaxiMinutes: 3,
} as const;

