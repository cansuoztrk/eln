import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { Economy } from "../src/game/economy/economy";
import { Game } from "../src/game/game";
import type { Rotation } from "../src/game/core/math";
import type { Household, HouseholdKind } from "../src/game/sim/state";
import { Terrain } from "../src/game/world/terrain";
import { World, type Building } from "../src/game/world/world";

/**
 * Testler için düz, tek adalı küçük bir dünya: bütün kareler kuru çimen, tek bölge açık.
 * Üretilmiş haritaların rastlantısallığı olmadan simülasyon kuralları denetlenebilir.
 */
export function flatGame(opts: { size?: number; money?: number; unlimited?: boolean; seed?: number; regions?: number } = {}): Game {
  const size = opts.size ?? 48;
  const world = new World(size, size, opts.seed ?? 7);
  world.heights.fill(1);
  world.terrain.fill(Terrain.Grass);
  const regions = opts.regions ?? 1;
  world.regions = [];
  for (let r = 0; r < regions; r++) {
    world.regions.push({ id: r, name: `Ada ${r + 1}`, biome: 0 as World["regions"][number]["biome"], unlocked: true, unlockCost: 0, cx: size / 2, cz: size / 2, isStart: r === 0 });
  }
  // Birden çok bölge: harita dikey şeritlere bölünür (x ekseni).
  if (regions > 1) {
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) world.region[z * size + x] = Math.min(regions - 1, Math.floor((x / size) * regions));
  }
  const economy = new Economy(opts.money ?? 5_000_000, opts.unlimited ?? false);
  return new Game(world, economy, {
    id: "test",
    name: "Test",
    seed: opts.seed ?? 7,
    size: "small",
    difficulty: "balanced",
    createdAt: 0,
    playTimeSec: 0,
  });
}

export function place(game: Game, defId: string, x: number, z: number, rot: Rotation = 0): Building {
  const r = game.placeBuilding(defId, x, z, rot);
  if (!r.ok || !r.building) throw new Error(`${defId} @ ${x},${z}: ${r.message}`);
  return r.building;
}

/** Elektrik hattı ya da su borusu (L biçimli güzergâh). */
export function line(game: Game, kind: "power" | "water", ax: number, az: number, bx: number, bz: number): void {
  const r = game.buildNetwork(kind, ax, az, bx, bz);
  if (!r.ok) throw new Error(`${kind} ${ax},${az} → ${bx},${bz}: ${r.message}`);
}

export function people(game: Game, building: Building): number {
  return game.sim.city.sims.get(building.id)?.occupants ?? 0;
}

/** Yol (L biçimli güzergâh); `type` yol türü (1 şehir yolu, 2 yerel, 3 ana arter, 4 bulvar, 5 otoyol). */
export function road(game: Game, ax: number, az: number, bx: number, bz: number, type: 1 | 2 | 3 | 4 | 5 = 1): void {
  const r = game.buildRoad(ax, az, bx, bz, type);
  if (!r.ok) throw new Error(`yol ${ax},${az} → ${bx},${bz}: ${r.message}`);
}

/** Haritayı x = a..b köşe sütunlarında denize indirir (a..b−1 kareleri tamamen su). */
export function channel(game: Game, a: number, b: number, depth = -1): void {
  const w = game.world;
  for (let j = 0; j <= w.height; j++) for (let i = a; i <= b; i++) w.heights[w.vidx(i, j)] = depth;
}

/** Elektrik ve su: üç rüzgâr türbini (x..x+2, z) ve altında su pompası (x..x+1, z+1..z+2). */
export function utilities(game: Game, x: number, z: number): void {
  place(game, "wind_turbine", x, z);
  place(game, "wind_turbine", x + 1, z);
  place(game, "wind_turbine", x + 2, z);
  place(game, "water_pump", x, z + 1);
}

/**
 * Konuta doğrudan hane ekler (göçü beklemeden). İşe yerleştirme `sim.employment.assign`
 * ya da bir sonraki saat adımıyla yapılır.
 */
export function households(game: Game, home: Building, count: number, opts: { size?: number; workers?: number; kind?: HouseholdKind; kids?: number; teens?: number; students?: number } = {}): Household[] {
  const out: Household[] = [];
  for (let i = 0; i < count; i++) {
    const size = opts.size ?? 2;
    const h: Household = {
      id: game.sim.city.nextHouseholdId++,
      kind: opts.kind ?? 1,
      home: home.id,
      size,
      kids: opts.kids ?? 0,
      teens: opts.teens ?? 0,
      students: opts.students ?? 0,
      workers: opts.workers ?? size,
      jobs: [],
      education: 1,
      happiness: 60,
      unrest: 0,
      since: 0,
    };
    game.sim.city.addHousehold(h);
    out.push(h);
  }
  return out;
}

