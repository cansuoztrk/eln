import { virtualDestination } from "../catalog/air";
import { getBuildingDef } from "../catalog/buildings";
import { RAIL_VEHICLES, railFamilyOf, TRACK_BY_KEY, type RailModeId } from "../catalog/rail";
import { LINE_VEHICLES, TILE_METERS } from "../catalog/transport";
import { withSuffix } from "../core/turkish";
import { formatNumber } from "../economy/economy";
import { reachFrom, roadTilesWithin } from "../transport/accessibility";
import type { AirEnd } from "../transport/airLines";
import { airportName, complexOfBuilding } from "../transport/airports";
import { LINE_COLORS, type LinePlan } from "../transport/lines";
import { stationName } from "../transport/stations";
import type { Building, World } from "../world/world";
import { TRAFFIC, TRANSIT } from "./balance";
import { Counter, hexToRgb, item, LAYER_COLORS, paintTile, rgba, visible, type InfoLayerData, type LegendItem, type RGBA } from "./layerKit";
import type { InfoLayerId } from "./overlays";
import { RAIL_LAYER_COLORS } from "./railLayers";
import type { Simulation } from "./Simulation";
import { GROUP_COUNT } from "./TransitSystem";

/**
 * Toplu taşıma ağı katmanları (Aşama 4.8): raylı türlerin ağları, havalimanları ve uçuş rotaları,
 * yolcu yoğunluğu ve aktarma merkezleri. Hepsi o anki simülasyon durumundan hesaplanır: raylar,
 * hatların çözümü, durakların yürüme alanı, dünkü hat kayıtları ve güncel yolculuk ataması.
 * Lejanttaki birimsiz sayılar haritada boyanan yapı sayısıdır.
 */

/** Raylı tür → ağ katmanı. */
export const RAIL_NETWORK_LAYERS = {
  tram: "tramLines",
  metro: "metroLines",
  rail: "railLines",
  highSpeedRail: "hsrLines",
} as const satisfies Record<RailModeId, InfoLayerId>;

export const NETWORK_COLORS = {
  /** Aracın kendi rayı ve girebildiği öbür ray türü. */
  track: "#8a94ad",
  trackAlt: "#c5cbd8",
  /** Çalışan hattın uğramadığı istasyon. */
  idleStation: LAYER_COLORS.stopped,
  depot: "#6f7c8c",
  runway: "#f4f1ea",
  taxiway: "#b9b2a0",
  airport: "#ffd166",
  airSide: "#9aa3ad",
  /** Aktarma merkezinde olmayan durak ya da istasyon. */
  plainStop: "#6f7c8c",
  /** Aktarma merkezinin yürüme alanı. */
  hubArea: "#b48cff",
  /** Aktarma merkezlerinin günlük aktarma dilimleri (açıktan koyuya tek renk). */
  hub: ["#e3d1ff", "#b48cff", "#7d4fe0"],
} as const;

/** Yolcu yoğunluğu dilimlerinin üst sınırları (günlük yolcu; son dilim sınırsız). */
export const PASSENGER_EDGES = [100, 1_000, 5_000] as const;
/** Aktarma merkezi dilimlerinin üst sınırları (günlük aktarma; son dilim sınırsız). */
export const HUB_EDGES = [100, 1_000] as const;
/** Lejantta adıyla listelenen en yoğun aktarma merkezi sayısı. */
const HUB_LIST_LIMIT = 5;

function kmOf(tiles: number): number {
  return Math.round((tiles * TILE_METERS) / 100) / 10;
}

/** Değerin dilimi: sınırlar dahil üst sınırlar; sonuncusunun üstü son dilim. */
function bandOf(v: number, edges: readonly number[]): number {
  for (let k = 0; k < edges.length; k++) if (v <= edges[k]) return k;
  return edges.length;
}

/** Dilim adları: "100'e kadar", "100–1.000", "5.000'den çok". */
function bandLabels(edges: readonly number[]): string[] {
  const f = (n: number) => formatNumber(n);
  const out = [`${withSuffix(edges[0], "dative", f(edges[0]))} kadar`];
  for (let k = 1; k < edges.length; k++) out.push(`${f(edges[k - 1])}–${f(edges[k])}`);
  const last = edges[edges.length - 1];
  out.push(`${withSuffix(last, "ablative", f(last))} çok`);
  return out;
}

