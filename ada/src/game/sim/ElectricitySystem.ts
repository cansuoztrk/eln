import type { World } from "../world/world";
import { NetworkSystem } from "./NetworkSystem";
import type { BuildingProfile } from "./profile";

/**
 * Elektrik: santral, güneş ve rüzgâr üretir; hat kareleri ve yapılar iletir. Bir bileşenin
 * üretimi talebini karşılamazsa öncelik kuralına göre (bkz. `profile.ts`) en düşük
 * öncelikli ve en son kurulan yapılar kesintiye girer.
 */
export class ElectricitySystem extends NetworkSystem {
  readonly kind = "power" as const;

  layer(world: World): Uint8Array {
    return world.power;
  }

  demandOf(p: BuildingProfile): number {
    return p.electricityDemand;
  }

  productionOf(p: BuildingProfile): number {
    return p.electricityProduction;
  }
}