/** Haneler kimlik sırasıyla (işe yerleştirme bu sırayı ister). */
export function sortedHouseholds(game: Game): Household[] {
  return [...game.sim.city.households.values()].sort((a, b) => a.id - b.id);
}

/**
 * Otobüs koridoru: doğu–batı ana yolu (z = 10, x 5–60). Batıda beş apartman (x 6–15), doğuda
 * beş ofis (x 46–55); batı durağı (10,11) konutların, doğu durağı (51,12) ofislerin önünde,
 * orta durak (30,11) yolun ortasında. Doğu durağı ana yoldan güneye inen kısa bir sapak yolun
 * (x = 50, z 11–13) kenarındadır. Her apartmana `perHome` hane (ikişer çalışan) eklenir.
 */
export function busCorridor(opts: { kind?: HouseholdKind; perHome?: number } = {}): {
  g: Game;
  homes: Building[];
  offices: Building[];
  west: Building;
  east: Building;
  mid: Building;
} {
  const g = flatGame({ size: 64, money: 100_000_000, unlimited: true });
  utilities(g, 2, 2);
  road(g, 5, 10, 60, 10);
  road(g, 50, 11, 50, 13);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 5, 5);
    line(g, kind, 5, 5, 5, 7);
    line(g, kind, 5, 7, 56, 7);
  }
  const homes = [6, 8, 10, 12, 14].map((x) => place(g, "apartment", x, 8));
  const offices = [46, 48, 52, 54, 56].map((x) => place(g, "office", x, 8));
  const west = place(g, "bus_stop", 10, 11, 2);
  const mid = place(g, "bus_stop", 30, 11, 2);
  const east = place(g, "bus_stop", 51, 12, 3);
  g.sim.refresh();
  for (const b of [...homes, ...offices]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  for (const h of homes) households(g, h, opts.perHome ?? 10, { size: 2, workers: 2, kind: opts.kind ?? 1 });
  g.sim.employment.assign(sortedHouseholds(g));
  return { g, homes, offices, west, east, mid };
}

/**
 * Boğaz: x 28–35 deniz, kıyılar alçak. Batı adasında beş apartman (yol x = 25) ve batı iskelesi (26,20);
 * doğu adasında beş ofis, bir itfaiye (yol x = 38) ve doğu iskelesi (36,20). Adalar arasında
 * köprü yok. `island`: boğazın ortasında (x 30–33, z 16–25) bir adacık.
 */
export function ferryStrait(opts: { island?: boolean } = {}): { g: Game; homes: Building[]; offices: Building[]; west: Building; east: Building; fire: Building } {
  const g = flatGame({ size: 64, money: 100_000_000, unlimited: true });
  const w = g.world;
  // Alçak kıyılar (köşe x 24–39): yolun kilitlediği köşeyle deniz dibi arasındaki fark iskelenin
  // düzleştirme sınırında (1,2) kalır.
  for (let j = 0; j <= w.height; j++) for (let i = 24; i <= 39; i++) w.heights[w.vidx(i, j)] = 0.15;
  channel(g, 28, 36);
  if (opts.island) {
    for (let j = 16; j <= 26; j++) for (let i = 30; i <= 34; i++) w.heights[w.vidx(i, j)] = 1;
  }
  // Batı adası
  utilities(g, 2, 2);
  road(g, 25, 10, 25, 30);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 22, 5);
    line(g, kind, 22, 5, 22, 27);
    line(g, kind, 22, 20, 25, 20);
  }
  const homes = [12, 14, 16, 24, 26].map((z) => place(g, "apartment", 23, z, 1));
  const west = place(g, "ferry_terminal", 26, 20, 1);
  // Doğu adası
  utilities(g, 44, 2);
  road(g, 38, 10, 38, 30);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 41, 5, 45, 5);
    line(g, kind, 41, 5, 41, 27);
    line(g, kind, 38, 20, 41, 20);
  }
  const offices = [12, 14, 16, 24, 26].map((z) => place(g, "office", 39, z, 3));
  const fire = place(g, "fire_station", 39, 18, 3);
  const east = place(g, "ferry_terminal", 36, 20, 3);
  g.sim.refresh();
  for (const b of [...homes, ...offices, west, east, fire]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  for (const h of homes) households(g, h, 10, { size: 2, workers: 2, kind: 1 });
  g.sim.employment.assign(sortedHouseholds(g));
  return { g, homes, offices, west, east, fire };
}

