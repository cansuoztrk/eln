import type { Building, World } from "../world/world";
import { UTILITIES } from "./balance";
import type { CityState } from "./CityState";
import { NetworkSystem } from "./NetworkSystem";
import type { BuildingProfile } from "./profile";
import type { WaterTotals } from "./state";

/**
 * Su: arıtma tesisi ve pompa üretir (m³/gün); borular ve yapılar iletir. Su deposu
 * üretimin fazlasını saklar, üretim yetmediğinde şebekeyi besler; saatte en fazla
 * kapasitesinin `UTILITIES.storageRatePerHour` oranı kadar dolar ya da boşalır.
 * Elektrikten bağımsızdır; yalnızca elektrikle çalışan tesisler (pompa, arıtma, depo)
 * üzerinden bilerek bağlanır.
 */
export class WaterSystem extends NetworkSystem {
  readonly kind = "water" as const;
  stored = 0;
  storageCapacity = 0;

  layer(world: World): Uint8Array {
    return world.pipes;
  }

  demandOf(p: BuildingProfile): number {
    return p.waterDemand;
  }

  productionOf(p: BuildingProfile): number {
    return p.waterProduction;
  }

  override isStorage(p: BuildingProfile): boolean {
    return p.waterStorage > 0;
  }

  /** Bu saat depolardan çekilebilecek su, günlük üretim birimiyle (m³/gün), bileşen başına. */
  storageSupply(city: CityState, towers: readonly Building[], net: (b: Building) => number, working: ReadonlySet<number>): Map<number, number> {
    const extra = new Map<number, number>();
    for (const b of towers) {
      if (!working.has(b.id)) continue;
      const n = net(b);
      if (n < 0) continue;
      const cap = city.profileOf(b).waterStorage;
      const s = city.sim(b.id).stored;
      const hourly = Math.min(s, cap * UTILITIES.storageRatePerHour);
      if (hourly > 0) extra.set(n, (extra.get(n) ?? 0) + hourly * 24);
    }
    return extra;
  }

  /**
   * Bir saatlik depo akışı: üretim fazlası depolara dolar, açık depolardan karşılanır.
   * Yalnızca zaman ilerlerken (saatlik adımda) çağrılır.
   */
  flowHour(city: CityState, towers: readonly Building[], net: (b: Building) => number, working: ReadonlySet<number>): void {
    const alloc = this.allocation;
    if (!alloc) return;
    const production = new Map<number, number>();
    // Dağıtıma giren (çalışan) üreticilerin toplam üretimi, bileşen başına.
    for (const id of alloc.output.keys()) {
      const b = city.world.buildings.get(id);
      if (!b) continue;
      const n = net(b);
      if (n >= 0) production.set(n, (production.get(n) ?? 0) + this.productionOf(city.profileOf(b)));
    }
    const byNet = new Map<number, Building[]>();
    for (const b of towers) {
      if (!working.has(b.id)) continue;
      const n = net(b);
      if (n < 0) continue;
      let l = byNet.get(n);
      if (!l) byNet.set(n, (l = []));
      l.push(b);
    }
    for (const [n, list] of byNet) {
      const used = alloc.nets.get(n)?.served ?? 0;
      const prod = production.get(n) ?? 0;
      // m³/gün → bu saatin hacmi
      let delta = (prod - used) / 24;
      for (const b of list) {
        if (Math.abs(delta) < 1e-9) break;
        const cap = city.profileOf(b).waterStorage;
        const s = city.sim(b.id);
        const rate = cap * UTILITIES.storageRatePerHour;
        if (delta > 0) {
          const fill = Math.min(delta, rate, cap - s.stored);
          s.stored += fill;
          delta -= fill;
        } else {
          const draw = Math.min(-delta, rate, s.stored);
          s.stored -= draw;
          delta += draw;
        }
      }
    }
  }

  summarizeWater(city: CityState, list: readonly Building[], net: (b: Building) => number, working: ReadonlySet<number>): WaterTotals {
    const base = this.summarize(city, list, net, working);
    let stored = 0;
    let storageCapacity = 0;
    for (const b of list) {
      const cap = city.profileOf(b).waterStorage;
      if (cap <= 0) continue;
      storageCapacity += cap;
      stored += city.sim(b.id).stored;
    }
    this.stored = stored;
    this.storageCapacity = storageCapacity;
    return { ...base, stored, storageCapacity };
  }
}
