import type { Building, World } from "../world/world";
import { UTILITIES } from "./balance";
import type { CityState } from "./CityState";
import { allocate, computeComponents, type Allocation, type Components, type Consumer, type NetworkKind, type Producer } from "./networks";
import type { BuildingProfile } from "./profile";
import type { NetworkTotals } from "./state";

export function emptyNetworkTotals(): NetworkTotals {
  return {
    capacity: 0,
    use: 0,
    demand: 0,
    connectedDemand: 0,
    available: 0,
    unconnected: 0,
    unserved: 0,
    without: 0,
    producers: 0,
    consumers: 0,
    networks: 0,
  };
}

/**
 * Elektrik ve su sistemlerinin ortak işleyişi: bağlı bileşenler (yalnızca hat/boru ya da
 * yapı değişince yeniden hesaplanır), üretici/tüketici listeleri ve öncelikli dağıtım.
 */
export abstract class NetworkSystem {
  abstract readonly kind: NetworkKind;
  components: Components | null = null;
  allocation: Allocation | null = null;
  totals: NetworkTotals = emptyNetworkTotals();
  /** İçinde üretici (ya da su deposu) bulunan bileşenler. */
  readonly sourceNets = new Set<number>();

  abstract layer(world: World): Uint8Array;
  abstract demandOf(p: BuildingProfile): number;
  abstract productionOf(p: BuildingProfile): number;
  /** Kaynak sayılan ama üretmeyen yapılar (su deposu). */
  isStorage(_p: BuildingProfile): boolean {
    return false;
  }

  /** Hat/boru ya da yapı yerleşimi değişti. */
  invalidate(): void {
    this.components = null;
  }

  ensure(world: World): Components {
    if (!this.components) this.components = computeComponents(world, this.layer(world), UTILITIES.buildingsConduct);
    return this.components;
  }

  netOf(world: World, b: Building): number {
    return this.ensure(world).tile[world.idx(b.x, b.z)];
  }

  /** Karenin bileşeni (−1: iletken değil). */
  netAt(world: World, x: number, z: number): number {
    if (!world.inBounds(x, z)) return -1;
    return this.ensure(world).tile[world.idx(x, z)];
  }

  consumers(city: CityState, list: readonly Building[], net: (b: Building) => number): Consumer[] {
    const out: Consumer[] = [];
    for (const b of list) {
      const p = city.profileOf(b);
      const demand = this.demandOf(p);
      if (demand <= 0) continue;
      out.push({ id: b.id, demand, priority: p.priority, serial: b.serial, net: net(b) });
    }
    return out;
  }

  producers(city: CityState, list: readonly Building[], net: (b: Building) => number, working: ReadonlySet<number>): Producer[] {
    const out: Producer[] = [];
    for (const b of list) {
      if (!working.has(b.id)) continue;
      const p = city.profileOf(b);
      const capacity = this.productionOf(p);
      if (capacity <= 0) continue;
      out.push({ id: b.id, capacity, cost: p.productionCost, serial: b.serial, net: net(b) });
    }
    return out;
  }

  /** Kaynak içeren bileşenleri işaretler (bağlı değil / yetersiz ayrımı için). */
  markSources(city: CityState, list: readonly Building[], net: (b: Building) => number): void {
    this.sourceNets.clear();
    for (const b of list) {
      const p = city.profileOf(b);
      if (this.productionOf(p) > 0 || this.isStorage(p)) {
        const n = net(b);
        if (n >= 0) this.sourceNets.add(n);
      }
    }
  }

  run(consumers: readonly Consumer[], producers: readonly Producer[], extra?: ReadonlyMap<number, number>): Allocation {
    this.allocation = allocate(consumers, producers, extra);
    return this.allocation;
  }

  /** Dağıtım sonucundan özet. `working`: çalışan üreticiler. */
  summarize(city: CityState, list: readonly Building[], net: (b: Building) => number, working: ReadonlySet<number>): NetworkTotals {
    const t = emptyNetworkTotals();
    const alloc = this.allocation;
    const nets = new Set<number>();
    for (const b of list) {
      const p = city.profileOf(b);
      const prod = this.productionOf(p);
      const demand = this.demandOf(p);
      const n = net(b);
      if (prod > 0) {
        t.producers++;
        if (working.has(b.id)) t.capacity += prod;
        if (n >= 0) nets.add(n);
      }
      if (demand > 0) {
        t.consumers++;
        t.demand += demand;
        if (n >= 0 && this.sourceNets.has(n)) {
          t.connectedDemand += demand;
          if (alloc?.served.has(b.id)) t.use += demand;
          else t.unserved++;
        } else {
          t.unconnected++;
        }
      }
    }
    t.available = Math.max(0, t.capacity - t.use);
    t.without = t.unconnected + t.unserved;
    t.networks = nets.size;
    return t;
  }
}
