import type { TransportNetwork } from "../transport/TransportNetwork";
import type { Building } from "../world/world";
import { TRANSPORT } from "./balance";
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
  /** İşsiz olup yol/hat ile hiçbir çalışan iş yerine ulaşamayan çalışanlar (son eşleştirme). */
  unreachable: number;
}

/**
 * Toplu taşımanın iş eşleştirmesine katkısı (`TransitSystem`: otobüs, feribot ve raylı hatların ortak
 * durak ağı; uçuşlar dahil değil). Yol ağı tek başına bir adadan ötekine ulaşmaz; feribot hattı ulaşır.
 */
export interface TransitAccess {
  /** Evden yürüme + hat + yürümeyle `limit` dakikada ulaşılan yapılar (süreye göre artan sırada). */
  candidates(home: Building, limit: number, isTarget: (id: number) => boolean): { id: number; time: number }[];
  /** İki yapı arasında, süre sınırı olmadan, toplu taşımayla bir bağlantı var mı. */
  connects(a: Building, b: Building): boolean;
}

/**
 * İstihdam. Her yetişkin çalışan, çalışır durumdaki (elektriği ve suyu olan) iş yerleri
 * içinde **yolculuk süresi** en kısa olan boş işe yerleşir: yol ağı üzerinde otomobil süresi
 * (dünün tıkanıklığıyla) ya da toplu taşıma hatlarıyla kapı kapıya süre; hangisi kısaysa.
 * En fazla `TRANSPORT.maxCommuteMinutes` dakikalık iş kabul edilir. Aynı iş iki kez
 * verilmez, iş yerinin kapasitesi aşılmaz; yolu olmayan evden kimse işe gidemez ("ışınlanma"
 * yoktur).
 *
 * Ulaşamayan çalışan: işsiz kalır ve "işe ulaşamayan" sayılır (evinin yolu yok ya da yol/hat
 * ile ulaşılabilen hiçbir çalışan iş yeri yok). Yol ya da hat değişip mevcut işine bağlantı
 * tamamen koparsa işini bırakır; yalnızca yolculuğu uzadıysa işini korur. Eşleştirme her saat
 * değil, yalnızca bir şey değişince (boş iş açıldı, yol/hat değişti, tıkanıklık çarpanları
 * güncellendi, hane taşındı) yeniden yapılır; değişiklik yoksa sonucu zaten aynıdır.
 * Çalışmayan bir iş yeri personelini korur ama yeni kimseyi işe almaz.
 */
