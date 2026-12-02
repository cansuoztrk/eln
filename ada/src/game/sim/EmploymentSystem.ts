import type { Building } from "../world/world";
import type { CityState } from "./CityState";
import type { Household } from "./state";

export interface EmploymentTotals {
  /** Çalışabilir nüfus (iş arayan ya da çalışan yetişkinler). */
  workforce: number;
  employed: number;
  unemployed: number;
  /** 0–1 */
  unemploymentRate: number;
  /** Bütün iş yerlerinin toplam iş kapasitesi. */
  jobs: number;
  /** Dolu işler. */
  jobsFilled: number;
  /** Çalışan (aktif) yapılardaki boş işler. */
  openJobs: number;
  /** Personeli eksik çalışan yapı sayısı. */
  understaffed: number;
}

/**
 * İstihdam. Her yetişkin çalışan aynı adadaki, çalışır durumdaki (elektriği ve suyu olan)
 * en yakın boş işe yerleşir. Yol ağı ya da yolculuk hesabı yoktur; uzaklık yapı merkezleri
 * arasındaki düz mesafedir ve yalnızca "hangi iş yeri" seçimini belirler. Çalışmayan bir
 * iş yeri personelini korur ama yeni kimseyi işe almaz.
 */
export class EmploymentSystem {
  constructor(private readonly city: CityState) {}

  /** Boş işlere yerleştirme (saatlik ve yeni gelen haneler için). */
  assign(households: readonly Household[]): number {
    const city = this.city;
    const idx = city.index();
    let hired = 0;
    // Ada başına boş iş listesi (ilk kez gerektiğinde kurulur).
    const open = new Map<number, { b: Building; cx: number; cz: number; free: number }[]>();
    const openFor = (region: number) => {
      let list = open.get(region);
      if (list) return list;
      list = [];
      for (const b of idx.regions.get(region)?.workplaces ?? []) {
        const s = city.sims.get(b.id);
        if (!s?.active) continue;
        const free = city.profileOf(b).jobsCapacity - s.employees;
        if (free > 0) list.push({ b, cx: b.x + b.w / 2, cz: b.z + b.d / 2, free });
      }
      open.set(region, list);
      return list;
    };
    for (const h of households) {
      if (h.jobs.length >= h.workers) continue;
      const home = city.world.buildings.get(h.home);
      if (!home) continue;
      const list = openFor(city.regionOf(home));
      if (!list.length) continue;
      const hx = home.x + home.w / 2;
      const hz = home.z + home.d / 2;
      while (h.jobs.length < h.workers) {
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          if (o.free <= 0) continue;
          const d = (o.cx - hx) * (o.cx - hx) + (o.cz - hz) * (o.cz - hz);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best < 0) break;
        const o = list[best];
        o.free--;
        h.jobs.push(o.b.id);
        city.sim(o.b.id).employees++;
        hired++;
      }
    }
    return hired;
  }

  /** Yıkılan iş yerinin çalışanları işsiz kalır. */
  release(buildingId: number): void {
    for (const h of this.city.households.values()) {
      if (!h.jobs.includes(buildingId)) continue;
      h.jobs = h.jobs.filter((j) => j !== buildingId);
    }
    const s = this.city.sims.get(buildingId);
    if (s) s.employees = 0;
  }

  /** İş kapasitesi azalmışsa fazla çalışanları çıkarır (en son işe girenler önce). */
  enforceCapacity(b: Building): void {
    const cap = this.city.profileOf(b).jobsCapacity;
    const s = this.city.sims.get(b.id);
    if (!s || s.employees <= cap) return;
    const list = [...this.city.households.values()].sort((a, c) => c.id - a.id);
    for (const h of list) {
      while (s.employees > cap && h.jobs.includes(b.id)) {
        h.jobs.splice(h.jobs.lastIndexOf(b.id), 1);
        s.employees--;
      }
      if (s.employees <= cap) break;
    }
  }

  /** Kayıttan gelen ya da artık var olmayan iş yerlerine bağlı işleri temizler. */
  sanitize(): void {
    for (const h of this.city.households.values()) {
      if (h.jobs.length > h.workers) h.jobs.length = h.workers;
      h.jobs = h.jobs.filter((j) => {
        const b = this.city.world.buildings.get(j);
        return !!b && this.city.profileOf(b).jobsCapacity > 0;
      });
    }
  }

  totals(): EmploymentTotals {
    const city = this.city;
    let workforce = 0;
    let employed = 0;
    for (const h of city.households.values()) {
      workforce += h.workers;
      employed += h.jobs.length;
    }
    let jobs = 0;
    let filled = 0;
    let openJobs = 0;
    let understaffed = 0;
    for (const b of city.index().workplaces) {
      const cap = city.profileOf(b).jobsCapacity;
      const s = city.sims.get(b.id);
      const e = s?.employees ?? 0;
      jobs += cap;
      filled += Math.min(cap, e);
      if (s?.active) {
        openJobs += Math.max(0, cap - e);
        if (e < cap) understaffed++;
      }
    }
    const unemployed = Math.max(0, workforce - employed);
    return {
      workforce,
      employed,
      unemployed,
      unemploymentRate: workforce > 0 ? unemployed / workforce : 0,
      jobs,
      jobsFilled: filled,
      openJobs,
      understaffed,
    };
  }
}

/** Personel oranı (0–1); iş kapasitesi olmayan yapılar için 1. */
export function staffRatio(city: CityState, b: Building): number {
  const cap = city.profileOf(b).jobsCapacity;
  if (cap <= 0) return 1;
  return Math.min(1, (city.sims.get(b.id)?.employees ?? 0) / cap);
}
