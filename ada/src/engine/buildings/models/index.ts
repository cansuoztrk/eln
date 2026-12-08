import type { BuildingDef } from "../../../game/catalog/buildings";
import type { Rotation } from "../../../game/core/math";
import { Rng } from "../../../game/core/rng";
import { SEA_LEVEL, type World } from "../../../game/world/world";
import { ModelBuilder, type ModelFn } from "../kit";
import * as air from "./air";
import * as commercial from "./commercial";
import * as energy from "./energy";
import * as publicModels from "./public";
import * as rail from "./rail";
import * as residential from "./residential";
import * as social from "./social";
import * as transport from "./transport";

/** Katalogdaki her yapı kimliği → model fonksiyonu. */
export const MODELS: Readonly<Record<string, ModelFn>> = {
  house: residential.house,
  apartment: residential.apartment,
  luxury: residential.luxury,
  skyscraper: residential.skyscraper,
  villa: residential.villa,
  housing_block: residential.housing_block,

  shop: commercial.shop,
  mall: commercial.mall,
  restaurant: commercial.restaurant,
  cafe: commercial.cafe,
  office: commercial.office,
  business_center: commercial.business_center,
  hotel: commercial.hotel,

  town_hall: publicModels.town_hall,
  hospital: publicModels.hospital,
  fire_station: publicModels.fire_station,
  police: publicModels.police,
  primary_school: publicModels.primary_school,
  high_school: publicModels.high_school,
  university: publicModels.university,
  library: publicModels.library,
  courthouse: publicModels.courthouse,

  ferry_terminal: transport.ferry_terminal,
  port: transport.port,
  bus_stop: transport.bus_stop,
  metro_station: transport.metro_station,
  airport: transport.airport,

  tram_stop: rail.tram_stop,
  tram_station: rail.tram_station,
  tram_depot: rail.tram_depot,
  metro_entrance: rail.metro_entrance,
  metro_transfer: rail.metro_transfer,
  metro_depot: rail.metro_depot,
  train_station: rail.train_station,
  intercity_station: rail.intercity_station,
  hsr_station: rail.hsr_station,
  rail_depot: rail.rail_depot,

  air_terminal: air.air_terminal,
  aircraft_stand: air.aircraft_stand,
  atc_tower: air.atc_tower,

  park: social.park,
  beach: social.beach,
  stadium: social.stadium,
  sports_hall: social.sports_hall,
  cinema: social.cinema,
  museum: social.museum,
  amusement: social.amusement,
  plaza: social.plaza,

  power_plant: energy.power_plant,
  solar_farm: energy.solar_farm,
  wind_turbine: energy.wind_turbine,
  water_treatment: energy.water_treatment,
  waste: energy.waste,
  water_tower: energy.water_tower,
  water_pump: energy.water_pump,
};

export interface ModelPlacement {
  x: number;
  z: number;
  rot: Rotation;
  level: number;
  seed: number;
  baseHeight: number;
}

/** Yapının dönmüş alan boyutu (x, z kare sayısı). */
export function rotatedSize(def: BuildingDef, rot: Rotation): [number, number] {
  return rot % 2 === 0 ? [def.size[0], def.size[1]] : [def.size[1], def.size[0]];
}

/**
 * Bir yapının modelini dünya koordinatlarında kurar.
 * `origin` verilirse model o noktaya göre (önizleme için) kurulur.
 */
export function buildModel(
  def: BuildingDef,
  p: ModelPlacement,
  world: World,
  origin?: { x: number; y: number; z: number },
): ModelBuilder {
  const fn = MODELS[def.id];
  if (!fn) throw new Error(`Model bulunamadı: ${def.id}`);
  const [w, d] = rotatedSize(def, p.rot);
  const builder = new ModelBuilder(p.seed);
  const cx = p.x + w / 2;
  const cz = p.z + d / 2;
  if (origin) builder.setTransform(cx - origin.x, p.baseHeight - origin.y, cz - origin.z, p.rot);
  else builder.setTransform(cx, p.baseHeight, cz, p.rot);
  let minH = p.baseHeight;
  for (let j = p.z; j <= p.z + d; j++) {
    for (let i = p.x; i <= p.x + w; i++) {
      if (i < 0 || j < 0 || i > world.width || j > world.height) continue;
      minH = Math.min(minH, world.heights[world.vidx(i, j)]);
    }
  }
  fn(builder, {
    w: def.size[0],
    d: def.size[1],
    level: p.level,
    seed: p.seed,
    rng: new Rng(p.seed),
    plinth: Math.max(0, p.baseHeight - minH),
    waterY: SEA_LEVEL - p.baseHeight,
  });
  return builder;
}