function lineColor(p: LinePlan): string {
  return LINE_COLORS[p.line.color % LINE_COLORS.length];
}

/** Hattın lejant öğesi: çalışan hat dünkü yolcusuyla, çalışmayan çarpı işaretiyle. */
function lineItem(sim: Simulation, p: LinePlan): LegendItem {
  const day = sim.transit.lastDay.get(p.line.id);
  return item(lineColor(p), p.ok ? p.line.name : `${p.line.name} (çalışmıyor)`, p.ok ? "line" : "cross", p.ok ? Math.round(day?.carried ?? 0) : null, p.ok ? "yolcu/gün" : undefined);
}

function plansOf(sim: Simulation, mode: LinePlan["line"]["mode"]): LinePlan[] {
  return [...sim.transit.plans().values()].filter((p) => p.line.mode === mode).sort((a, b) => a.line.id - b.line.id);
}

/** Yapının okunur adı: istasyon adı, havalimanı adı ya da yapı türü. */
function placeLabel(sim: Simulation, id: number): string {
  const world = sim.world;
  const b = world.buildings.get(id);
  if (!b) return "—";
  const def = getBuildingDef(b.defId);
  if (def.air) {
    const list = sim.transport.airports();
    const cx = complexOfBuilding(list, id);
    return cx ? airportName(world, list, cx) : def.name;
  }
  return def.station ? stationName(world, b) : def.name;
}

/**
 * Lejantta aynı adı taşıyan yerler yapı türüyle ayrılır: istasyon adları türe göre numaralanır (aynı
 * bölgenin 1 numaralı tramvay durağı da metro istasyonu da "Kumsal 1" adını alır). Adı tek olan olduğu
 * gibi kalır.
 */
export function distinctPlaceLabels(rows: readonly { name: string; kind: string }[]): string[] {
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r.name, (seen.get(r.name) ?? 0) + 1);
  return rows.map((r) => ((seen.get(r.name) ?? 0) > 1 && r.kind && r.kind !== r.name ? `${r.name} · ${r.kind.toLocaleLowerCase("tr")}` : r.name));
}

const RAIL_WORDS: Record<RailModeId, { station: string; transfer: string; idle: string; vehicle: string; head: string; empty: string }> = {
  tram: {
    station: "Durak ya da istasyon",
    transfer: "Aktarma durağı (2+ hat)",
    idle: "Durak: çalışan hat uğramıyor",
    vehicle: "tramvay",
    head: "Tramvay rayları (yolla paylaşılanlar ve köprüler dahil).",
    empty: "Henüz tramvay hattı yok",
  },
  metro: {
    station: "İstasyon",
    transfer: "Aktarma istasyonu (2+ hat)",
    idle: "İstasyon: çalışan hat uğramıyor",
    vehicle: "metro treni",
    head: "Metro tünelleri yer altındadır; burada yüzeye izdüşümüyle çizilir (tünelleri çizimiyle görmek için Yer altı görünümü).",
    empty: "Henüz metro hattı yok",
  },
  rail: {
    station: "İstasyon",
    transfer: "Aktarma istasyonu (2+ hat)",
    idle: "İstasyon: çalışan hat uğramıyor",
    vehicle: "banliyö treni",
    head: "Banliyö treni banliyö demiryolunda ve hızlı tren yolunda gidebilir.",
    empty: "Henüz banliyö hattı yok",
  },
  highSpeedRail: {
    station: "İstasyon",
    transfer: "Aktarma istasyonu (2+ hat)",
    idle: "İstasyon: çalışan hat uğramıyor",
    vehicle: "hızlı tren",
    head: "Hızlı tren banliyö demiryolunda da gider ama orada o rayın hız sınırına uyar.",
    empty: "Henüz hızlı tren hattı yok",
  },
};

/**
 * Raylı bir türün ağı: aracın girebildiği raylar, çalışan hatların güzergâhı (hat rengiyle),
 * istasyonların (metroda bağlı girişlerinden de) yürüme alanı, istasyonlar, girişler, depolar ve
 * konutların istasyona yürüme mesafesinde olup olmadığı.
 */
