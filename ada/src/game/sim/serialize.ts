import { ECONOMY } from "./balance";
import type { PendingArrival } from "./CityState";
import { SimRng } from "./rng";
import type { Simulation } from "./Simulation";
import { emptyAccount, type DaySample, type EducationLevel, type Household, type HouseholdKind, type MonthAccount, type MonthReport } from "./state";
import { isSpeed, type Speed } from "./TimeSystem";
import type { AirSaveState } from "./AirSystem";
import type { TrafficSaveState } from "./TrafficSystem";
import type { TransitSaveState } from "./TransitSystem";

/**
 * Simülasyonun kayıttaki hali (kayıt sürümü 4; sürüm 2'de `transit` ve `traffic`, sürüm 3'te `air` ve
 * istasyon kayıtları yoktur). Haneler yer kazanmak için sayı dizisi
 * olarak saklanır:
 * [id, tür, konut, kişi, çocuk, genç, öğrenci, çalışan, eğitim, mutluluk, huzursuzluk, taşınma dakikası, ...işler]
 * Değerler yuvarlanmaz: kayıttan devam eden oyun, hiç kaydedilmemiş oyunla birebir aynı ilerler.
 */
export interface SimSaveState {
  minutes: number;
  speed: Speed;
  rng: number;
  nextHouseholdId: number;
  households: number[][];
  /** [yapı kimliği, depodaki su] */
  storage: [number, number][];
  taxes: { residential: number; commercial: number };
  account: MonthAccount;
  reports: MonthReport[];
  samples: DaySample[];
  arrivalsByDay: number[];
  departuresByDay: number[];
  lastBudgetWarningMonth: number;
  arrivalCredit: number;
  pendingArrival: PendingArrival | null;
  /** Sürüm 3: hatlar, bilet ücretleri, kalabalık cezaları ve hatların son günü. */
  transit?: TransitSaveState;
  /** Sürüm 3: yumuşatılmış tıkanıklık çarpanları ve günlük trafik geçmişi. */
  traffic?: TrafficSaveState;
  /** Aşama 4: son tamamlanan günün uçuşları (eski kayıtlarda yok). */
  air?: AirSaveState;
}

const HEADER = 12;

export function packHousehold(h: Household): number[] {
  return [
    h.id,
    h.kind,
    h.home,
    h.size,
    h.kids,
    h.teens,
    h.students,
    h.workers,
    h.education,
    h.happiness,
    h.unrest,
    h.since,
    ...h.jobs,
  ];
}

