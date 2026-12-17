import type { DateParts } from "./calendar";
import type { MonthReport } from "./state";
import type { Speed } from "./TimeSystem";
import type { TrafficDay } from "./TrafficSystem";

/** Şehri terk etme nedeni. */
export type DepartureReason = "unhappy" | "demolished" | "capacity";

export const DEPARTURE_REASONS: Record<DepartureReason, string> = {
  unhappy: "memnuniyetsizlik",
  demolished: "evleri yıkıldı, yer bulunamadı",
  capacity: "konut kapasitesi azaldı",
};

/**
 * Simülasyonun yaydığı olaylar. Çok sık oluşabilen olaylar (taşınma, kesinti) bir saat
 * içinde toplanıp tek olay olarak yayılır; arayüz böylece bildirim yağmuruna boğulmaz.
 */
export type SimEvents = {
  /** Bir oyun saati işlendi (oyun dakikası). */
  hour: number;
  dayChanged: { minutes: number; date: DateParts };
  monthStarted: { year: number; month: number };
  monthEnded: { report: MonthReport };
  citizenArrived: { people: number; households: number; homes: number[] };
  citizenDeparted: { people: number; households: number; reason: DepartureReason };
  buildingActivated: { ids: number[] };
  buildingDisabled: { ids: number[] };
  electricityConnected: { ids: number[] };
  electricityOutage: { ids: number[] };
  waterConnected: { ids: number[] };
  waterShortage: { ids: number[] };
  happinessChanged: { value: number | null; previous: number | null };
  budgetChanged: { money: number; delta: number; label: string };
  /** Bütçe azaldı ya da kent borca girdi (ayda bir kez). */
  budgetWarning: { money: number; monthlyExpense: number; debt: boolean };
  speedChanged: Speed;
  /** Yol ya da hat değişince işine bağlantısı tamamen kopan çalışanlar işi bıraktı. */
  accessLost: { workers: number };
  /** Hatlar kendiliğinden değişti (ör. durak yıkıldı ve hattan çıkarıldı). */
  linesChanged: { ids: number[]; reason: "stopRemoved" };
  /** Bir günün trafiği hesaplandı (gün sonu). */
  trafficDay: TrafficDay;
  /** Gün sonu: en yoğun saatinde kapasitesini aşan ve önceki gün aşmamış istasyonlar. */
  stationsCrowded: { ids: number[] };
  /** Simülasyon özeti yeniden hesaplandı (arayüz yenilemesi için sayaç). */
  simUpdated: number;
};

export type SimEmit = <K extends keyof SimEvents>(type: K, payload: SimEvents[K]) => void;