export function railNetworkLayer(sim: Simulation, mode: RailModeId): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const transit = sim.transit;
  const city = sim.city;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const words = RAIL_WORDS[mode];
  const family = railFamilyOf(mode);

  const stations: Building[] = [];
  const entrances: Building[] = [];
  const depots: Building[] = [];
  for (const b of [...world.buildings.values()].sort((a, c) => a.id - c.id)) {
    const def = getBuildingDef(b.defId);
    if (def.station?.modes.includes(mode)) stations.push(b);
    else if (def.entrance?.modes.includes(mode)) entrances.push(b);
    else if (def.depot?.family === family) depots.push(b);
  }

  // 1) Yürüme alanı (soluk): istasyonun kapısından ve bağlı girişlerden, durak ağının kullandığı sınırla.
  const walked = new Set<number>();
  const walkRgb = hexToRgb(LAYER_COLORS.service);
  const walkFrom = (b: Building) => {
    const root = net.access(b);
    if (!root) return;
    const limit = transit.walkLimitOf(b);
    const { entries, tree } = reachFrom(net, root, net.walk, limit, () => true);
    for (const e of entries) walked.add(e.id);
    roadTilesWithin(net, tree, net.walk, limit, (tile) => paintTile(tiles, tile, walkRgb, 0.35));
  };
  for (const s of stations) {
    walkFrom(s);
    for (const en of transit.entrancesOf(s.id)) walkFrom(en);
  }

  // 2) Raylar: aracın girebildiği türler (ilki kendi rayı).
  const trackDefs = RAIL_VEHICLES[mode].tracks.map((k) => TRACK_BY_KEY[k]);
  const trackTiles = trackDefs.map((t, j) => {
    const layer = t.level === 0 ? world.track : world.tunnel;
    const rgb = hexToRgb(j === 0 ? NETWORK_COLORS.track : NETWORK_COLORS.trackAlt);
    let n = 0;
    for (let i = 0; i < layer.length; i++) {
      if (layer[i] !== t.id) continue;
      paintTile(tiles, i, rgb, 0.7);
      n++;
    }
    return n;
  });

  // 3) Çalışan hatların güzergâhı (hat rengiyle) ve her istasyona uğrayan çalışan hat sayısı (bütün türler).
  const plans = plansOf(sim, mode);
  let working = 0;
  for (const p of plans) {
    if (!p.ok) continue;
    working++;
    const rgb = hexToRgb(lineColor(p));
    for (const leg of p.legs) for (const t of leg.tiles) paintTile(tiles, t, rgb, 0.95);
  }
  const linesAt = new Map<number, number>();
  for (const p of transit.plans().values()) {
    if (!p.ok) continue;
    for (const id of new Set(p.order.seq)) linesAt.set(id, (linesAt.get(id) ?? 0) + 1);
  }

  const c = new Counter();
  for (const b of city.index().homes) {
    const served = walked.has(b.id);
    buildings.set(b.id, rgba(served ? LAYER_COLORS.good : LAYER_COLORS.empty));
    c.add(served ? "served" : "unserved");
  }
  for (const s of stations) {
    const n = linesAt.get(s.id) ?? 0;
    const key = n >= 2 ? "transfer" : n === 1 ? "station" : "idle";
    buildings.set(s.id, rgba(key === "transfer" ? RAIL_LAYER_COLORS.transfer : key === "station" ? RAIL_LAYER_COLORS.station : NETWORK_COLORS.idleStation));
    c.add(key);
  }
  for (const e of entrances) {
    buildings.set(e.id, rgba(RAIL_LAYER_COLORS.entrance));
    c.add("entrance");
  }
  for (const d of depots) {
    buildings.set(d.id, rgba(NETWORK_COLORS.depot));
    c.add("depot");
  }

  const vehicle = LINE_VEHICLES[mode];
  const ownKm = kmOf(trackTiles[0]);
  return {
    id: RAIL_NETWORK_LAYERS[mode],
    tiles,
    buildings,
    smooth: false,
    note: `${words.head} ${plans.length ? `${working}/${plans.length} hat çalışıyor. ` : ""}Bir ${words.vehicle} ${formatNumber(vehicle.capacity)} yolcu alır. Soluk alan istasyonlara yürüme mesafesidir${mode === "metro" ? " (bağlı metro girişlerinden de)" : ""}; konutlar buna göre boyanır.`,
    legend: [
      ...plans.map((p) => lineItem(sim, p)),
      item(NETWORK_COLORS.track, trackDefs[0].name, "line", ownKm, "km"),
      ...trackDefs.slice(1).flatMap((t, j) => (trackTiles[j + 1] > 0 ? [item(NETWORK_COLORS.trackAlt, t.name, "line", kmOf(trackTiles[j + 1]), "km")] : [])),
      ...visible([
        item(RAIL_LAYER_COLORS.station, words.station, "dot", c.get("station")),
        item(RAIL_LAYER_COLORS.transfer, words.transfer, "star", c.get("transfer")),
        item(NETWORK_COLORS.idleStation, words.idle, "pause", c.get("idle")),
        item(RAIL_LAYER_COLORS.entrance, "Metro girişi", "dot", c.get("entrance")),
        item(NETWORK_COLORS.depot, "Depo", "dot", c.get("depot")),
        item(LAYER_COLORS.good, "Konut: istasyona yürüme mesafesinde", "check", c.get("served")),
        item(LAYER_COLORS.empty, "Konut: yürüme mesafesinde istasyon yok", "dash", c.get("unserved")),
      ]),
      ...(plans.length ? [] : [item(LAYER_COLORS.empty, words.empty, "dash", null)]),
    ],
  };
}