export function unpackHousehold(row: unknown): Household | null {
  if (!Array.isArray(row) || row.length < HEADER || !row.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const n = row as number[];
  const int = (v: number) => Math.max(0, Math.floor(v));
  const kind = int(n[1]);
  const education = int(n[8]);
  if (kind > 3 || education > 2) return null;
  const h: Household = {
    id: int(n[0]),
    kind: kind as HouseholdKind,
    home: int(n[2]),
    size: int(n[3]),
    kids: int(n[4]),
    teens: int(n[5]),
    students: int(n[6]),
    workers: int(n[7]),
    education: education as EducationLevel,
    happiness: Math.max(0, Math.min(100, n[9])),
    unrest: Math.max(0, Math.min(1, n[10])),
    since: int(n[11]),
    jobs: n.slice(HEADER).map(int).filter((j) => j > 0),
  };
  if (h.id <= 0 || h.home <= 0 || h.size <= 0 || h.size > 12) return null;
  if (h.kids + h.teens + h.students + h.workers > h.size) return null;
  if (h.jobs.length > h.workers) h.jobs.length = h.workers;
  return h;
}

export function simToState(sim: Simulation): SimSaveState {
  const c = sim.city;
  const storage: [number, number][] = [];
  for (const [id, s] of c.sims) if (s.stored > 0) storage.push([id, s.stored]);
  storage.sort((a, b) => a[0] - b[0]);
  return {
    minutes: sim.time.minutes,
    speed: sim.time.speed,
    rng: c.rng.state,
    nextHouseholdId: c.nextHouseholdId,
    households: [...c.households.values()].sort((a, b) => a.id - b.id).map(packHousehold),
    storage,
    taxes: { ...c.taxes },
    account: { ...c.account },
    reports: c.reports.map((r) => ({ ...r, account: { ...r.account } })),
    samples: c.samples.map((s) => ({ ...s })),
    arrivalsByDay: [...c.arrivalsByDay],
    departuresByDay: [...c.departuresByDay],
    lastBudgetWarningMonth: c.lastBudgetWarningMonth,
    arrivalCredit: c.arrivalCredit,
    pendingArrival: c.pendingArrival ? { ...c.pendingArrival } : null,
    transit: sim.transit.saveState(),
    traffic: sim.traffic.saveState(),
    air: sim.air.saveState(),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

function readAccount(v: unknown): MonthAccount {
  const a = emptyAccount();
  if (!isObj(v)) return a;
  for (const k of Object.keys(a) as (keyof MonthAccount)[]) a[k] = Math.max(0, num(v[k], 0));
  return a;
}

function readNumbers(v: unknown, limit: number): number[] {
  if (!Array.isArray(v)) return [0];
  const out = v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).map((x) => Math.max(0, x));
  return out.length ? out.slice(-limit) : [0];
}

/**
 * Kayıttaki simülasyon durumunu uygular. Eksik ya da bozuk alanlar güvenli varsayılanlara
 * döner; geçersiz haneler atlanır. Sürüm 1 kayıtlarında bu bölüm hiç yoktur: oyun
 * 01.01.2026'da, boş nüfusla ve varsayılan vergilerle başlar.
 */
/** `version`: kaydın sürümü (raylı hat türleri sürüm 4'ten önce yoktur). */
export function simFromState(sim: Simulation, raw: unknown, version = Infinity): void {
  const c = sim.city;
  if (!isObj(raw)) {
    sim.afterLoad();
    return;
  }
  sim.time.minutes = Math.max(0, Math.floor(num(raw.minutes, 0) / 10) * 10);
  sim.time.setSpeed(isSpeed(raw.speed) ? raw.speed : 1);
  c.rng = new SimRng(num(raw.rng, c.rng.state));
  let maxId = 0;
  if (Array.isArray(raw.households)) {
    for (const row of raw.households) {
      const h = unpackHousehold(row);
      if (!h || c.households.has(h.id)) continue;
      c.households.set(h.id, h);
      maxId = Math.max(maxId, h.id);
    }
  }
  c.nextHouseholdId = Math.max(maxId + 1, Math.floor(num(raw.nextHouseholdId, 1)));
  if (Array.isArray(raw.storage)) {
    for (const row of raw.storage) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const id = Math.floor(num(row[0], 0));
      const b = sim.world.buildings.get(id);
      if (!b) continue;
      const cap = c.profileOf(b).waterStorage;
      c.sim(id).stored = Math.max(0, Math.min(cap, num(row[1], 0)));
    }
  }
  if (isObj(raw.taxes)) {
    sim.setTaxes({ residential: num(raw.taxes.residential, ECONOMY.defaultResidentialTax), commercial: num(raw.taxes.commercial, ECONOMY.defaultCommercialTax) });
  }
  c.account = readAccount(raw.account);
  c.reports = Array.isArray(raw.reports)
    ? raw.reports
        .filter(isObj)
        .map((r) => ({
          year: Math.floor(num(r.year, 2026)),
          month: Math.max(0, Math.min(11, Math.floor(num(r.month, 0)))),
          account: readAccount(r.account),
          income: num(r.income, 0),
          expense: num(r.expense, 0),
          net: num(r.net, 0),
          population: Math.max(0, num(r.population, 0)),
          happiness: typeof r.happiness === "number" && Number.isFinite(r.happiness) ? r.happiness : null,
          employed: Math.max(0, num(r.employed, 0)),
          workforce: Math.max(0, num(r.workforce, 0)),
          money: num(r.money, 0),
        }))
        .slice(-ECONOMY.monthlyReports)
    : [];
  c.samples = Array.isArray(raw.samples)
    ? raw.samples
        .filter(isObj)
        .map((s): DaySample => ({
          t: Math.max(0, num(s.t, 0)),
          population: num(s.population, 0),
          capacity: num(s.capacity, 0),
          households: num(s.households, 0),
          happiness: typeof s.happiness === "number" && Number.isFinite(s.happiness) ? s.happiness : null,
          workforce: num(s.workforce, 0),
          employed: num(s.employed, 0),
          jobs: num(s.jobs, 0),
          money: num(s.money, 0),
          powerCapacity: num(s.powerCapacity, 0),
          powerUse: num(s.powerUse, 0),
          powerDemand: num(s.powerDemand, 0),
          waterCapacity: num(s.waterCapacity, 0),
          waterUse: num(s.waterUse, 0),
          waterDemand: num(s.waterDemand, 0),
          stored: num(s.stored, 0),
          arrivals: num(s.arrivals, 0),
          departures: num(s.departures, 0),
        }))
        .slice(-ECONOMY.dailySamples)
    : [];
  c.arrivalsByDay = readNumbers(raw.arrivalsByDay, 30);
  c.departuresByDay = readNumbers(raw.departuresByDay, 30);
  c.lastBudgetWarningMonth = Math.floor(num(raw.lastBudgetWarningMonth, -1));
  c.arrivalCredit = Math.max(0, num(raw.arrivalCredit, 0));
  const p = raw.pendingArrival;
  c.pendingArrival =
    isObj(p) && typeof p.home === "number" && typeof p.kind === "number" && p.kind >= 0 && p.kind <= 3 && typeof p.size === "number" && p.size >= 1
      ? { home: p.home, kind: p.kind as HouseholdKind, size: Math.floor(p.size) }
      : null;
  // Sürüm 3 (yoksa hatsız, tıkanıklıksız başlar).
  sim.transit.loadState(isObj(raw.transit) ? (raw.transit as Partial<TransitSaveState>) : undefined, version);
  sim.traffic.loadState(isObj(raw.traffic) ? (raw.traffic as Partial<TrafficSaveState>) : undefined);
  // Sürüm 4 (uçuş hatları): yoksa uçuş geçmişi boş başlar; satırlar hatlardan sonra denetlenir.
  sim.air.loadState(isObj(raw.air) ? (raw.air as Partial<AirSaveState>) : undefined);
  sim.afterLoad();
}
