import type { Building } from "../world/world";
import { ATTRACTION, HAPPINESS, HAPPINESS_WEIGHTS, POPULATION, type HappinessFactor } from "./balance";
import type { CityState } from "./CityState";
import type { EmploymentTotals } from "./EmploymentSystem";
import type { BuildingSim, FactorSummary, Household } from "./state";

export const FACTORS = Object.keys(HAPPINESS_WEIGHTS) as HappinessFactor[];

export const FACTOR_NAMES: Record<HappinessFactor, string> = {
  housing: "Konut",
  jobs: "İş",
  electricity: "Elektrik",
  water: "Su",
  health: "Sağlık",
  education: "Eğitim",
  safety: "Güvenlik",
  environment: "Çevre",
  social: "Sosyal yaşam",
  economy: "Ekonomi",
  tax: "Vergi yükü",
};

/** Bir faktör düşükken oyuncuya ne yapabileceğini söyleyen kısa açıklama. */
export const FACTOR_ADVICE: Record<HappinessFactor, string> = {
  housing: "Konut niteliği düşük ya da konutun yol bağlantısı yok.",
  jobs: "Çalışabilir sakinlerin bir kısmı işsiz: iş yeri kur, elektrik ve su götür.",
  electricity: "Bazı konutlarda elektrik yok: hat çek ya da üretimi artır.",
  water: "Bazı konutlarda su yok: boru döşe ya da üretimi artır.",
  health: "Sağlık hizmeti eksik ya da hastaneler kapasitesinin üstünde.",
  education: "Okul çağındaki çocuklar ve öğrenciler için okul yetmiyor.",
  safety: "Polis ve itfaiye hizmeti eksik.",
  environment: "Kirlilik var ya da yeşil alan, park ve atık toplama az.",
  social: "Sosyal ve kültürel tesisler (park, kütüphane, meydan …) eksik.",
  economy: "İşsizlik, kentin borcu ya da yüksek ticari vergi ekonomiyi zorluyor.",
  tax: "Konut vergisi yüksek.",
};

/** Kent geneli faktörler (her hane için aynı). */
export interface CityContext {
  economy: number;
  tax: number;
}

/** Konut vergisi memnuniyeti (0–1). */
export function taxSatisfaction(rate: number): number {
  return Math.max(0, Math.min(1, (HAPPINESS.taxZero - rate) / (HAPPINESS.taxZero - HAPPINESS.taxComfort)));
}

export function cityContext(city: CityState, employment: EmploymentTotals, money: number, unlimited: boolean): CityContext {
  const jobs = 1 - Math.min(1, employment.unemploymentRate * HAPPINESS.unemploymentImpact);
  const budget = unlimited || money >= 0 ? 1 : HAPPINESS.debtScore;
  const prices = Math.max(0, city.taxes.commercial - HAPPINESS.commercialTaxComfort) * HAPPINESS.commercialTaxImpact;
  const economy = Math.max(0, Math.min(1, HAPPINESS.economyJobs * jobs + HAPPINESS.economyBudget * budget - prices));
  return { economy, tax: taxSatisfaction(city.taxes.residential) };
}

const FACTOR_COUNT = FACTORS.length;
const WEIGHTS = FACTORS.map((k) => HAPPINESS_WEIGHTS[k]);
const F = Object.fromEntries(FACTORS.map((k, i) => [k, i])) as Record<HappinessFactor, number>;

/**
 * Bir hanenin faktör değerlerini (0–1) `out` dizisine FACTORS sırasıyla yazar. Haneye
 * uygulanmayan faktör NaN olur: çocuğu olmayan hanede eğitim, çalışanı olmayan hanede iş
 * hesaba katılmaz. Saatlik döngü her hane için bunu çağırdığından nesne üretmez.
 */
