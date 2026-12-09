import { TRACK_FAMILIES, type TrackFamily } from "../catalog/rail";
import type { Economy, TransactionKind } from "../economy/economy";
import type { Building } from "../world/world";
import { ECONOMY, JOB_WAGE_FACTOR } from "./balance";
import { daysInMonth, formatMonth } from "./calendar";
import { seniorsOf } from "./CitizenSystem";
import type { CityState } from "./CityState";
import { accountExpense, accountIncome, DAILY_KEYS, emptyAccount, EXPENSE_KEYS, INCOME_KEYS, INFRA_KEY, ACCOUNT_LABELS, type Household, type MonthAccount, type MonthReport } from "./state";

/** Hat/boru/yol kare sayıları ve yol/köprü bakımı (₺/ay; şebeke değişince güncellenir). */
export interface NetworkTiles {
  road: number;
  power: number;
  pipes: number;
  /** Yol türlerine göre kare başına bakımın toplamı (₺/ay). */
  roadUpkeep: number;
  /** Köprü türlerine göre kare başına bakımın toplamı (₺/ay). */
  bridgeUpkeep: number;
  /** Ray ailesine göre kare başına bakımın toplamı (₺/ay; ray köprüsü ve geçit dahil; pist ve taksi yolu "air"). */
  trackUpkeep: Record<TrackFamily, number>;
}

/** Ray ailesi başına sıfır bakım. */
export function emptyTrackUpkeep(): Record<TrackFamily, number> {
  return { tram: 0, metro: 0, rail: 0, air: 0 };
}

/** Hatların günlük gelir ve gideri (ay tahmini için; gerçekleşen tutar gün sonunda işlenir). */
export type TransitDaily = Pick<MonthAccount, (typeof DAILY_KEYS)[number]>;

/** Sıfır günlük tutarlar. */
export function emptyDaily(): TransitDaily {
  const out = {} as TransitDaily;
  for (const k of DAILY_KEYS) out[k] = 0;
  return out;
}

const KIND_OF: Record<keyof MonthAccount, TransactionKind> = {
  residentialTax: "tax",
  commercialTax: "tax",
  operating: "operating",
  busFares: "transit",
  ferryFares: "transit",
  maintenance: "upkeep",
  electricity: "utility",
  water: "utility",
  services: "service",
  roadUpkeep: "upkeep",
  bridgeUpkeep: "upkeep",
  busOperating: "transit",
  ferryOperating: "transit",
  stationUpkeep: "upkeep",
  transportInfra: "upkeep",
  tramFares: "transit",
  metroFares: "transit",
  railFares: "transit",
  hsrFares: "transit",
  tramOperating: "transit",
  metroOperating: "transit",
  railOperating: "transit",
  hsrOperating: "transit",
  tractionEnergy: "transit",
  trackUpkeep: "upkeep",
  airFares: "transit",
  airOperating: "transit",
  tramEnergy: "transit",
  metroEnergy: "transit",
  railEnergy: "transit",
  hsrEnergy: "transit",
  tramInfra: "upkeep",
  metroInfra: "upkeep",
  railInfra: "upkeep",
  airInfra: "upkeep",
  airportFees: "transit",
};

const DAILY: ReadonlySet<string> = new Set(DAILY_KEYS);
const HOURLY_KEYS = [...INCOME_KEYS, ...EXPENSE_KEYS].filter((k) => !DAILY.has(k));

/** Bir iş yerinde çalışan bir kişinin aylık brüt ücreti. */
export function wageOf(education: number, jobType: string | null): number {
  const base = ECONOMY.wageByEducation[Math.max(0, Math.min(2, education))];
  return base * (jobType ? (JOB_WAGE_FACTOR[jobType] ?? 1) : 1);
}

/** Yapının aylık katkısı: bilgi panelinde gösterilir. */
export interface BuildingMoney {
  maintenance: number;
  production: number;
  revenue: number;
  tax: number;
  operating: number;
}

