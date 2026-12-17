import { getBuildingDef } from "../catalog/buildings";
import { railFamilyOf, railModesOfFamily, type RailModeId } from "../catalog/rail";
import { ALL_LINE_MODES, isRailMode, type LineModeId } from "../catalog/transport";
import type { AirportComplex } from "../transport/airports";
import type { LinePlan } from "../transport/lines";
import type { Flight } from "./AirSystem";
import { AIR, TRAVELERS, type TravelerProfile } from "./balance";
import { ENERGY_KEY, FARE_KEY, INFRA_KEY, OPERATING_KEY, type MonthAccount } from "./state";
import { MODE_KEYS, PURPOSES, RIDER_FIELDS, TRANSIT_MODES, type AssignmentSummary, type HubLoad, type ModeKey, type TrafficDay } from "./TrafficSystem";
import type { LineDay, StationDay, TransferHub } from "./TransitSystem";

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

// ───────────────────────── Tür bölümleri (Aşama 4.8) ─────────────────────────

/** İstatistik ekranında kendi bölümü olan türler, sekme sırasıyla. */
export const MODE_VIEWS = ["tram", "metro", "rail", "highSpeedRail", "air"] as const satisfies readonly LineModeId[];
export type ModeView = (typeof MODE_VIEWS)[number];

type AccountKey = keyof MonthAccount;

/** Türün ay hesabındaki kalemleri. */
export interface ModeAccountKeys {
  income: AccountKey[];
  expense: AccountKey[];
  /**
   * Başka türlerle ortak gider kalemi ve onu paylaşan türler: banliyö ve hızlı tren aynı demiryolunu
   * (ray kareleri, istasyon ve depolar) kullanır, bakımı tek kalemdir.
   */
  shared: { key: AccountKey; modes: RailModeId[] }[];
}

export function modeAccountKeys(mode: ModeView): ModeAccountKeys {
  if (mode === "air") return { income: [FARE_KEY.air, "airportFees"], expense: [OPERATING_KEY.air, INFRA_KEY.air], shared: [] };
  const family = railFamilyOf(mode);
  const users = railModesOfFamily(family);
  const own: AccountKey[] = [OPERATING_KEY[mode], ENERGY_KEY[mode]];
  if (users.length > 1) return { income: [FARE_KEY[mode]], expense: own, shared: [{ key: INFRA_KEY[family], modes: users }] };
  return { income: [FARE_KEY[mode]], expense: [...own, INFRA_KEY[family]], shared: [] };
}

export interface BudgetItem {
  key: AccountKey;
  value: number;
}

/** Bir türün ay hesabı: kendi gelir ve giderleri, neti; ortak kalem yalnızca bilgi olarak (nete katılmaz). */
export interface ModeBudget {
  income: BudgetItem[];
  expense: BudgetItem[];
  shared: (BudgetItem & { modes: RailModeId[] })[];
  incomeTotal: number;
  expenseTotal: number;
  net: number;
}

export function modeBudget(account: MonthAccount, mode: ModeView): ModeBudget {
  const keys = modeAccountKeys(mode);
  const item = (key: AccountKey): BudgetItem => ({ key, value: account[key] ?? 0 });
  const income = keys.income.map(item);
  const expense = keys.expense.map(item);
  const incomeTotal = income.reduce((a, x) => a + x.value, 0);
  const expenseTotal = expense.reduce((a, x) => a + x.value, 0);
  return { income, expense, shared: keys.shared.map((s) => ({ ...item(s.key), modes: s.modes })), incomeTotal, expenseTotal, net: incomeTotal - expenseTotal };
}

/** Türün hatlarının toplamı: hat ve araç sayısı ile dünkü kayıtlar (kaydı olmayan yeni hat 0 katar). */
export interface ModeLineTotals {
  lines: number;
  /** Çalışan (planı geçerli) hat. */
  working: number;
  /** Satın alınmış araç (raylı) ya da uçak; otobüs ve feribotta gündüz çalışan araç. */
  vehicles: number;
  carried: number;
  unserved: number;
  revenue: number;
  cost: number;
}

