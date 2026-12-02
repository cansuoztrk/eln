import type { ServiceType } from "../catalog/buildings";
import { buildingHasRoadAccess } from "../rules/placement";
import type { Building, World } from "../world/world";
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
 * Erişilebilirlik modeli: bir hizmet yapısı bir konuta "ulaşabiliyor mu" ve ne ağırlıkla.
 * Şimdilik aynı adada ve hizmet yarıçapı içinde olmak (düz mesafe) yeterlidir; ileride yol
 * ağı mesafesiyle değiştirilebilsin diye tek bir yerde tutulur. Mesafe bir yolculuk süresi
 * değildir ve öyle gösterilmez.
 */
export interface Accessibility {
  reach(world: World, service: Building, radius: number, x: number, z: number, region: number): number;
}

export const EUCLIDEAN_ACCESS: Accessibility = {
  reach(world, service, radius, x, z, region) {
    if (world.region[world.idx(service.x, service.z)] !== region) return 0;
    const dx = service.x + service.w / 2 - x;
    const dz = service.z + service.d / 2 - z;
    return dx * dx + dz * dz <= radius * radius ? 1 : 0;
  },
};

/**
 * Hizmet kapsamı (iki adımlı yüzen alan yöntemi):
 * 1. Her çalışan hizmet yapısı için oran = etkin kapasite / alanındaki ihtiyaç sahibi nüfus.
 * 2. Her konutun erişimi = kendisine ulaşan yapıların oranlarının toplamı (en fazla 1).
 * Kapasitesinin üstünde yüklenen yapının oranı 1'in altına düşer: memnuniyet azalır.
 * Etkin kapasite personel oranıyla ölçeklenir (bkz. `SERVICES.minStaffEffect`).
 */
export class ServiceCoverageSystem {
  totals: ServiceTotals[] = [];
  access: Accessibility = EUCLIDEAN_ACCESS;
  private readonly greenCache = new Map<number, { green: number; road: boolean }>();

  constructor(private readonly city: CityState) {}

  /** Ağaçlar, yollar ya da yapılar değişti. */
  invalidateSurroundings(): void {
    this.greenCache.clear();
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
    const city = this.city;
    const world = city.world;
    const idx = city.index();
    const homes = idx.homes;
    const H = homes.length;
    const demands: HomeDemand[] = homes.map((h) => this.homeDemand(h.id));
    const centers = new Float64Array(H * 2);
    const regions = new Int32Array(H);
    for (let i = 0; i < H; i++) {
      const b = homes[i];
      centers[i * 2] = b.x + b.w / 2;
      centers[i * 2 + 1] = b.z + b.d / 2;
      regions[i] = city.regionOf(b);
    }
    const T = SERVICE_TYPES.length;
    const typeIndex = new Map(SERVICE_TYPES.map((t, i) => [t, i] as const));
    const access = new Float64Array(T * H);
    const totals: ServiceTotals[] = SERVICE_TYPES.map((type) => ({ type, buildings: 0, capacity: 0, load: 0, needed: 0, covered: 0 }));

    // 1. adım: yük ve oran
    const pairs: number[] = [];
    for (const s of idx.services) {
      const p = city.profileOf(s);
      const type = p.serviceType;
      if (!type) continue;
      const ti = typeIndex.get(type)!;
      const sim = city.sim(s.id);
      const cap = this.effectiveCapacity(s);
      totals[ti].buildings++;
      totals[ti].capacity += cap;
      const start = pairs.length;
      let load = 0;
      if (cap > 0) {
        for (let i = 0; i < H; i++) {
          const w = this.access.reach(world, s, p.serviceRadius, centers[i * 2], centers[i * 2 + 1], regions[i]);
          if (w <= 0) continue;
          load += demandFor(type, demands[i]) * w;
          pairs.push(i);
        }
      }
      sim.serviceLoad = load;
      sim.serviceCapacity = cap;
      sim.serviceRatio = cap <= 0 ? 0 : load > 0 ? cap / load : FREE_RATIO;
      totals[ti].load += load;
      // 2. adım: erişim
      for (let k = start; k < pairs.length; k++) access[ti * H + pairs[k]] += sim.serviceRatio;
      pairs.length = start;
    }

    // Kirlilik ve park
    const parkIds = new Set(SERVICES.parkBuildings);
    for (let i = 0; i < H; i++) {
      const home = homes[i];
      const hs = city.sim(home.id);
      const service = {} as Record<(typeof SERVICE_TYPES)[number], number>;
      for (let t = 0; t < T; t++) {
        const v = Math.min(1, access[t * H + i]);
        service[SERVICE_TYPES[t]] = v;
        const need = demandFor(SERVICE_TYPES[t], demands[i]);
        totals[t].needed += need;
        if (v >= SERVICES.coveredThreshold) totals[t].covered += need;
      }
      const cx = centers[i * 2];
      const cz = centers[i * 2 + 1];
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
      let park = false;
      for (const s of idx.services) {
        if (!parkIds.has(s.defId) || !city.sims.get(s.id)?.active) continue;
        if (this.access.reach(world, s, city.profileOf(s).serviceRadius, cx, cz, regions[i]) > 0) {
          park = true;
          break;
        }
      }
      const sur = this.surroundings(home);
      const environment = Math.max(
        0,
        Math.min(1, HAPPINESS.envBase + HAPPINESS.envWaste * service.waste + HAPPINESS.envGreen * sur.green + (park ? HAPPINESS.envPark : 0) - pollution),
      );
      const a: HomeAccess = { service, environment, pollution, green: sur.green, park, roadAccess: sur.road };
      hs.access = a;
    }
    this.totals = totals;
  }

  /** Konutun çevresindeki ağaçlar ve yol bağlantısı (önbellekli). */
  private surroundings(home: Building): { green: number; road: boolean } {
    const hit = this.greenCache.get(home.id);
    if (hit) return hit;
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
    const out = { green: Math.min(1, trees / HAPPINESS.greenTrees), road: buildingHasRoadAccess(world, home) };
    this.greenCache.set(home.id, out);
    return out;
  }

  /** Haritanın her karesi için bir hizmetin erişim değeri (0–1): bilgi katmanı için. */
  field(type: ServiceType): Float32Array {
    const city = this.city;
    const world = city.world;
    const W = world.width;
    const out = new Float32Array(W * world.height);
    for (const s of city.index().services) {
      const p = city.profileOf(s);
      if (p.serviceType !== type) continue;
      const ratio = city.sims.get(s.id)?.serviceRatio ?? 0;
      if (ratio <= 0) continue;
      const r = p.serviceRadius;
      const cx = s.x + s.w / 2;
      const cz = s.z + s.d / 2;
      const region = world.region[world.idx(s.x, s.z)];
      for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(world.height - 1, Math.ceil(cz + r)); z++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
          if (world.region[z * W + x] !== region) continue;
          const dx = x + 0.5 - cx;
          const dz = z + 0.5 - cz;
          if (dx * dx + dz * dz > r * r) continue;
          out[z * W + x] += ratio;
        }
      }
    }
    for (let i = 0; i < out.length; i++) if (out[i] > 1) out[i] = 1;
    return out;
  }
}