/** Kare koordinatı (ondalıklı olabilir: yapının ortası). */
type Point = [number, number];

/** Hattın havalimanı ucunun haritadaki noktası: kullanılan pistin ortası, pist yoksa terminalin ortası. */
function airEndPoint(world: World, end: AirEnd): Point | null {
  if (end.runway && end.runway.tiles.length) {
    const t = end.runway.tiles[Math.floor(end.runway.tiles.length / 2)];
    return [t % world.width, Math.floor(t / world.width)];
  }
  const b = world.buildings.get(end.terminal);
  return b ? [b.x + (b.w - 1) / 2, b.z + (b.d - 1) / 2] : null;
}

/** Noktadan yöne (derece: 0 kuzey −z, 90 doğu +x) haritanın kenarına kadar. */
function edgePoint(world: World, from: Point, bearing: number): Point {
  const r = (bearing * Math.PI) / 180;
  const dx = Math.sin(r);
  const dz = -Math.cos(r);
  const reach = (p: number, d: number, max: number) => (d > 1e-9 ? (max - p) / d : d < -1e-9 ? -p / d : Infinity);
  const t = Math.max(0, Math.min(reach(from[0], dx, world.width - 1), reach(from[1], dz, world.height - 1)));
  return [from[0] + dx * t, from[1] + dz * t];
}

/**
 * İki nokta arasındaki kareler (düz çizgi, kare adımıyla). Çapraz adımda ara kare de eklenir: kareler
 * yalnızca köşeden değmez, çizgi haritada kesintisiz bir bant olur.
 */
function lineTiles(world: World, a: Point, b: Point, visit: (tile: number) => void): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
  const put = (x: number, z: number) => {
    if (x >= 0 && z >= 0 && x < world.width && z < world.height) visit(z * world.width + x);
  };
  let px = 0;
  let pz = 0;
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(a[0] + ((b[0] - a[0]) * s) / steps);
    const z = Math.round(a[1] + ((b[1] - a[1]) * s) / steps);
    if (s > 0 && x === px && z === pz) continue;
    if (s > 0 && x !== px && z !== pz) put(x, pz);
    put(x, z);
    px = x;
    pz = z;
  }
}

/**
 * Havalimanları ve uçuş rotaları: pist ve taksi yolu kareleri, çalışan uçuş hatlarının rotası (hat
 * rengiyle, düz çizgi: iki havalimanı arasında ya da harita dışındaki varışa doğru haritanın
 * kenarına), havalimanı yapıları ve bir havalimanına bağlanmayan yapılar.
 */