function writeFactors(h: Household, home: Building, sim: BuildingSim, ctx: CityContext, out: Float64Array): void {
  const a = sim.access;
  const quality = HAPPINESS.housingQuality[home.defId] ?? HAPPINESS.housingQuality.default;
  out[F.housing] = quality * (a && !a.roadAccess ? HAPPINESS.noRoadPenalty : 1);
  out[F.jobs] = h.workers > 0 ? h.jobs.length / h.workers : NaN;
  out[F.electricity] = sim.powered ? 1 : 0;
  out[F.water] = sim.watered ? 1 : 0;
  out[F.health] = a?.service.health ?? 0;
  const learners = h.kids + h.teens + h.students;
  out[F.education] =
    learners === 0 ? NaN : a ? (h.kids * a.service.primary + h.teens * a.service.secondary + h.students * a.service.university) / learners : 0;
  out[F.safety] = a ? a.service.police * HAPPINESS.safetyPolice + a.service.fire * HAPPINESS.safetyFire : 0;
  out[F.environment] = a?.environment ?? HAPPINESS.envBase;
  out[F.social] = a?.service.social ?? 0;
  out[F.economy] = ctx.economy;
  out[F.tax] = ctx.tax;
}

/**
 * Faktörlerin ağırlıklı ortalaması (0–100); NaN olan faktör sayılmaz. Elektrik ya da su
 * yoksa sonuç `HAPPINESS.basicNeedsCap` değerini geçemez: temel ihtiyacı karşılanmayan
 * konutta başka hiçbir şey bunu telafi etmez.
 */
function scoreOfValues(v: Float64Array): number {
  let sum = 0;
  let w = 0;
  for (let i = 0; i < FACTOR_COUNT; i++) {
    const x = v[i];
    if (Number.isNaN(x)) continue;
    sum += WEIGHTS[i] * x;
    w += WEIGHTS[i];
  }
  const score = w > 0 ? (100 * sum) / w : 0;
  if (v[F.electricity] < 1 || v[F.water] < 1) return Math.min(score, HAPPINESS.basicNeedsCap);
  return score;
}

export interface HappinessUpdate {
  /** Huzursuzluğu dolan (taşınacak) haneler. */
  leaving: Household[];
}

/**
 * Mutluluk: her hane için faktörlerden bir hedef hesaplanır, mutluluk her saat hedefe
 * yavaşça yaklaşır (ani sıçrama yok, rastgelelik yok). Mutluluğu eşiğin altındaki hanenin
 * huzursuzluğu birikir; dolunca hane şehirden ayrılır.
 */
export class HappinessSystem {
  ctx: CityContext = { economy: 1, tax: 1 };
  /** Son hesaplanan kent ortalamaları. */
  city: number | null = null;
  target: number | null = null;
  factors: FactorSummary[] = [];

  constructor(private readonly state: CityState) {}

  setContext(ctx: CityContext): void {
    this.ctx = ctx;
  }

  /** Saatlik döngünün tek hanelik karalama dizisi (her çağrıda yeniden yazılır). */
  private readonly scratch = new Float64Array(FACTOR_COUNT);

  targetOf(h: Household): number {
    const home = this.state.world.buildings.get(h.home);
    if (!home) return h.happiness;
    writeFactors(h, home, this.state.sim(home.id), this.ctx, this.scratch);
    return scoreOfValues(this.scratch);
  }

