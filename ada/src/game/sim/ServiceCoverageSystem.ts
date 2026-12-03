import type { ServiceType } from "../catalog/buildings";
import { accessWeight, reachFrom, roadTilesWithin, serviceLimitMinutes } from "../transport/accessibility";
import type { TransportNetwork } from "../transport/TransportNetwork";
import type { Building } from "../world/world";
import { HAPPINESS, SERVICES } from "./balance";
import type { CityState } from "./CityState";
import { staffRatio } from "./EmploymentSystem";
import type { HomeAccess, ServiceTotals } from "./state";

export const SERVICE_TYPES: readonly ServiceType[] = ["health", "primary", "secondary", "university", "police", "fire", "social", "waste"];

export const SERVICE_NAMES: Record<ServiceType, string> = {
  health: "Sağlık",
  primary: "İlkokul",
  secondary: "Lise",
  university: "Üniversite",
  police: "Güvenlik (polis)",
  fire: "İtfaiye",
  social: "Sosyal ve kültür",
  waste: "Atık toplama",
};

/** Hizmetin kime yönelik olduğu (yük hesabı). */
export const SERVICE_AUDIENCE: Record<ServiceType, string> = {
  health: "bütün sakinler",
  primary: "ilkokul çağındaki çocuklar",
  secondary: "lise çağındaki gençler",
  university: "üniversite öğrencileri",
  police: "bütün sakinler",
  fire: "bütün sakinler",
  social: "bütün sakinler",
  waste: "bütün sakinler",
};

/** Bir konuttaki ihtiyaç sahibi kişiler. */
export interface HomeDemand {
  people: number;
  kids: number;
  teens: number;
  students: number;
}

function demandFor(type: ServiceType, d: HomeDemand): number {
  switch (type) {
    case "primary":
      return d.kids;
    case "secondary":
      return d.teens;
    case "university":
      return d.students;
    default:
      return d.people;
  }
}

/** Kapasite/yük oranı yük yokken: hizmet alanındaki herkes tam erişir. */
const FREE_RATIO = 1e6;

/**
 * Bir hizmet yapısının yol üzerinden ulaştığı konutlar. Süre sınırı hizmet yarıçapından
 * (`serviceLimitMinutes`) gelir; süre serbest akıştaki otomobil süresidir (tıkanıklık hizmet
 * kapsamını gün içinde dalgalandırmasın diye). Köprü yolun parçasıdır, kapsamı genişletir;
 * feribot acil ve kamu hizmetlerine sayılmaz (hizmetler yalnızca yoldan gider).
 */
export interface ServiceReach {
  service: number;
  limit: number;
  /** Hizmet yapısının yola bağlı bir girişi var mı. */
  roadAccess: boolean;
  /** Ulaşılan konutlar (kimlik sırasıyla), süreleri (dk), yol uzunlukları (m) ve erişim ağırlıkları. */
  homes: number[];
  times: number[];
  meters: number[];
  weights: number[];
}

/**
 * Hizmet kapsamı (iki adımlı yüzen alan yöntemi, yol süresiyle ağırlıklı):
 * 1. Her çalışan hizmet yapısı için oran = etkin kapasite / ulaştığı ihtiyaç sahibi nüfus
 *    (konut başına erişim ağırlığıyla).
 * 2. Her konutun erişimi = kendisine ulaşan yapıların oran × ağırlık toplamı (en fazla 1).
 * Kapasitesinin üstünde yüklenen yapının oranı 1'in altına düşer: memnuniyet azalır.
 * Etkin kapasite personel oranıyla ölçeklenir (bkz. `SERVICES.minStaffEffect`).
 * Kimin kime ulaştığı (`ServiceReach`) yalnızca yol, köprü ya da yapı listesi değişince
 * yeniden hesaplanır; saatlik adım yalnızca yük ve oranları günceller.
 */