export function airRoutesLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const runwayId = TRACK_BY_KEY.runway.id;
  const taxiwayId = TRACK_BY_KEY.taxiway.id;
  let runwayTiles = 0;
  let taxiTiles = 0;
  for (let i = 0; i < world.track.length; i++) {
    const t = world.track[i];
    if (t === runwayId) {
      paintTile(tiles, i, hexToRgb(NETWORK_COLORS.runway), 0.9);
      runwayTiles++;
    } else if (t === taxiwayId) {
      paintTile(tiles, i, hexToRgb(NETWORK_COLORS.taxiway), 0.8);
      taxiTiles++;
    }
  }
  const plans = plansOf(sim, "air");
  const served = new Set<number>();
  let working = 0;
  let offMap = 0;
  for (const p of plans) {
    const air = p.air;
    if (!p.ok || !air) continue;
    const from = airEndPoint(world, air.home);
    const dest = air.virtual ? virtualDestination(air.virtual) : null;
    const to = air.away ? airEndPoint(world, air.away) : from && dest ? edgePoint(world, from, dest.bearing) : null;
    working++;
    served.add(air.home.complex);
    if (air.away) served.add(air.away.complex);
    else offMap++;
    if (!from || !to) continue;
    const rgb = hexToRgb(lineColor(p));
    // Pist ve taksi yolu kendi renginde kalır; rota onların dışında boyanır.
    lineTiles(world, from, to, (i) => {
      if (world.track[i] === runwayId || world.track[i] === taxiwayId) return;
      paintTile(tiles, i, rgb, 0.85);
    });
  }
  const airports = sim.transport.airports();
  const c = new Counter();
  let facilities = 0;
  for (const b of [...world.buildings.values()].sort((a, d) => a.id - d.id)) {
    const def = getBuildingDef(b.defId);
    if (!def.air) continue;
    facilities++;
    const cx = complexOfBuilding(airports, b.id);
    let key: string;
    let color: string;
    if (!cx) [key, color] = ["unlinked", LAYER_COLORS.bad];
    else if (def.air.kind === "terminal" || def.air.kind === "regional") {
      [key, color] = served.has(cx.id) ? ["airport", NETWORK_COLORS.airport] : ["idle", NETWORK_COLORS.idleStation];
    } else [key, color] = ["airSide", NETWORK_COLORS.airSide];
    buildings.set(b.id, rgba(color));
    c.add(key);
  }
  return {
    id: "airRoutes",
    tiles,
    buildings,
    smooth: false,
    note: `Rotalar düz çizgiyle gösterilir: iki havalimanı arasında ya da, varış harita dışındaysa, varışın yönünde haritanın kenarına kadar. ${plans.length ? `${working}/${plans.length} uçuş hattı çalışıyor${offMap ? `; ${formatNumber(offMap)} tanesinin varışı harita dışında` : ""}. ` : ""}Havalimanı yapıları ancak bir havalimanına bağlıysa kullanılır: park yerinin önü taksi yoluna açılmalı, terminalin arkası taksi yoluna ya da böyle bir park yerine değmeli, kule o hava tarafındaki bir pistin menzilinde olmalı; terminali olmayan hava tarafı boşta kalır. Bölge havalimanı tek başına çalışır.`,
    legend: [
      ...plans.map((p) => lineItem(sim, p)),
      ...(runwayTiles ? [item(NETWORK_COLORS.runway, "Pist", "line", kmOf(runwayTiles), "km")] : []),
      ...(taxiTiles ? [item(NETWORK_COLORS.taxiway, "Taksi yolu", "line", kmOf(taxiTiles), "km")] : []),
      ...visible([
        item(NETWORK_COLORS.airport, "Havalimanı: uçuş hattı var", "star", c.get("airport")),
        item(NETWORK_COLORS.idleStation, "Havalimanı: çalışan uçuş hattı yok", "pause", c.get("idle")),
        item(NETWORK_COLORS.airSide, "Park yeri ya da kule", "dot", c.get("airSide")),
        item(LAYER_COLORS.bad, "Bir havalimanına bağlı değil", "cross", c.get("unlinked")),
      ]),
      ...(facilities ? [] : [item(LAYER_COLORS.empty, "Henüz havalimanı yok", "dash", null)]),
      ...(plans.length || !facilities ? [] : [item(LAYER_COLORS.empty, "Henüz uçuş hattı yok", "dash", null)]),
    ],
  };
}