export class EmploymentSystem {
  transit: TransitAccess | null = null;
  /** Son eşleştirmede işsiz kalıp hiçbir işe ulaşamayan çalışanlar. */
  unreachable = 0;
  private pending = true;
  private reachPending = true;

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
  ) {}

  /** İşe yerleştirmeyi değiştirebilecek bir şey oldu: bir sonraki saatte eşleştirme yapılır. */
  markChanged(): void {
    this.pending = true;
  }

  /** Yol ya da hat değişti: mevcut işlere bağlantı da yeniden denetlenir. */
  markReach(): void {
    this.reachPending = true;
    this.pending = true;
  }

  /**
   * Saatlik adım: önce (gerekirse) bağlantısı kopan işler bırakılır, sonra (gerekirse) işsizler
   * yerleştirilir. Dönüş: işini bırakmak zorunda kalan çalışan sayısı.
   */
  update(households: () => readonly Household[]): { released: number; hired: number } {
    let released = 0;
    let hired = 0;
    if (this.reachPending) {
      this.reachPending = false;
      released = this.enforceReach(households());
    }
    if (this.pending) {
      this.pending = false;
      hired = this.assign(households());
    }
    return { released, hired };
  }

  /**
   * Boş işlere yerleştirme (değişiklik olunca bütün hanelerle; göçte yalnızca yeni gelen
   * hanelerle — kısmi liste yalnızca yeni haneler içindir).
   */
  assign(households: readonly Household[]): number {
    const city = this.city;
    const net = this.net;
    const world = city.world;
    const idx = city.index();
    const limit = TRANSPORT.maxCommuteMinutes;
    const free = new Map<number, number>();
    const workComps = new Set<number>();
    for (const b of idx.workplaces) {
      const s = city.sims.get(b.id);
      if (!s?.active) continue;
      const p = net.access(b);
      if (p) workComps.add(p.comp);
      const f = city.profileOf(b).jobsCapacity - s.employees;
      if (f > 0) free.set(b.id, f);
    }
    const isOpen = (id: number) => (free.get(id) ?? 0) > 0;
    const isActiveWork = (id: number) => {
      const b = world.buildings.get(id);
      return !!b && city.profileOf(b).jobsCapacity > 0 && !!city.sims.get(id)?.active;
    };
    let hired = 0;
    let unreachable = 0;
    const exhausted = new Set<number>();
    const cost = net.car;
    for (const h of households) {
      if (h.jobs.length >= h.workers) continue;
      const home = world.buildings.get(h.home);
      if (!home) continue;
      let need = h.workers - h.jobs.length;
      const from = net.access(home);
      const take = (id: number) => {
        let f = free.get(id) ?? 0;
        while (need > 0 && f > 0) {
          f--;
          need--;
          hired++;
          h.jobs.push(id);
          city.sim(id).employees++;
        }
        free.set(id, f);
      };
      if (free.size) {
        const tc = from && this.transit ? this.transit.candidates(home, limit, isOpen) : [];
        let ti = 0;
        const transitUpTo = (t: number) => {
          while (need > 0 && ti < tc.length && tc[ti].time <= t) take(tc[ti++].id);
        };
        if (from && !exhausted.has(from.comp)) {
          const done = net.nearest(from, cost, limit, isOpen, (id, t) => {
            transitUpTo(t);
            if (need > 0) take(id);
            return need > 0 ? "continue" : "stop";
          });
          if (done && need > 0) exhausted.add(from.comp);
        }
        transitUpTo(Infinity);
      }
      if (need > 0) {
        // Hiçbir işe ulaşamıyor mu (kapasiteden bağımsız)?
        const reach = !!from && (workComps.has(from.comp) || (!!this.transit && this.transit.candidates(home, limit, isActiveWork).length > 0));
        if (!reach) unreachable += need;
      }
    }
    // Bütün hanelerle yapılan eşleştirme sayıyı baştan kurar; yalnızca yeni gelen hanelerle yapılan
    // eşleştirme (göç) onları ekler: önceki sayımda yoktular.
    if (households.length === city.households.size) this.unreachable = unreachable;
    else this.unreachable += unreachable;
    return hired;
  }

  /**
   * Bağlantısı tamamen kopan işler bırakılır (yolculuğu uzayan işler korunur). Dönüş: işini
   * bırakan çalışan sayısı.
   */
  enforceReach(households: readonly Household[]): number {
    const city = this.city;
    const world = city.world;
    const net = this.net;
    let released = 0;
    for (const h of households) {
      if (!h.jobs.length) continue;
      const home = world.buildings.get(h.home);
      const hp = home ? net.access(home) : null;
      const keep = h.jobs.filter((j) => {
        const b = world.buildings.get(j);
        if (!b || !home || !hp) return false;
        const jp = net.access(b);
        if (jp && jp.comp === hp.comp) return true;
        return !!this.transit && this.transit.connects(home, b);
      });
      if (keep.length === h.jobs.length) continue;
      for (const j of h.jobs) {
        if (keep.includes(j)) continue;
        const s = city.sims.get(j);
        if (s) s.employees = Math.max(0, s.employees - 1);
      }
      released += h.jobs.length - keep.length;
      h.jobs = keep;
    }
    if (released) this.pending = true;
    return released;
  }

  /** Yıkılan iş yerinin çalışanları işsiz kalır. */
  release(buildingId: number): void {
    this.pending = true;
    for (const h of this.city.households.values()) {
      if (!h.jobs.includes(buildingId)) continue;
      h.jobs = h.jobs.filter((j) => j !== buildingId);
    }
    const s = this.city.sims.get(buildingId);
    if (s) s.employees = 0;
  }

  /** İş kapasitesi azalmışsa fazla çalışanları çıkarır (en son işe girenler önce). */
  enforceCapacity(b: Building): void {
    this.pending = true;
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
    this.pending = true;
    this.reachPending = true;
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
      unreachable: Math.min(this.unreachable, unemployed),
    };
  }
}

/** Personel oranı (0–1); iş kapasitesi olmayan yapılar için 1. */
export function staffRatio(city: CityState, b: Building): number {
  const cap = city.profileOf(b).jobsCapacity;
  if (cap <= 0) return 1;
  return Math.min(1, (city.sims.get(b.id)?.employees ?? 0) / cap);
}