/**
 * Ekonomi. Gelir ve giderler saat saat, o anki duruma göre birikir (aylık oranın saatlik
 * payı); ay sonunda kalem kalem bütçeye işlenir ve rapora yazılır. Para yalnızca bu
 * hesaplardan gelir: nüfus yoksa konut vergisi, müşteri yoksa ticari gelir yoktur.
 */
export class EconomySystem {
  tiles: NetworkTiles = { road: 0, power: 0, pipes: 0, roadUpkeep: 0, bridgeUpkeep: 0, trackUpkeep: emptyTrackUpkeep() };
  /** Hatların günlük gelir/gider tahmini (toplu taşıma sistemi bağlar). */
  transitDaily: () => TransitDaily = () => emptyDaily();

  constructor(private readonly city: CityState) {}

  /** Bir hanenin aylık brüt geliri (ücretler + emekli aylığı). */
  householdIncome(h: Household, jobTypes?: Map<number, string | null>): number {
    let income = 0;
    for (const j of h.jobs) {
      // İş yerinin iş türü: aynı hesap boyunca bir kez aranır (`jobTypes` önbelleği).
      let type = jobTypes?.get(j);
      if (type === undefined) {
        const b = this.city.world.buildings.get(j);
        type = b ? this.city.profileOf(b).jobType : null;
        jobTypes?.set(j, type);
      }
      income += wageOf(h.education, type);
    }
    income += seniorsOf(h) * ECONOMY.pension;
    return income;
  }

  /** Ticari yapının aylık cirosu: çalışan × iş başına ciro × talep (ticarette aynı adanın alışverişi). */
  revenueOf(b: Building, commerceDemand: ReadonlyMap<number, number>): number {
    const city = this.city;
    const s = city.sims.get(b.id);
    if (!s?.active) return 0;
    const p = city.profileOf(b);
    if (p.taxCategory !== "commercial" || !p.jobType) return 0;
    const perJob = ECONOMY.revenuePerJob[p.jobType] ?? 0;
    const staff = Math.min(p.jobsCapacity, s.employees);
    const demand = p.jobType === "commerce" ? (commerceDemand.get(city.regionOf(b)) ?? 0) : 1;
    return staff * perJob * demand;
  }

  /** Ada başına ticaret talebi oranı (0–1): sakinlerin harcaması / dükkânların satış kapasitesi. */
  commerceDemand(): Map<number, number> {
    const city = this.city;
    const spend = new Map<number, number>();
    const cap = new Map<number, number>();
    for (const h of city.households.values()) {
      const home = city.world.buildings.get(h.home);
      if (!home) continue;
      const r = city.regionOf(home);
      spend.set(r, (spend.get(r) ?? 0) + h.size * ECONOMY.spendingPerResident);
    }
    for (const b of city.index().workplaces) {
      const p = city.profileOf(b);
      const s = city.sims.get(b.id);
      if (p.jobType !== "commerce" || p.taxCategory !== "commercial" || !s?.active) continue;
      const r = city.regionOf(b);
      cap.set(r, (cap.get(r) ?? 0) + Math.min(p.jobsCapacity, s.employees) * (ECONOMY.revenuePerJob.commerce ?? 0));
    }
    const out = new Map<number, number>();
    for (const [r, c] of cap) out.set(r, c > 0 ? Math.min(1, (spend.get(r) ?? 0) / c) : 0);
    return out;
  }

