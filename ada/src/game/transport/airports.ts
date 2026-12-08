import { type AirFacilityDef } from "../catalog/air";
import { getBuildingDef } from "../catalog/buildings";
import { DIR8_DX, DIR8_DZ, oppositeDir, stepMeters, TRACK_BY_KEY, type TrackMover } from "../catalog/rail";
import type { Building, World } from "../world/world";
import { railState, sideTiles, speedProfile, type RailNetwork, type SpeedProfile } from "./RailNetwork";

/**
 * Havalimanı kompleksleri (Aşama 4.6). Bir havalimanı tek bir yapı değildir: pist ve taksi yolları
 * (havacılık ray türleri) bir hava tarafı ağı oluşturur; bu ağa bağlanan park yerleri, park yerlerine ya
 * da taksi yoluna arka cephesiyle bakan terminaller ve pistlere yakın kontrol kuleleri birlikte bir
 * kompleks olur. Hazır bölgesel havalimanı (`airport`) kendi pisti, park yerleri, terminali ve kulesiyle
 * tek başına bir komplekstir.
 *
 * Çözüm dünyanın saf işlevidir (ray katmanı + yapılar); çalışma durumu (elektrik) ayrıca
 * `complexStatus` ile değerlendirilir.
 */

const RUNWAY = TRACK_BY_KEY.runway.id;
const TAXIWAY = TRACK_BY_KEY.taxiway.id;

/** Bir pist: art arda bağlı, düz bir sıra pist karesi. */
export interface Runway {
  /** Pist kareleri, bir uçtan öbürüne. */
  tiles: number[];
  /** `tiles[0]`'dan son kareye giden yön (0–7). */
  dir: number;
  /** Uzunluk (m): kare sayısı × adım (çaprazda 141,4 m). */
  meters: number;
}

/** Bir park yeri. */
export interface Stand {
  id: number;
  /** Uçağın park yerine girip çıktığı taksi yolu karesi (park yerinin ön cephesinde). */
  entry: number;
  /** Köprülü kapı: bir terminalin hava tarafına bitişik. Değilse yolcular otobüsle taşınır. */
  contact: boolean;
}

export interface AirportComplex {
  /** Kimlik: kompleksteki en küçük terminal (ya da hazır havalimanı) kimliği. */
  id: number;
  /** Hazır bölgesel havalimanı mı (kendi yerleşik pisti ve park yerleri var). */
  regional: boolean;
  /** Hava tarafı ray bileşeni (hazır havalimanında −1). */
  comp: number;
  /** Terminaller (hazır havalimanında yapının kendisi), kimlik sırasıyla. */
  terminals: number[];
  /** Park yerleri (hazır havalimanında boş: yerleşik park yerleri `regionalStands`). */
  stands: Stand[];
  /** Hazır havalimanının yerleşik park yeri sayısı. */
  regionalStands: number;
  /** Pistlere yakın kuleler (hazır havalimanında boş: yerleşik kule). */
  towers: number[];
  runways: Runway[];
  /** En uzun pist (m). */
  longestRunwayM: number;
}

/** Bir kompleksin o anki çalışma durumu (elektriği olan yapılarla). */
export interface ComplexStatus {
  /** Çalışan terminallerin saatlik yolcu kapasitesi (geliş + gidiş). */
  passengersPerHour: number;
  /** Çalışan kulelerin yönettiği pistlerin saatlik hareket kapasitesi (kalkış + iniş). */
  movementsPerHour: number;
  /** Uçakların kullanabileceği park yeri. */
  stands: number;
  /** Köprülü kapı sayısı. */
  contactStands: number;
  /** Kompleksin uçuş yapmasını engelleyen sorunlar (boşsa çalışır). */
  problems: string[];
}

export function airFacilityOf(b: Building | undefined): AirFacilityDef | null {
  return b ? (getBuildingDef(b.defId).air ?? null) : null;
}

function neighbour(world: World, i: number, d: number): number {
  const W = world.width;
  const x = (i % W) + DIR8_DX[d];
  const z = Math.floor(i / W) + DIR8_DZ[d];
  return x >= 0 && z >= 0 && x < W && z < world.height ? z * W + x : -1;
}

/** İki pist karesi `d` yönünde bağlı mı. */
function runwayLinked(world: World, i: number, d: number): boolean {
  if (!world.trackLinked(0, i, d)) return false;
  const j = neighbour(world, i, d);
  return j >= 0 && world.track[j] === RUNWAY;
}

/** Bileşendeki pistler: her eksende art arda bağlı pist kareleri (en az iki kare). */
function runwaysOf(world: World, tiles: readonly number[]): Runway[] {
  const out: Runway[] = [];
  for (const i of tiles) {
    if (world.track[i] !== RUNWAY) continue;
    for (let d = 0; d < 4; d++) {
      // Sıranın başı: geri yönde bağlı pist karesi yok, ileri yönde var.
      if (runwayLinked(world, i, d + 4) || !runwayLinked(world, i, d)) continue;
      const run = [i];
      let cur = i;
      while (runwayLinked(world, cur, d)) {
        cur = neighbour(world, cur, d);
        run.push(cur);
      }
      out.push({ tiles: run, dir: d, meters: run.length * stepMeters(d) });
    }
  }
  return out.sort((a, b) => b.meters - a.meters || a.tiles[0] - b.tiles[0] || a.dir - b.dir);
}

