import { getBuildingDef } from "../game/catalog/buildings";
import type { Game } from "../game/game";
import { airportName, complexOfBuilding } from "../game/transport/airports";
import { stationName } from "../game/transport/stations";

/**
 * Durak, istasyon ya da havalimanı yapısının arayüzdeki adı: istasyonlar bölge adı ve sırasıyla
 * ("Kuzey 2"), havalimanı yapıları bağlı oldukları havalimanının adıyla, öbürleri yapı türünün adıyla.
 */
export function placeName(game: Game, id: number): string {
  const b = game.world.buildings.get(id);
  if (!b) return "—";
  const def = getBuildingDef(b.defId);
  if (def.air) {
    const list = game.sim.transport.airports();
    const cx = complexOfBuilding(list, id);
    return cx ? airportName(game.world, list, cx) : def.name;
  }
  return def.station ? stationName(game.world, b) : def.name;
}