export function modeLineTotals(plans: Iterable<LinePlan>, lastDay: ReadonlyMap<number, LineDay>, mode: LineModeId): ModeLineTotals {
  const t: ModeLineTotals = { lines: 0, working: 0, vehicles: 0, carried: 0, unserved: 0, revenue: 0, cost: 0 };
  for (const p of plans) {
    if (p.line.mode !== mode) continue;
    t.lines++;
    if (p.ok) t.working++;
    t.vehicles += isRailMode(mode) || mode === "air" ? p.line.vehicles : p.vehicles;
    const d = lastDay.get(p.line.id);
    if (!d) continue;
    t.carried += d.carried;
    t.unserved += d.unserved;
    t.revenue += d.revenue;
    t.cost += d.cost;
  }
  return t;
}

/** Bir istasyonun dünkü yükü (yolcusu olmadıysa `null`) ve bugünkü kalabalık cezası. */
export interface ModeStationRow {
  id: number;
  day: StationDay | null;
  crowding: number;
}

/**
 * Türe hizmet veren istasyonlar (katalogdaki `station.modes`), dünkü biniş + inişe göre çoktan aza
 * (eşitlikte kimlik). Yükü bütün hatlarınındır: banliyö ve hızlı trenin ortak istasyonu iki türde de
 * aynı sayıyla görünür.
 */
export function modeStations(
  buildings: Iterable<{ id: number; defId: string }>,
  mode: RailModeId,
  stationDay: ReadonlyMap<number, StationDay>,
  crowding: ReadonlyMap<number, number>,
): ModeStationRow[] {
  const rows: ModeStationRow[] = [];
  for (const b of buildings) {
    if (!getBuildingDef(b.defId).station?.modes.includes(mode)) continue;
    rows.push({ id: b.id, day: stationDay.get(b.id) ?? null, crowding: crowding.get(b.id) ?? 0 });
  }
  return rows.sort((a, b) => (b.day?.flow ?? 0) - (a.day?.flow ?? 0) || a.id - b.id);
}

/** Bir havalimanının dünkü uçuşları: kalkan ve inen sefer, yolcu, koltuk ve yolcu geliri. */
export interface AirportRow {
  id: number;
  departures: number;
  arrivals: number;
  pax: number;
  seats: number;
  /** Havalimanı yolcu geliri (₺): buradan geçen yolcu × `AIR.passengerSpend`. */
  fees: number;
}

/**
 * Havalimanlarının satırları (dünkü uçuş kayıtlarından), en çok yolcudan başlayarak (eşitlikte kimlik).
 * İki ucu da şehirde olan uçuşun yolcusu iki havalimanında da sayılır; harita dışındaki uç sayılmaz.
 */
export function airportRows(airports: readonly AirportComplex[], flights: readonly Flight[]): AirportRow[] {
  const rows = new Map<number, AirportRow>(airports.map((c) => [c.id, { id: c.id, departures: 0, arrivals: 0, pax: 0, seats: 0, fees: 0 }]));
  for (const f of flights) {
    const from = rows.get(f.from);
    if (from) {
      from.departures++;
      from.pax += f.pax;
      from.seats += f.seats;
    }
    const to = rows.get(f.to);
    if (to) {
      to.arrivals++;
      to.pax += f.pax;
      to.seats += f.seats;
    }
  }
  for (const r of rows.values()) r.fees = r.pax * AIR.passengerSpend;
  return [...rows.values()].sort((a, b) => b.pax - a.pax || a.id - b.id);
}

/** Dünkü uçuşların toplamı: sefer, yolcu, koltuk ve doluluk (koltuk yoksa `null`). */
export interface AirTotals {
  flights: number;
  pax: number;
  seats: number;
  loadFactor: number | null;
  /** Bir ucu harita dışındaki (sanal varış noktası) sefer. */
  offMap: number;
}

export function airTotals(flights: readonly Flight[]): AirTotals {
  let pax = 0;
  let seats = 0;
  let offMap = 0;
  for (const f of flights) {
    pax += f.pax;
    seats += f.seats;
    if (f.from < 0 || f.to < 0) offMap++;
  }
  return { flights: flights.length, pax, seats, loadFactor: seats > 0 ? pax / seats : null, offMap };
}