/** Bir yapının kaplamadığı ama kenarına değen kareler: arka cephe (hava tarafı). */
function backTiles(world: World, b: Building): number[] {
  return sideTiles(b, "back")
    .tiles.filter((t) => world.inBounds(t.x, t.z))
    .map((t) => world.idx(t.x, t.z));
}

function frontTileList(world: World, b: Building): number[] {
  return sideTiles(b, "front")
    .tiles.filter((t) => world.inBounds(t.x, t.z))
    .map((t) => world.idx(t.x, t.z));
}

/** Park yerinin taksi yolu girişi (ön cephesinde taksi yolu karesi; yoksa −1). */
export function standEntry(world: World, b: Building): number {
  for (const i of frontTileList(world, b)) if (world.track[i] === TAXIWAY) return i;
  return -1;
}

/** Yapı ile kare arasındaki en kısa kare uzaklığı (Chebyshev). */
function tileGap(world: World, b: Building, i: number): number {
  const x = i % world.width;
  const z = (i - x) / world.width;
  const dx = x < b.x ? b.x - x : x >= b.x + b.w ? x - (b.x + b.w - 1) : 0;
  const dz = z < b.z ? b.z - z : z >= b.z + b.d ? z - (b.z + b.d - 1) : 0;
  return Math.max(dx, dz);
}

/**
 * Dünyadaki havalimanı kompleksleri (kimlik sırasıyla). Terminali olmayan hava tarafı ağları kompleks
 * değildir (park yerleri ve kuleler bir terminale bağlanana kadar boşta kalır).
 */
export function resolveAirports(world: World, rail: RailNetwork): AirportComplex[] {
  const comp = rail.components(0);
  const buildings = [...world.buildings.values()].filter((b) => airFacilityOf(b)).sort((a, b) => a.id - b.id);
  const out: AirportComplex[] = [];
  const standComp = new Map<number, { comp: number; entry: number }>();
  for (const b of buildings) {
    if (airFacilityOf(b)!.kind !== "stand") continue;
    const entry = standEntry(world, b);
    if (entry >= 0) standComp.set(b.id, { comp: comp[entry], entry });
  }
  // Terminaller: arka cephe bağlı bir park yerine ya da taksi yoluna değmeli.
  const byComp = new Map<number, { terminals: number[]; contact: Set<number> }>();
  for (const b of buildings) {
    const air = airFacilityOf(b)!;
    if (air.kind === "regional") {
      out.push({ id: b.id, regional: true, comp: -1, terminals: [b.id], stands: [], regionalStands: air.stands ?? 0, towers: [], runways: [], longestRunwayM: air.runwayM ?? 0 });
      continue;
    }
    if (air.kind !== "terminal") continue;
    let c = -1;
    const contact: number[] = [];
    for (const i of backTiles(world, b)) {
      const occ = world.occupant[i];
      const st = occ ? standComp.get(occ) : undefined;
      if (st) {
        if (c < 0) c = st.comp;
        if (st.comp === c && !contact.includes(occ)) contact.push(occ);
      } else if (world.track[i] === TAXIWAY && c < 0) c = comp[i];
    }
    if (c < 0) continue;
    let entry = byComp.get(c);
    if (!entry) byComp.set(c, (entry = { terminals: [], contact: new Set() }));
    entry.terminals.push(b.id);
    for (const s of contact) entry.contact.add(s);
  }
  for (const [c, entry] of byComp) {
    const tiles: number[] = [];
    for (let i = 0; i < comp.length; i++) if (comp[i] === c) tiles.push(i);
    const runways = runwaysOf(world, tiles);
    const stands: Stand[] = [];
    for (const [id, st] of [...standComp.entries()].sort((a, b) => a[0] - b[0])) {
      if (st.comp === c) stands.push({ id, entry: st.entry, contact: entry.contact.has(id) });
    }
    const runwayTiles = runways.flatMap((r) => r.tiles);
    const towers: number[] = [];
    for (const b of buildings) {
      const air = airFacilityOf(b)!;
      if (air.kind !== "tower") continue;
      const range = air.range ?? 0;
      if (runwayTiles.some((i) => tileGap(world, b, i) <= range)) towers.push(b.id);
    }
    const terminals = [...entry.terminals].sort((a, b) => a - b);
    out.push({
      id: terminals[0],
      regional: false,
      comp: c,
      terminals,
      stands,
      regionalStands: 0,
      towers,
      runways,
      longestRunwayM: runways.length ? runways[0].meters : 0,
    });
  }
  return out.sort((a, b) => a.id - b.id);
}