  /**
   * Şu anki durum bir ay sürerse oluşacak gelir ve giderler (₺/ay). Hat gelir ve giderleri
   * günlük değerlerin `days` katıdır (gelir: dünkü gerçekleşen, gider: bugünkü araç sayısı).
   */
  rates(days = 30): MonthAccount {
    const city = this.city;
    const a = emptyAccount();
    const jobTypes = new Map<number, string | null>();
    for (const h of city.households.values()) a.residentialTax += this.householdIncome(h, jobTypes) * city.taxes.residential;
    const demand = this.commerceDemand();
    for (const b of city.index().all) {
      const m = this.buildingMoney(b, demand);
      a.commercialTax += m.tax;
      a.operating += m.operating;
      a[city.profileOf(b).expense] += m.maintenance + m.production;
    }
    a.roadUpkeep += this.tiles.roadUpkeep;
    a.bridgeUpkeep += this.tiles.bridgeUpkeep;
    for (const f of TRACK_FAMILIES) a[INFRA_KEY[f]] += this.tiles.trackUpkeep[f];
    a.electricity += this.tiles.power * ECONOMY.powerLineUpkeepPerTile;
    a.water += this.tiles.pipes * ECONOMY.pipeUpkeepPerTile;
    const t = this.transitDaily();
    for (const k of DAILY_KEYS) a[k] += t[k] * days;
    return a;
  }

  buildingMoney(b: Building, demand: ReadonlyMap<number, number> = this.commerceDemand()): BuildingMoney {
    const city = this.city;
    const p = city.profileOf(b);
    const s = city.sims.get(b.id);
    const revenue = this.revenueOf(b, demand);
    let operating = 0;
    if (p.operatingFee > 0 && s?.active) operating = p.operatingFee * Math.min(s.serviceLoad, s.serviceCapacity);
    return {
      maintenance: p.monthlyMaintenance,
      production: (s?.output ?? 0) * p.productionCost,
      revenue,
      tax: revenue * city.taxes.commercial,
      operating,
    };
  }

  /** `hours` saatlik birikim. Ay uzunluğu gerçek takvimden gelir. Hat kalemleri gün sonunda işlenir. */
  accrue(hours: number, year: number, month: number): void {
    const days = daysInMonth(year, month);
    const r = this.rates(days);
    const share = hours / (days * 24);
    const a = this.city.account;
    for (const k of HOURLY_KEYS) a[k] += r[k] * share;
  }

  /** Gün sonunda gerçekleşen hat gelir ve giderleri. */
  accrueDaily(values: TransitDaily): void {
    const a = this.city.account;
    for (const k of DAILY_KEYS) a[k] += values[k];
  }

  /** Ayın kalanı için tahmin: şimdiye kadarki birikim + kalan saatler × şu anki oranlar. */
  estimate(year: number, month: number, minutesLeft: number): { soFar: MonthAccount; projected: MonthAccount; rates: MonthAccount } {
    const soFar = { ...this.city.account };
    const rates = this.rates(daysInMonth(year, month));
    const share = Math.max(0, minutesLeft) / 60 / (daysInMonth(year, month) * 24);
    const projected = { ...soFar };
    for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) projected[k] += rates[k] * share;
    return { soFar, projected, rates };
  }

  /**
   * Ay sonu: birikimleri kalem kalem bütçeye işler ve raporu döndürür. Tutarlar tam liraya
   * yuvarlanır; sıfır olan kalem yazılmaz.
   */
  settle(economy: Economy, year: number, month: number, snapshot: Omit<MonthReport, "year" | "month" | "account" | "income" | "expense" | "net" | "money">): MonthReport {
    const city = this.city;
    const account = emptyAccount();
    for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) account[k] = Math.round(city.account[k]);
    const label = formatMonth(year, month);
    for (const k of INCOME_KEYS) if (account[k] > 0) economy.settle(account[k], `${ACCOUNT_LABELS[k]} · ${label}`, KIND_OF[k]);
    for (const k of EXPENSE_KEYS) if (account[k] > 0) economy.settle(-account[k], `${ACCOUNT_LABELS[k]} · ${label}`, KIND_OF[k]);
    const income = accountIncome(account);
    const expense = accountExpense(account);
    const report: MonthReport = {
      year,
      month,
      account,
      income,
      expense,
      net: income - expense,
      money: economy.money,
      ...snapshot,
    };
    city.reports.push(report);
    if (city.reports.length > ECONOMY.monthlyReports) city.reports.splice(0, city.reports.length - ECONOMY.monthlyReports);
    city.account = emptyAccount();
    return report;
  }
}