/**
 * Yolcu yoğunluğu: güncel yolculuk atamasında her güzergâh karesinden geçen hat kesimlerini
 * kullanmak isteyen günlük yolcu (aynı kareden geçen bütün hatlar ve yönler toplanır) ve
 * duraklarda günlük biniş + iniş. Uçuşlar bu katmanda yoktur.
 */
export function passengerLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const W = world.width;
  const N = W * world.height;
  const tiles = new Uint8Array(N * 4);
  const buildings = new Map<number, RGBA>();
  const a = sim.traffic.assignment();
  const riders = new Float64Array(N);
  const onRoute = new Uint8Array(N);
  const stopFlow = new Map<number, number>();
  a.plans.forEach((p, pi) => {
    const load = a.loads[pi];
    const L = p.order.seq.length;
    if (!load || !L) return;
    // Ardışık bacaklar durak karesinde birleşir: o kare bir kez sayılır.
    let prevLast = p.legs[L - 1]?.tiles.at(-1) ?? -1;
    for (let k = 0; k < L; k++) {
      let ride = 0;
      let flow = 0;
      for (let g = 0; g < GROUP_COUNT; g++) {
        ride += load.ride[g * L + k];
        flow += load.board[g * L + k] + load.alight[g * L + k];
      }
      const id = p.order.seq[k];
      stopFlow.set(id, (stopFlow.get(id) ?? 0) + flow);
      const leg = p.legs[k];
      if (!leg) continue;
      leg.tiles.forEach((t, j) => {
        if (j === 0 && t === prevLast) return;
        riders[t] += ride;
        onRoute[t] = 1;
      });
      if (leg.tiles.length) prevLast = leg.tiles[leg.tiles.length - 1];
    }
  });
  const bands = PASSENGER_EDGES.length + 1;
  const tileCount = new Array<number>(bands).fill(0);
  let idleTiles = 0;
  for (let i = 0; i < N; i++) {
    if (!onRoute[i]) continue;
    if (riders[i] > 0) {
      const k = bandOf(riders[i], PASSENGER_EDGES);
      paintTile(tiles, i, hexToRgb(LAYER_COLORS.density[k]), 0.95);
      tileCount[k]++;
    } else {
      paintTile(tiles, i, hexToRgb(LAYER_COLORS.empty), 0.8);
      idleTiles++;
    }
  }
  const c = new Counter();
  for (const [id, flow] of [...stopFlow].sort((x, y) => x[0] - y[0])) {
    if (!world.buildings.has(id)) continue;
    if (flow > 0) {
      const k = bandOf(flow, PASSENGER_EDGES);
      buildings.set(id, rgba(LAYER_COLORS.density[k]));
      c.add(`s${k}`);
    } else {
      buildings.set(id, rgba(LAYER_COLORS.empty));
      c.add("idle");
    }
  }
  const labels = bandLabels(PASSENGER_EDGES);
  const any = a.plans.length > 0;
  return {
    id: "passengers",
    tiles,
    buildings,
    smooth: false,
    note: `Güncel yolculuk atamasından: güzergâh karesinden geçen hatları kullanmak isteyen günlük yolcu (aynı kareden geçen bütün hatlar ve yönler toplanır) ve duraklarda günlük biniş + iniş. Atama yol, yapı ya da hat değişince bir sonraki saat başında, nüfus ve iş değişince en geç ${TRAFFIC.refreshHours} saatte bir ve her gün sonunda yenilenir; kapasite aşılırsa taşınan yolcu daha azdır. Uçuşlar bu katmanda yok.`,
    legend: [
      ...visible([
        ...labels.map((l, k) => item(LAYER_COLORS.density[k], `Güzergâh: günde ${l} yolcu`, "line", kmOf(tileCount[k]), "km")),
        item(LAYER_COLORS.empty, "Güzergâh: bugün yolcu yok", "dash", kmOf(idleTiles), "km"),
        ...labels.map((l, k) => item(LAYER_COLORS.density[k], `Durak: günde ${l} biniş ve iniş`, "dot", c.get(`s${k}`))),
        item(LAYER_COLORS.empty, "Durak: bugün biniş yok", "dash", c.get("idle")),
      ]),
      ...(any ? [] : [item(LAYER_COLORS.empty, "Henüz çalışan toplu taşıma hattı yok", "dash", null)]),
    ],
  };
}