/** Kompleksin o anki çalışma durumu: elektriği olan terminal ve kulelerle kapasiteler, sorunlar. */
export function complexStatus(world: World, cx: AirportComplex, isActive: (id: number) => boolean): ComplexStatus {
  const problems: string[] = [];
  if (cx.regional) {
    const air = airFacilityOf(world.buildings.get(cx.id))!;
    const on = isActive(cx.id);
    if (!on) problems.push("Havalimanı çalışmıyor (elektriği ya da suyu yok).");
    return {
      passengersPerHour: on ? (air.passengersPerHour ?? 0) : 0,
      movementsPerHour: on ? (air.movementsPerHour ?? 0) : 0,
      stands: cx.regionalStands,
      contactStands: on ? cx.regionalStands : 0,
      problems,
    };
  }
  let pax = 0;
  for (const id of cx.terminals) if (isActive(id)) pax += airFacilityOf(world.buildings.get(id))?.passengersPerHour ?? 0;
  let moves = 0;
  for (const id of cx.towers) if (isActive(id)) moves = Math.max(moves, airFacilityOf(world.buildings.get(id))?.movementsPerHour ?? 0);
  if (!cx.runways.length) problems.push("Hava tarafına bağlı bir pist yok (en az iki kare, düz).");
  if (!cx.stands.length) problems.push("Taksi yoluna bağlı bir park yeri yok.");
  if (!cx.towers.length) problems.push("Pistlere yakın bir kontrol kulesi yok.");
  else if (moves <= 0) problems.push("Kontrol kulesi çalışmıyor (elektriği ya da suyu yok).");
  if (pax <= 0) problems.push("Terminal çalışmıyor (elektriği ya da suyu yok).");
  return { passengersPerHour: pax, movementsPerHour: moves, stands: cx.stands.length, contactStands: cx.stands.filter((s) => s.contact).length, problems };
}

/**
 * Havalimanının okunur adı: bulunduğu bölgenin adı ve "Havalimanı"; aynı bölgede birden fazla havalimanı
 * varsa kimlik sırasıyla numaralanır ("Kuzeyada Havalimanı 2").
 */
export function airportName(world: World, list: readonly AirportComplex[], cx: AirportComplex): string {
  const regionOf = (c: AirportComplex) => {
    const b = world.buildings.get(c.id);
    return b ? world.regionAt(b.x, b.z) : undefined;
  };
  const region = regionOf(cx);
  if (!region) return "Havalimanı";
  let n = 1;
  for (const o of list) if (o.id < cx.id && regionOf(o)?.id === region.id) n++;
  return n > 1 ? `${region.name} Havalimanı ${n}` : `${region.name} Havalimanı`;
}

/** Bir yapının bağlı olduğu kompleks (terminal, park yeri, kule ya da hazır havalimanı); yoksa null. */
export function complexOfBuilding(list: readonly AirportComplex[], id: number): AirportComplex | null {
  for (const cx of list) {
    if (cx.terminals.includes(id) || cx.towers.includes(id) || cx.stands.some((s) => s.id === id)) return cx;
  }
  return null;
}

/** Pistin iki ucundan biri: kalkış yönünde başlangıç karesi ve yönü. */
export function runwayThreshold(r: Runway, reverse: boolean): { tile: number; dir: number } {
  return reverse ? { tile: r.tiles[r.tiles.length - 1], dir: oppositeDir(r.dir) } : { tile: r.tiles[0], dir: r.dir };
}

/** Bir karedeki bağlantı yönleri (taksi yolunda uçağın o kareden gidebileceği yönler). */
export function linkHeadings(world: World, i: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < 8; d++) if (world.trackLinked(0, i, d)) out.push(d);
  return out;
}

/** Taksi rotası: yönlü durumlar ve gerçek hız profili. */
export interface TaxiPath {
  states: number[];
  profile: SpeedProfile;
}

/**
 * Taksi rotası: `from` karesinden (uçak `headings` yönlerinden birine bakarak; park yerinden itilip
 * taksi yoluna hizalanınca) `to` karesine, taksi yolu ve pist boyunca. Uçak geri gidemez; virajlar
 * ray türünün izin verdiği açıyla sınırlıdır. Ulaşılamıyorsa null.
 */
export function taxiPath(world: World, rail: RailNetwork, mover: TrackMover, from: number, headings: readonly number[], to: number): TaxiPath | null {
  if (!headings.length) return null;
  const sources = new Map(headings.map((h) => [railState(from, h), 0] as [number, number]));
  const targets = new Set<number>();
  for (let h = 0; h < 8; h++) targets.add(railState(to, h));
  let best: { cost: number; states: number[] } | null = null;
  // Hedef durumlar kimlik sırasıyla: eşit sürede küçük durum seçilir (belirlenimci).
  for (const [, r] of [...rail.search(0, mover, sources, targets).entries()].sort((a, b) => a[0] - b[0])) {
    if (!best || r.cost < best.cost) best = { cost: r.cost, states: r.states };
  }
  return best ? { states: best.states, profile: speedProfile(world, 0, mover, best.states) } : null;
}