  /** `hours` saatlik ilerleme; `hours = 0` yalnızca özetleri günceller. */
  update(hours: number): HappinessUpdate {
    const state = this.state;
    const leaving: Household[] = [];
    // Faktör başına kişi ağırlıklı toplamlar (FACTORS sırasıyla).
    const sumV = new Float64Array(FACTOR_COUNT);
    const sumN = new Float64Array(FACTOR_COUNT);
    const seen = new Uint8Array(FACTOR_COUNT);
    const v = this.scratch;
    const k = hours > 0 ? 1 - Math.pow(1 - POPULATION.happinessSmoothingPerHour, hours) : 0;
    let pop = 0;
    let hSum = 0;
    let tSum = 0;
    // Konut başına toplama yuvası: hane başına tek arama, nesne üretmeden. Toplamlar hane kimliği
    // sırasıyla birikir (öncekiyle aynı sıra, dolayısıyla bit düzeyinde aynı sonuç).
    const homes = state.index().homes;
    const slotOf = new Map<number, number>();
    for (let i = 0; i < homes.length; i++) slotOf.set(homes[i].id, i);
    const homeV = new Float64Array(homes.length);
    const homeN = new Float64Array(homes.length);
    const homeSim: (BuildingSim | undefined)[] = new Array(homes.length);
    const list = state.householdsById();
    for (const h of list) {
      const slot = slotOf.get(h.home);
      let home: Building | undefined;
      let sim: BuildingSim;
      if (slot !== undefined) {
        home = homes[slot];
        sim = homeSim[slot] ?? (homeSim[slot] = state.sim(home.id));
      } else {
        home = state.world.buildings.get(h.home);
        if (!home) continue;
        sim = state.sim(home.id);
      }
      writeFactors(h, home, sim, this.ctx, v);
      const target = scoreOfValues(v);
      if (hours > 0) {
        h.happiness += (target - h.happiness) * k;
        if (h.happiness < POPULATION.departureHappiness) {
          h.unrest += POPULATION.unrestPerHour * hours * ((POPULATION.departureHappiness - h.happiness) / POPULATION.departureHappiness);
        } else {
          h.unrest = Math.max(0, h.unrest - POPULATION.unrestDecayPerHour * hours);
        }
        if (h.unrest >= 1) leaving.push(h);
      }
      pop += h.size;
      hSum += h.size * h.happiness;
      tSum += h.size * target;
      for (let i = 0; i < FACTOR_COUNT; i++) {
        const x = v[i];
        if (Number.isNaN(x)) continue;
        seen[i] = 1;
        sumV[i] += x * h.size;
        sumN[i] += h.size;
      }
      if (slot !== undefined) {
        homeV[slot] += h.happiness * h.size;
        homeN[slot] += h.size;
      }
    }
    for (let i = 0; i < homes.length; i++) {
      state.sim(homes[i].id).happiness = homeN[i] > 0 ? homeV[i] / homeN[i] : null;
    }
    this.city = pop > 0 ? hSum / pop : null;
    this.target = pop > 0 ? tSum / pop : null;
    this.factors = [];
    for (let i = 0; i < FACTOR_COUNT; i++) {
      if (!seen[i]) continue;
      const factor = FACTORS[i];
      this.factors.push({ factor, value: (100 * sumV[i]) / Math.max(1, sumN[i]), people: sumN[i], weight: HAPPINESS_WEIGHTS[factor] });
    }
    return { leaving };
  }
}

/** Göç çekiciliği ve bileşenleri (0–1). */
export interface Attraction {
  value: number;
  happiness: number;
  jobs: number;
  tax: number;
}

export function attractionOf(city: CityState, happiness: number | null, employment: EmploymentTotals, vacantHomes: number): Attraction {
  const hTerm =
    happiness === null
      ? POPULATION.emptyCityHappinessTerm
      : Math.max(0, Math.min(1, (happiness - ATTRACTION.happinessZero) / (ATTRACTION.happinessFull - ATTRACTION.happinessZero)));
  // Boş işler, işsizlerden ve yeni gelecek sakinlerin tahmini çalışanlarından fazlaysa tam puan.
  const expectedWorkers = vacantHomes * ATTRACTION.workersPerResident;
  const spare = employment.openJobs - employment.unemployed;
  const ratio = expectedWorkers > 0 ? Math.max(0, Math.min(1, spare / expectedWorkers)) : spare > 0 ? 1 : 0;
  const jobs = ATTRACTION.jobsFloor + (1 - ATTRACTION.jobsFloor) * ratio;
  const tax = taxSatisfaction(city.taxes.residential);
  const value = Math.sqrt(hTerm) * jobs * (ATTRACTION.taxFloor + (1 - ATTRACTION.taxFloor) * tax);
  return { value, happiness: hTerm, jobs, tax };
}