export class ServiceCoverageSystem {
  totals: ServiceTotals[] = [];
  private readonly greenCache = new Map<number, number>();
  private readonly reach = new Map<number, ServiceReach>();
  private reachValid = false;

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
  ) {}

  /** Ağaçlar ya da zemin değişti. */
  invalidateSurroundings(): void {
    this.greenCache.clear();
  }

  /** Yol, köprü ya da yapı listesi değişti: erişim listeleri yeniden hesaplanır. */
  invalidateReach(): void {
    this.reachValid = false;
  }

  private ensureReach(): void {
    if (this.reachValid) return;
    this.reachValid = true;
    this.reach.clear();
    const city = this.city;
    const idx = city.index();
    const homeIds = new Set(idx.homes.map((h) => h.id));
    for (const s of idx.services) {
      const p = city.profileOf(s);
      if (!p.serviceType || p.serviceRadius <= 0) continue;
      this.reach.set(s.id, this.computeReach(s, p.serviceRadius, (id) => homeIds.has(id)));
    }
  }

  private computeReach(s: Building, radius: number, accept: (id: number) => boolean): ServiceReach {
    const limit = serviceLimitMinutes(radius);
    const root = this.net.access(s);
    const out: ServiceReach = { service: s.id, limit, roadAccess: !!root, homes: [], times: [], meters: [], weights: [] };
    if (!root) return out;
    const { entries } = reachFrom(this.net, root, this.net.free, limit, accept);
    for (const e of entries) {
      out.homes.push(e.id);
      out.times.push(e.time);
      out.meters.push(e.meters);
      out.weights.push(accessWeight(e.time, limit));
    }
    return out;
  }

  /** Bir hizmet yapısının ulaştığı konutlar (arayüz: seçili hizmetin kapsamı). */
  reachOf(serviceId: number): ServiceReach | null {
    this.ensureReach();
    return this.reach.get(serviceId) ?? null;
  }

  homeDemand(homeId: number): HomeDemand {
    const d: HomeDemand = { people: 0, kids: 0, teens: 0, students: 0 };
    for (const h of this.city.householdsIn(homeId)) {
      d.people += h.size;
      d.kids += h.kids;
      d.teens += h.teens;
      d.students += h.students;
    }
    return d;
  }

  /** Hizmet yapısının etkin kapasitesi (çalışmıyorsa 0). */
  effectiveCapacity(b: Building): number {
    const city = this.city;
    const s = city.sims.get(b.id);
    if (!s?.active) return 0;
    const p = city.profileOf(b);
    const staff = staffRatio(city, b);
    return p.serviceCapacity * (SERVICES.minStaffEffect + (1 - SERVICES.minStaffEffect) * staff);
  }

  update(): void {
    this.ensureReach();
    const city = this.city;
    const idx = city.index();
    const homes = idx.homes;
    const H = homes.length;
    const demands: HomeDemand[] = homes.map((h) => this.homeDemand(h.id));
    const homeIndex = new Map<number, number>();
    for (let i = 0; i < H; i++) homeIndex.set(homes[i].id, i);
    const T = SERVICE_TYPES.length;
    const typeIndex = new Map(SERVICE_TYPES.map((t, i) => [t, i] as const));
    const access = new Float64Array(T * H);
    const nearest = new Float64Array(T * H).fill(Infinity);
    const park = new Uint8Array(H);
    const parkIds = new Set(SERVICES.parkBuildings);
    const totals: ServiceTotals[] = SERVICE_TYPES.map((type) => ({ type, buildings: 0, capacity: 0, load: 0, needed: 0, covered: 0 }));

    // 1. adım: yük ve oran; 2. adım: erişim
    for (const s of idx.services) {
      const p = city.profileOf(s);
      const type = p.serviceType;
      if (!type) continue;
      const ti = typeIndex.get(type)!;
      const sim = city.sim(s.id);
      const cap = this.effectiveCapacity(s);
      totals[ti].buildings++;
      totals[ti].capacity += cap;
      const r = this.reach.get(s.id);
      let load = 0;
      if (cap > 0 && r) {
        for (let k = 0; k < r.homes.length; k++) {
          const i = homeIndex.get(r.homes[k]);
          if (i !== undefined) load += demandFor(type, demands[i]) * r.weights[k];
        }
      }
      sim.serviceLoad = load;
      sim.serviceCapacity = cap;
      sim.serviceRatio = cap <= 0 ? 0 : load > 0 ? cap / load : FREE_RATIO;
      totals[ti].load += load;
      if (cap <= 0 || !r) continue;
      const isPark = parkIds.has(s.defId);
      for (let k = 0; k < r.homes.length; k++) {
        const i = homeIndex.get(r.homes[k]);
        if (i === undefined) continue;
        access[ti * H + i] += sim.serviceRatio * r.weights[k];
        if (r.times[k] < nearest[ti * H + i]) nearest[ti * H + i] = r.times[k];
        if (isPark) park[i] = 1;
      }
    }

    // Kirlilik (havadan, kuş uçuşu) ve çevre
    for (let i = 0; i < H; i++) {
      const home = homes[i];
      const hs = city.sim(home.id);
      const service = {} as Record<ServiceType, number>;
      const serviceTime: Partial<Record<ServiceType, number>> = {};
      for (let t = 0; t < T; t++) {
        const v = Math.min(1, access[t * H + i]);
        service[SERVICE_TYPES[t]] = v;
        if (nearest[t * H + i] < Infinity) serviceTime[SERVICE_TYPES[t]] = nearest[t * H + i];
        const need = demandFor(SERVICE_TYPES[t], demands[i]);
        totals[t].needed += need;
        if (v >= SERVICES.coveredThreshold) totals[t].covered += need;
      }
      const cx = home.x + home.w / 2;
      const cz = home.z + home.d / 2;
      let pollution = 0;
      for (const b of idx.polluters) {
        if (!city.sims.get(b.id)?.active) continue;
        const pol = city.profileOf(b).pollution!;
        const dx = b.x + b.w / 2 - cx;
        const dz = b.z + b.d / 2 - cz;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < pol.radius) pollution += pol.amount * (1 - d / pol.radius);
      }
      pollution = Math.min(1, pollution);
      const green = this.green(home);
      const hasPark = park[i] === 1;
      const environment = Math.max(
        0,
        Math.min(1, HAPPINESS.envBase + HAPPINESS.envWaste * service.waste + HAPPINESS.envGreen * green + (hasPark ? HAPPINESS.envPark : 0) - pollution),
      );
      const a: HomeAccess = { service, serviceTime, environment, pollution, green, park: hasPark, roadAccess: this.net.access(home) !== null };
      hs.access = a;
    }
    this.totals = totals;
  }

  /** Konutun çevresindeki ağaçlar (önbellekli). */
  private green(home: Building): number {
    const hit = this.greenCache.get(home.id);
    if (hit !== undefined) return hit;
    const world = this.city.world;
    const r = HAPPINESS.greenRadius;
    const cx = home.x + home.w / 2;
    const cz = home.z + home.d / 2;
    let trees = 0;
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (!world.inBounds(x, z)) continue;
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        if (dx * dx + dz * dz > r * r) continue;
        trees += world.treeCount[world.idx(x, z)];
      }
    }
    const green = Math.min(1, trees / HAPPINESS.greenTrees);
    this.greenCache.set(home.id, green);
    return green;
  }

  /**
   * Haritanın her karesi için bir hizmetin erişim değeri (0–1): bilgi katmanı için. Hizmetin
   * yol üzerinden ulaştığı yol kareleri ve konutların alanı boyanır (ağırlık × oran); yolun
   * ulaşmadığı yer boş kalır.
   */
  field(type: ServiceType): Float32Array {
    this.ensureReach();
    const city = this.city;
    const world = city.world;
    const W = world.width;
    const out = new Float32Array(W * world.height);
    for (const s of city.index().services) {
      const p = city.profileOf(s);
      if (p.serviceType !== type) continue;
      const ratio = Math.min(1, city.sims.get(s.id)?.serviceRatio ?? 0);
      const r = this.reach.get(s.id);
      if (ratio <= 0 || !r || !r.roadAccess) continue;
      const root = this.net.access(s)!;
      const limit = r.limit;
      const { tree } = reachFrom(this.net, root, this.net.free, limit, () => false);
      roadTilesWithin(this.net, tree, this.net.free, limit, (tile, t) => {
        out[tile] += ratio * accessWeight(t, limit);
      });
      for (let k = 0; k < r.homes.length; k++) {
        const h = world.buildings.get(r.homes[k]);
        if (!h) continue;
        for (let z = h.z; z < h.z + h.d; z++) for (let x = h.x; x < h.x + h.w; x++) out[z * W + x] += ratio * r.weights[k];
      }
    }
    for (let i = 0; i < out.length; i++) if (out[i] > 1) out[i] = 1;
    return out;
  }
}
