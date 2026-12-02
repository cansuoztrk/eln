import type { Building } from "../world/world";
import { POPULATION } from "./balance";
import type { CitizenSystem } from "./CitizenSystem";
import type { CityState } from "./CityState";
import type { Household } from "./state";

export interface HousingTotals {
  population: number;
  households: number;
  capacity: number;
  vacant: number;
  /** Elektriği ve suyu olan konutlardaki boş yer (taşınmaya açık). */
  vacantReady: number;
  homes: number;
  /** En az bir hanenin oturduğu konut. */
  settled: number;
  emptyHomes: number;
  /** 0–1 */
  occupancy: number;
}

export interface ArrivalBatch {
  people: number;
  households: number;
  homes: number[];
}

export interface DepartureBatch {
  people: number;
  households: number;
}

/**
 * Nüfus. Kişi sayısı konut kapasitesinden gelir ve onu asla aşmaz. Göç saatliktir:
 * elektriği ve suyu olan konutlardaki boş yer × taşınma hızı × çekicilik kadar bir birikim
 * oluşur; birikim sıradaki hanenin büyüklüğüne ulaşınca hane taşınır. Sıradaki hanenin
 * konutu (boş yere göre ağırlıklı) ve büyüklüğü önceden seçilir, böylece büyük aileler de
 * küçükler kadar gelir. Rastgelelik kentin kayıtlı üretecinden gelir: deterministiktir.
 */
export class PopulationSystem {
  constructor(
    private readonly city: CityState,
    private readonly citizens: CitizenSystem,
  ) {}

  capacityOf(b: Building): number {
    return this.city.profileOf(b).residentialCapacity;
  }

  vacancyOf(b: Building): number {
    return Math.max(0, this.capacityOf(b) - (this.city.sims.get(b.id)?.occupants ?? 0));
  }

  /** Yeni hane alabilir mi: elektriği ve suyu var, boş yeri var. */
  isReady(b: Building): boolean {
    const s = this.city.sims.get(b.id);
    return !!s?.active && this.vacancyOf(b) > 0;
  }

  totals(): HousingTotals {
    const city = this.city;
    let capacity = 0;
    let occupants = 0;
    let vacantReady = 0;
    let settled = 0;
    const homes = city.index().homes;
    for (const b of homes) {
      const cap = this.capacityOf(b);
      const s = city.sims.get(b.id);
      const occ = s?.occupants ?? 0;
      capacity += cap;
      occupants += occ;
      if (occ > 0) settled++;
      if (s?.active) vacantReady += Math.max(0, cap - occ);
    }
    return {
      population: occupants,
      households: city.households.size,
      capacity,
      vacant: Math.max(0, capacity - occupants),
      vacantReady,
      homes: homes.length,
      settled,
      emptyHomes: homes.length - settled,
      occupancy: capacity > 0 ? occupants / capacity : 0,
    };
  }

  /**
   * Bir saatlik göç. `attraction` 0–1; `onArrive` yeni haneyi işe yerleştirip mutluluğunu
   * hesaplamak için çağrılır.
   */
  arrivals(attraction: number, hours: number, minutes: number, universityAccess: (home: Building) => number, onArrive: (h: Household) => void): ArrivalBatch {
    const city = this.city;
    const batch: ArrivalBatch = { people: 0, households: 0, homes: [] };
    const ready = city.index().homes.filter((b) => this.isReady(b));
    const vacancies = ready.map((b) => this.vacancyOf(b));
    const total = vacancies.reduce((a, b) => a + b, 0);
    if (total <= 0 || attraction <= 0) {
      city.arrivalCredit = 0;
      city.pendingArrival = null;
      return batch;
    }
    city.arrivalCredit = Math.min(total, city.arrivalCredit + total * POPULATION.arrivalRatePerHour * attraction * hours);
    for (let n = 0; n < POPULATION.maxArrivalsPerHour; n++) {
      let pending = city.pendingArrival;
      if (pending) {
        const i = ready.findIndex((b) => b.id === pending!.home);
        if (i < 0 || vacancies[i] < pending.size) pending = city.pendingArrival = null;
      }
      if (!pending) {
        const i = city.rng.weighted(vacancies);
        if (vacancies[i] <= 0) break;
        const spec = this.citizens.drawSpec(ready[i], vacancies[i]);
        if (!spec) break;
        pending = city.pendingArrival = { home: ready[i].id, kind: spec.kind, size: spec.size };
      }
      if (city.arrivalCredit < pending.size) break;
      const i = ready.findIndex((b) => b.id === pending!.home);
      const home = ready[i];
      const h = this.citizens.create({ kind: pending.kind, size: pending.size }, home, minutes, universityAccess(home));
      city.addHousehold(h);
      onArrive(h);
      city.arrivalCredit -= pending.size;
      city.pendingArrival = null;
      vacancies[i] -= pending.size;
      batch.people += h.size;
      batch.households++;
      if (!batch.homes.includes(home.id)) batch.homes.push(home.id);
    }
    return batch;
  }

  /** Haneler şehirden ayrılır. */
  depart(list: readonly Household[]): DepartureBatch {
    const batch: DepartureBatch = { people: 0, households: 0 };
    for (const h of list) {
      if (!this.city.households.has(h.id)) continue;
      batch.people += h.size;
      batch.households++;
      this.city.removeHousehold(h);
    }
    return batch;
  }

  /**
   * Konut yıkıldı ya da kapasitesi azaldı: haneler aynı adadaki boş konutlara taşınır
   * (önce elektriği ve suyu olanlar, kuruluş sırasıyla); yer yoksa şehirden ayrılır.
   */
  relocate(list: readonly Household[], region: number, exclude: number): { moved: number; departed: DepartureBatch } {
    const city = this.city;
    const homes = (city.index().regions.get(region)?.homes ?? []).filter((b) => b.id !== exclude);
    const ordered = [...homes.filter((b) => city.sims.get(b.id)?.active), ...homes.filter((b) => !city.sims.get(b.id)?.active)];
    let moved = 0;
    const leaving: Household[] = [];
    for (const h of [...list].sort((a, b) => a.id - b.id)) {
      const target = ordered.find((b) => this.vacancyOf(b) >= h.size);
      if (target) {
        city.moveHousehold(h, target.id);
        moved++;
      } else {
        leaving.push(h);
      }
    }
    return { moved, departed: this.depart(leaving) };
  }

  /** Kapasitenin üstündeki haneler (en son gelenler) taşınır ya da ayrılır. */
  enforceCapacity(home: Building): { moved: number; departed: DepartureBatch } {
    const city = this.city;
    const cap = this.capacityOf(home);
    const list = city.householdsIn(home.id).sort((a, b) => b.id - a.id);
    let occ = list.reduce((a, h) => a + h.size, 0);
    const extra: Household[] = [];
    for (const h of list) {
      if (occ <= cap) break;
      extra.push(h);
      occ -= h.size;
    }
    if (!extra.length) return { moved: 0, departed: { people: 0, households: 0 } };
    return this.relocate(extra, city.regionOf(home), home.id);
  }
}