/**
 * Raylı koridor (Aşama 4): `busCorridor` kasabası ve aynı yol (z = 10) boyunca, yolla paylaşılan
 * çift hatlı tramvay rayı (x 5–58); batı (12,11) ve doğu (47,11) tramvay durakları, tramvay deposu
 * (20..22, 11..12). Yolun altında z = 11 boyunca metro tüneli (x 5–58): batı (13..14, 11) ve doğu
 * (44..45, 11) metro istasyonları, metro deposu (34..37, 11..12). Elektrik ve su yol boyunca.
 */
export function railCorridor(opts: { perHome?: number } = {}): ReturnType<typeof busCorridor> & {
  tramWest: Building;
  tramEast: Building;
  metroWest: Building;
  metroEast: Building;
} {
  const base = busCorridor({ perHome: opts.perHome });
  const g = base.g;
  for (const kind of ["power", "water"] as const) line(g, kind, 5, 10, 58, 10);
  const tramWest = place(g, "tram_stop", 12, 11, 2);
  const tramEast = place(g, "tram_stop", 47, 11, 2);
  place(g, "tram_depot", 20, 11, 2);
  const metroWest = place(g, "metro_station", 13, 11, 2);
  const metroEast = place(g, "metro_station", 44, 11, 2);
  place(g, "metro_depot", 34, 11, 2);
  for (const [type, z] of [
    [TRACK_BY_KEY.tram.id, 10],
    [TRACK_BY_KEY.metro.id, 11],
  ] as const) {
    const r = g.buildTrack(5, z, 58, z, type);
    if (!r.ok) throw new Error(`ray z=${z}: ${r.message}`);
  }
  g.sim.refresh();
  for (const b of [tramWest, tramEast, metroWest, metroEast]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  return { ...base, tramWest, tramEast, metroWest, metroEast };
}

/**
 * Havalimanı alanı (Aşama 4.6; testte hava yolu biçimi açık olmalı): 20 karelik pist (z = 40, x 8–27;
 * 2.000 m), pistin iki yerinden güneye inen taksi yolları (x = 10 ve x = 25, z 41–44) ve aralarındaki
 * taksi yolu (z = 44). Taksi yolunun güneyinde önleri kuzeye bakan iki park yeri (12..15, 45..46),
 * arkalarına bitişik terminal (12..15, 47..48; ön cephesi güneydeki yola), terminalin yanında iki rüzgâr
 * türbini (16, 47..48), su pompası (17..18, 47..48) ve kule (16, 46): yapılar elektriği ve suyu birbirine
 * taşır. Yol: z = 49 (x 8–30), x = 30 (z 11–48) ve kuzeyde ana yol z = 10 (x 5–40).
 */
export function airField(): { g: Game; terminal: Building; stands: Building[]; tower: Building } {
  const g = flatGame({ size: 64, money: 200_000_000, unlimited: true });
  const T = TRACK_BY_KEY;
  const track = (type: number, ax: number, az: number, bx: number, bz: number) => {
    const r = g.buildTrack(ax, az, bx, bz, type as never);
    if (!r.ok) throw new Error(`ray ${ax},${az} → ${bx},${bz}: ${r.message}`);
  };
  track(T.runway.id, 8, 40, 27, 40);
  track(T.taxiway.id, 10, 40, 10, 44);
  track(T.taxiway.id, 10, 44, 25, 44);
  track(T.taxiway.id, 25, 44, 25, 40);
  const stands = [place(g, "aircraft_stand", 12, 45, 2), place(g, "aircraft_stand", 14, 45, 2)];
  const terminal = place(g, "air_terminal", 12, 47, 0);
  place(g, "wind_turbine", 16, 47);
  place(g, "wind_turbine", 16, 48);
  place(g, "water_pump", 17, 47);
  const tower = place(g, "atc_tower", 16, 46);
  road(g, 5, 10, 40, 10);
  road(g, 30, 11, 30, 48);
  road(g, 8, 49, 30, 49);
  g.sim.refresh();
  for (const b of [terminal, tower]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  return { g, terminal, stands, tower };
}

/**
 * Bütün toplu taşıma türleri bir arada (Aşama 4 kayıt denetimleri): `railCorridor` (otobüs, tramvay,
 * metro; z 5–13) ve metro girişi (16,9); güneyde banliyö rayı (z = 20) ve hızlı tren yolu (z = 26),
 * aralarında yol (z = 23, x 4–59). Yolun kuzeyinde batıdan doğuya banliyö istasyonu (6,21), üç apartman
 * (x 12–17), tren deposu (20,21), banliyö istasyonu (44,21) ve iki ofis (x 48–51); güneyinde hızlı tren
 * garları (6,24) ve (48,24) ile deposu (26,24). Banliyö istasyonu ile hızlı tren garı iki uçta da yolun
 * iki yakasında karşılıklıdır (yürüyerek aktarma). Güneydeki çalışanlar istasyon ve depolar kurulmadan
 * önce doğudaki ofislere yerleşir: işe gidiş yolu 3,5 km (yürüyerek uzun, banliyö ya da hızlı trenle
 * kısa). Doğuda yol x = 60 (z 11–49) ana yolu güneye bağlar; güneyde `airField` düzeninde havalimanı
 * (pist z = 40, terminal yolu z = 49). Raylı bölgenin elektriği ve suyu kendi türbinlerinden
 * (34..36, 17) ve pompasından (34..35, 18..19).
 */
export function transitCity(): ReturnType<typeof railCorridor> & {
  entrance: Building;
  trainWest: Building;
  trainEast: Building;
  hsrWest: Building;
  hsrEast: Building;
  southHomes: Building[];
  southOffices: Building[];
  terminal: Building;
  tower: Building;
  stands: Building[];
} {
  const base = railCorridor();
  const g = base.g;
  const T = TRACK_BY_KEY;
  const track = (type: number, ax: number, az: number, bx: number, bz: number) => {
    const r = g.buildTrack(ax, az, bx, bz, type as never);
    if (!r.ok) throw new Error(`ray ${ax},${az} → ${bx},${bz}: ${r.message}`);
  };
  const entrance = place(g, "metro_entrance", 16, 9, 0);
  road(g, 60, 11, 60, 49);
  road(g, 4, 23, 59, 23);
  track(T.commuter.id, 4, 20, 58, 20);
  track(T.highSpeed.id, 4, 26, 58, 26);
  utilities(g, 34, 17);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 36, 18, 36, 22);
    line(g, kind, 4, 23, 58, 23);
  }
  const southHomes = [12, 14, 16].map((x) => place(g, "apartment", x, 21, 0));
  const southOffices = [48, 50].map((x) => place(g, "office", x, 21, 0));
  g.sim.refresh();
  for (const b of [...southHomes, ...southOffices]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  for (const h of southHomes) households(g, h, 10, { size: 2, workers: 2 });
  g.sim.employment.assign(sortedHouseholds(g));
  const trainWest = place(g, "train_station", 6, 21, 0);
  const trainEast = place(g, "train_station", 44, 21, 0);
  place(g, "rail_depot", 20, 21, 0);
  const hsrWest = place(g, "hsr_station", 6, 24, 2);
  const hsrEast = place(g, "hsr_station", 48, 24, 2);
  place(g, "rail_depot", 26, 24, 2);
  // Havalimanı (`airField` ile aynı düzen).
  track(T.runway.id, 8, 40, 27, 40);
  track(T.taxiway.id, 10, 40, 10, 44);
  track(T.taxiway.id, 10, 44, 25, 44);
  track(T.taxiway.id, 25, 44, 25, 40);
  const stands = [place(g, "aircraft_stand", 12, 45, 2), place(g, "aircraft_stand", 14, 45, 2)];
  const terminal = place(g, "air_terminal", 12, 47, 0);
  place(g, "wind_turbine", 16, 47);
  place(g, "wind_turbine", 16, 48);
  place(g, "water_pump", 17, 47);
  const tower = place(g, "atc_tower", 16, 46);
  road(g, 8, 49, 59, 49);
  g.sim.refresh();
  for (const b of [entrance, trainWest, trainEast, hsrWest, hsrEast, terminal, tower]) {
    if (!g.sim.city.sims.get(b.id)?.active) throw new Error(`${b.defId} #${b.id} çalışmıyor`);
  }
  return { ...base, entrance, trainWest, trainEast, hsrWest, hsrEast, southHomes, southOffices, terminal, tower, stands };
}
