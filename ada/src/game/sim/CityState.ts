import { getBuildingDef } from "../catalog/buildings";
import type { Building, World } from "../world/world";
import { ECONOMY } from "./balance";
import { buildingProfile, type BuildingProfile } from "./profile";
import { SimRng } from "./rng";
import { emptyAccount, newBuildingSim, type BuildingSim, type DaySample, type Household, type HouseholdKind, type MonthAccount, type MonthReport } from "./state";

export interface TaxRates {
  residential: number;
  commercial: number;
}

/** Sıradaki taşınacak hane: konutu ve büyüklüğü önceden seçilir, birikim yetince gelir. */
export interface PendingArrival {
  home: number;
  kind: HouseholdKind;
  size: number;
}

/** Yapıların simülasyon açısından sınıflandırılmış listeleri (kuruluş sırasıyla). */
export interface CityIndex {
  all: Building[];
  homes: Building[];
  workplaces: Building[];
  services: Building[];
  polluters: Building[];
  /** Ada (bölge) → o adadaki konutlar ve iş yerleri. */
  regions: Map<number, { homes: Building[]; workplaces: Building[] }>;
}

/**
 * Şehir simülasyonunun bütün durumu: haneler, yapıların simülasyon kayıtları, vergiler,
 * ay hesabı, raporlar ve geçmiş. Sistemler bu nesneyi okur ve yazar; dünya (`World`)
 * yalnızca okunur. Yapı listesinin tek kaynağı dünyadır.
 */
export class CityState {
  readonly world: World;
  households = new Map<number, Household>();
  nextHouseholdId = 1;
  /** Yapı kimliği → simülasyon kaydı. */
  readonly sims = new Map<number, BuildingSim>();
  /** Konut kimliği → oradaki hanelerin kimlikleri. */
  readonly homeIndex = new Map<number, Set<number>>();
  rng: SimRng;
  taxes: TaxRates = { residential: ECONOMY.defaultResidentialTax, commercial: ECONOMY.defaultCommercialTax };
  /** İçinde bulunulan ayın gelir/gider birikimi. */
  account: MonthAccount = emptyAccount();
  reports: MonthReport[] = [];
  samples: DaySample[] = [];
  /** Son 30 günün gelen/giden kişi sayıları (en yenisi sonda). */
  arrivalsByDay: number[] = [0];
  departuresByDay: number[] = [0];
  /** Son kez bütçe uyarısı verilen ay (aynı ay içinde tekrar uyarmamak için). */
  lastBudgetWarningMonth = -1;
  /** Taşınma birikimi (kişi) ve sıradaki hane. */
  arrivalCredit = 0;
  pendingArrival: PendingArrival | null = null;
  private cachedIndex: CityIndex | null = null;

  constructor(world: World, seed: number) {
    this.world = world;
    this.rng = new SimRng(seed ^ 0x5eed_ada2);
  }

  profileOf(b: Building): BuildingProfile {
    return buildingProfile(getBuildingDef(b.defId), b.level);
  }

  /** Yapı listesi değişti (kuruldu, yıkıldı, yükseltildi): sınıflandırma yeniden yapılır. */
  invalidateIndex(): void {
    this.cachedIndex = null;
  }

  index(): CityIndex {
    if (this.cachedIndex) return this.cachedIndex;
    const all = [...this.world.buildings.values()].sort((a, b) => a.serial - b.serial || a.id - b.id);
    const idx: CityIndex = { all, homes: [], workplaces: [], services: [], polluters: [], regions: new Map() };
    for (const b of all) {
      const p = this.profileOf(b);
      const region = this.regionOf(b);
      let r = idx.regions.get(region);
      if (!r) idx.regions.set(region, (r = { homes: [], workplaces: [] }));
      if (p.residentialCapacity > 0) {
        idx.homes.push(b);
        r.homes.push(b);
      }
      if (p.jobsCapacity > 0) {
        idx.workplaces.push(b);
        r.workplaces.push(b);
      }
      if (p.serviceType) idx.services.push(b);
      if (p.pollution) idx.polluters.push(b);
    }
    this.cachedIndex = idx;
    return idx;
  }