/**
 * Aktarma merkezleri: merkezlerin durakları ve terminalleri güncel atamadaki günlük aktarmalarına
 * göre, merkezde olmayan duraklar ve istasyonlar ayrı; merkez duraklarının çevresinde yürüyerek
 * aktarma mesafesi. En yoğun merkezler lejantta adlarıyla.
 */
export function hubsLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const transit = sim.transit;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const hubs = transit.hubs();
  const a = sim.traffic.assignment();
  const loadOf = new Map<number, number>();
  a.hubs.forEach((h, i) => {
    const l = a.hubLoads[i];
    if (l) loadOf.set(h.id, l.transfers + l.air);
  });
  const limit = TRANSIT.transferWalkMinutes;
  const areaRgb = hexToRgb(NETWORK_COLORS.hubArea);
  const members = new Set<number>();
  const c = new Counter();
  const rows: { name: string; kind: string; load: number; band: number; id: number }[] = [];
  for (const h of hubs) {
    const load = loadOf.get(h.id) ?? 0;
    const band = bandOf(load, HUB_EDGES);
    const color = rgba(NETWORK_COLORS.hub[band]);
    for (const id of [...h.stops, ...h.terminals]) {
      const b = world.buildings.get(id);
      if (!b || members.has(id)) continue;
      members.add(id);
      buildings.set(id, color);
      c.add(`h${band}`);
      // Yürüyerek aktarma alanı: duraktan, aktarma sınırı ve durağın yürüme alanı içinde.
      if (!h.stops.includes(id)) continue;
      const root = net.access(b);
      if (!root) continue;
      const lim = Math.min(limit, transit.walkLimitOf(b));
      const { tree } = reachFrom(net, root, net.walk, lim, () => false);
      roadTilesWithin(net, tree, net.walk, lim, (tile) => paintTile(tiles, tile, areaRgb, 0.3));
    }
    const anchor = world.buildings.get(h.anchor);
    rows.push({ name: placeLabel(sim, h.anchor), kind: anchor ? getBuildingDef(anchor.defId).name : "", load, band, id: h.id });
  }
  // Merkezde olmayan, çalışan hatların durakları ve istasyonları.
  const plain = new Set<number>();
  for (const p of transit.plans().values()) {
    if (!p.ok || p.line.mode === "air") continue;
    for (const id of p.order.seq) if (!members.has(id) && world.buildings.has(id)) plain.add(id);
  }
  for (const id of plain) {
    buildings.set(id, rgba(NETWORK_COLORS.plainStop));
    c.add("plain");
  }
  rows.sort((x, y) => y.load - x.load || x.id - y.id);
  const top = rows.slice(0, HUB_LIST_LIMIT);
  const names = distinctPlaceLabels(top);
  const labels = bandLabels(HUB_EDGES);
  const rest = rows.length - top.length;
  return {
    id: "hubs",
    tiles,
    buildings,
    smooth: false,
    note: `Aktarma merkezi: otobüs dışı hatların durakları ve havalimanı terminalleri, aralarında en fazla ${limit} dakikalık yürüme varsa ve ortak hatları yoksa birleşir; otobüs durakları en yakın merkeze bağlanır. En az iki tür ya da otobüs dışı iki hat gerekir. Sayılar güncel atamadaki hattan hatta ve uçakla aktarmadır; soluk alan aktarma yürüyüşü mesafesidir.`,
    legend: [
      ...top.map((r, i) => item(NETWORK_COLORS.hub[r.band], names[i], "star", Math.round(r.load), "aktarma/gün")),
      ...(rest > 0 ? [item(NETWORK_COLORS.hub[0], `${formatNumber(rest)} merkez daha`, "dash", null)] : []),
      ...visible([
        ...labels.map((l, k) => item(NETWORK_COLORS.hub[k], `Merkez yapısı: günde ${l} aktarma`, "dot", c.get(`h${k}`))),
        item(NETWORK_COLORS.plainStop, "Durak ya da istasyon: merkezde değil", "dash", c.get("plain")),
      ]),
      ...(hubs.length ? [] : [item(LAYER_COLORS.empty, "Henüz aktarma merkezi yok", "dash", null)]),
    ],
  };
}
