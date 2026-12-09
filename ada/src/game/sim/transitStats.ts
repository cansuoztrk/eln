import { ALL_LINE_MODES, type LineModeId } from "../catalog/transport";
import { TRAVELERS, type TravelerProfile } from "./balance";
import { MODE_KEYS, PURPOSES, RIDER_FIELDS, TRANSIT_MODES, type AssignmentSummary, type HubLoad, type ModeKey, type TrafficDay } from "./TrafficSystem";
import type { StationDay, TransferHub } from "./TransitSystem";

/**
 * Ulaşım istatistiklerinin satırları (Aşama 4.7). Bugünkü yolculuk atamasından, dünkü istasyon
 * kayıtlarından ve gün sonu geçmişinden türetilir; arayüz yalnızca bu satırları çizer. Sayılar
 * kaynaklarındaki birimle kalır (yolculuk tek yön, aktarma gidiş + dönüş); paylar 0–1 arasıdır.
 */

export type Purpose = (typeof PURPOSES)[number];

export interface JourneyStats {
  /** Toplu taşıma yolculuğu (tek yön). */
  transit: number;
  /** Gidiş yolunda en az bir kez hat değiştiren yolculukların payı. */
  transferShare: number;
  /** Yolculuk başına ortalama aktarma: gidiş ve dönüş aktarmaları / gidiş ve dönüş yolculukları. */
  transfersPerTrip: number;
  /** Birden çok türü (ör. otobüs + metro) kullanan yolculukların payı. */
  multimodalShare: number;
  /** Ana türe göre toplu taşıma yolculuğu (tek yön; en uzun süre binilen tür). Yalnızca sıfırdan büyükler. */
  mainModes: { mode: LineModeId; trips: number }[];
  /** Tercih profilleri (`TRAVELERS.profiles` sırasıyla): yolculuk (tek yön) ve ulaşım biçimleri. */
  profiles: { profile: TravelerProfile; trips: number; modes: Record<ModeKey, number> }[];
  /** Amaçlar (`PURPOSES` sırasıyla): yapılan yolculuk, toplu taşımayla yapılan ve yapılamayan (tek yön). */
  purposes: { purpose: Purpose; trips: number; transit: number; unreachable: number }[];
}

const total = (r: Record<ModeKey, number>): number => MODE_KEYS.reduce((a, k) => a + r[k], 0);

export function journeyStats(s: AssignmentSummary): JourneyStats {
  const t = s.byMode.transit;
  return {
    transit: t,
    transferShare: t > 0 ? s.transferTrips / t : 0,
    transfersPerTrip: t > 0 ? s.transfers / (2 * t) : 0,
    multimodalShare: t > 0 ? s.multimodal / t : 0,
    mainModes: TRANSIT_MODES.map((mode) => ({ mode, trips: s.transitByMode[mode] ?? 0 })).filter((r) => r.trips > 0),
    profiles: TRAVELERS.profiles.map((profile, i) => ({ profile, trips: total(s.byProfile[i]), modes: { ...s.byProfile[i] } })),
    purposes: PURPOSES.map((purpose, i) => ({
      purpose,
      trips: total(s.purposeModes[i]),
      transit: s.purposeModes[i].transit,
      unreachable: s.unreachableByPurpose[i] ?? 0,
    })),
  };
}

/** Bir aktarma merkezinin bugünkü satırı. */
export interface HubRow {
  hub: TransferHub;
  /** Hattan hatta aktarma (kişi; gidiş + dönüş). */
  transfers: number;
  /** Toplu taşımadan uçağa ve uçaktan toplu taşımaya geçen havalimanı yolcusu (gidiş + dönüş). */
  air: number;
  /** Türden türe aktarmalar, çoktan aza (eşitlikte `ALL_LINE_MODES` sırası). */
  pairs: { from: LineModeId; to: LineModeId; persons: number }[];
}

/**
 * Merkezlerin satırları, en çok aktarma yapılandan başlayarak (eşitlikte kimlik sırası). `hubs` ve
 * `loads` aynı atamadan gelmelidir (`Assignment.hubs`, `Assignment.hubLoads`).
 */
export function hubRows(hubs: readonly TransferHub[], loads: readonly HubLoad[]): HubRow[] {
  const M = ALL_LINE_MODES.length;
  return hubs
    .map((hub, i) => {
      const l = loads[i];
      const pairs: HubRow["pairs"] = [];
      if (l) {
        for (let a = 0; a < M; a++) {
          for (let b = 0; b < M; b++) {
            const v = l.pairs[a * M + b];
            if (v > 0) pairs.push({ from: ALL_LINE_MODES[a], to: ALL_LINE_MODES[b], persons: v });
          }
        }
      }
      pairs.sort((x, y) => y.persons - x.persons);
      return { hub, transfers: l?.transfers ?? 0, air: l?.air ?? 0, pairs };
    })
    .sort((a, b) => b.transfers + b.air - (a.transfers + a.air) || a.hub.id - b.hub.id);
}

/** Bir istasyonun dünkü yükü ve bugünkü kalabalık cezası. */
export interface StationRow {
  id: number;
  day: StationDay;
  /** Kalabalık yüzünden binişte algılanan ek süre (dk; günlük yumuşatılmış). */
  crowding: number;
}

/**
 * En yoğun istasyonlar: dünkü en yoğun saatin kapasiteye oranına göre (azalan; eşitlikte kimlik).
 * Yolcusu olmayan istasyon listeye girmez.
 */
export function busiestStations(stationDay: ReadonlyMap<number, StationDay>, crowding: ReadonlyMap<number, number>, limit = 8): StationRow[] {
  return [...stationDay]
    .filter(([, d]) => d.flow > 0)
    .map(([id, day]) => ({ id, day, crowding: crowding.get(id) ?? 0 }))
    .sort((a, b) => b.day.ratio - a.day.ratio || a.id - b.id)
    .slice(0, limit);
}

/** Kapasitesini aşan (en yoğun saati kapasitesinin üstünde) istasyon sayısı. */
export function crowdedStationCount(stationDay: ReadonlyMap<number, StationDay>): number {
  let n = 0;
  for (const d of stationDay.values()) if (d.ratio > 1) n++;
  return n;
}

/**
 * Geçmişte tür başına taşınan yolcu: yalnızca aralıkta en az bir günü sıfırdan büyük olan türler,
 * `ALL_LINE_MODES` sırasıyla. Eski kayıtlarda olmayan alan o gün 0 sayılır (o tür o gün yoktu).
 */
export function riderSeries(days: readonly TrafficDay[]): { mode: LineModeId; values: number[] }[] {
  const out: { mode: LineModeId; values: number[] }[] = [];
  for (const mode of ALL_LINE_MODES) {
    const key = RIDER_FIELDS[mode];
    const values = days.map((d) => d[key] ?? 0);
    if (values.some((v) => v > 0)) out.push({ mode, values });
  }
  return out;
}