  sim(id: number): BuildingSim {
    let s = this.sims.get(id);
    if (!s) {
      s = newBuildingSim(id);
      this.sims.set(id, s);
    }
    return s;
  }

  regionOf(b: Building): number {
    return this.world.region[this.world.idx(b.x, b.z)];
  }

  /**
   * Bütün haneler kimlik sırasıyla. Kimlikler artarak verildiği ve kayıt kimlik sırasıyla
   * yazıldığı için tablo zaten bu sıradadır; yalnızca denetlenir, gerekirse sıralanır.
   */
  householdsById(): Household[] {
    const list = [...this.households.values()];
    for (let i = 1; i < list.length; i++) if (list[i - 1].id > list[i].id) return list.sort((a, b) => a.id - b.id);
    return list;
  }

  householdsIn(homeId: number): Household[] {
    const ids = this.homeIndex.get(homeId);
    if (!ids) return [];
    const out: Household[] = [];
    for (const id of ids) {
      const h = this.households.get(id);
      if (h) out.push(h);
    }
    return out.sort((a, b) => a.id - b.id);
  }

  addHousehold(h: Household): void {
    this.households.set(h.id, h);
    let set = this.homeIndex.get(h.home);
    if (!set) this.homeIndex.set(h.home, (set = new Set()));
    set.add(h.id);
    const s = this.sim(h.home);
    s.occupants += h.size;
    s.households++;
    for (const j of h.jobs) if (this.world.buildings.has(j)) this.sim(j).employees++;
  }

  removeHousehold(h: Household): void {
    this.households.delete(h.id);
    this.homeIndex.get(h.home)?.delete(h.id);
    const s = this.sims.get(h.home);
    if (s) {
      s.occupants = Math.max(0, s.occupants - h.size);
      s.households = Math.max(0, s.households - 1);
    }
    for (const j of h.jobs) {
      const w = this.sims.get(j);
      if (w) w.employees = Math.max(0, w.employees - 1);
    }
    h.jobs = [];
  }

  /** Haneyi başka bir konuta taşır (iş yerleri korunur). */
  moveHousehold(h: Household, home: number): void {
    this.homeIndex.get(h.home)?.delete(h.id);
    const from = this.sims.get(h.home);
    if (from) {
      from.occupants = Math.max(0, from.occupants - h.size);
      from.households = Math.max(0, from.households - 1);
    }
    h.home = home;
    let set = this.homeIndex.get(home);
    if (!set) this.homeIndex.set(home, (set = new Set()));
    set.add(h.id);
    const to = this.sim(home);
    to.occupants += h.size;
    to.households++;
  }

  /** Türetilmiş sayaçları hanelerden yeniden kurar (yüklemeden sonra). */
  rebuildCounters(): void {
    this.homeIndex.clear();
    for (const s of this.sims.values()) {
      s.occupants = 0;
      s.households = 0;
      s.employees = 0;
    }
    for (const h of this.households.values()) {
      let set = this.homeIndex.get(h.home);
      if (!set) this.homeIndex.set(h.home, (set = new Set()));
      set.add(h.id);
      const s = this.sim(h.home);
      s.occupants += h.size;
      s.households++;
      // İş yerinin kaydı henüz oluşmamış olabilir (yüklemeden hemen sonra): oluşturulur.
      for (const j of h.jobs) if (this.world.buildings.has(j)) this.sim(j).employees++;
    }
  }

  /** Yıkılan yapının simülasyon kaydını siler. */
  dropSim(id: number): void {
    this.sims.delete(id);
    this.homeIndex.delete(id);
  }

  population(): number {
    let n = 0;
    for (const h of this.households.values()) n += h.size;
    return n;
  }
}
