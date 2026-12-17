import { getBuildingDef, type ServiceType } from "../catalog/buildings";
import { LINE_VEHICLES, ROAD_TYPE_ORDER, ROAD_TYPES, TILE_METERS, type LineModeId, type RoadTypeId } from "../catalog/transport";
import { fieldTime, nearestField, reachFrom, roadTilesWithin, serviceLimitMinutes } from "../transport/accessibility";
import { LINE_COLORS } from "../transport/lines";
import { TRANSPORT } from "./balance";
import { Counter, hexToRgb, item, LAYER_COLORS, paintTile, rgba, visible, type InfoLayerData, type RGBA } from "./layerKit";
import { SERVICE_NAMES } from "./ServiceCoverageSystem";
import type { Simulation } from "./Simulation";
import { LEVEL_NAMES, levelOf, type TrafficLevel } from "./TrafficSystem";

/**
 * Ulaşım bilgi katmanları (Aşama 3). Hepsi o anki simülasyon durumundan hesaplanır: yol grafiği,
 * trafik atamasının o saatteki akımı, hatların çözümü ve erişim süreleri. Lejanttaki sayılar
 * haritada boyanan yapı ya da kare sayısıdır.
 */

/** Trafik düzeyi renkleri (Okabe–Ito): renk körlüğünde de sırası ayırt edilir, lejantta işaretleri var. */
export const TRAFFIC_COLORS: Record<TrafficLevel, string> = { 0: "#56b4e9", 1: "#f0e442", 2: "#e69f00", 3: "#d55e00" };
const TRAFFIC_ICONS = { 0: "check", 1: "dot", 2: "dash", 3: "cross" } as const;

const BRIDGE_COLOR = "#f4f1ea";
const TIME_COLORS = ["#2fb67c", "#a3d977", "#ffd166", "#ff8f3d"] as const;

function km(tiles: number): number {
  return Math.round((tiles * TILE_METERS) / 100) / 10;
}

/** Yol ağı: kareler yol türünün rengiyle; köprüler açık renkle. */
export function roadNetworkLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const perType = new Map<number, number>();
  let bridges = 0;
  for (let i = 0; i < world.road.length; i++) {
    const t = world.road[i];
    if (!t) continue;
    if (world.bridge[i]) {
      paintTile(tiles, i, hexToRgb(BRIDGE_COLOR), 0.95);
      bridges++;
      continue;
    }
    const def = ROAD_TYPES[t as RoadTypeId] ?? ROAD_TYPES[1];
    paintTile(tiles, i, hexToRgb(def.color), 0.92);
    perType.set(def.id, (perType.get(def.id) ?? 0) + 1);
  }
  const g = sim.transport.graph;
  return {
    id: "roads",
    tiles,
    buildings: new Map(),
    smooth: false,
    note: `Yol türleri ve köprüler. Ağda ${g.nodeCount} düğüm (kavşak, uç ya da tür değişimi) ve ${g.sectionCount} kesim var; trafik ve süreler kesim başına hesaplanır.`,
    legend: [
      ...ROAD_TYPE_ORDER.filter((id) => perType.get(id)).map((id) => item(ROAD_TYPES[id].color, ROAD_TYPES[id].name, "line", km(perType.get(id)!), "km")),
      ...(bridges ? [item(BRIDGE_COLOR, "Köprü", "line", km(bridges), "km")] : []),
      ...(perType.size === 0 && !bridges ? [item(LAYER_COLORS.empty, "Henüz yol yok", "dash", null)] : []),
    ],
  };
}

/**
 * Yol bağlantıları: yol grafiğinin bileşenleri. En büyük bileşen ana ağdır; diğerleri ana ağa
 * bağlanmayan ayrı parçalardır. Yapılar girişlerinin bağlı olduğu yere göre boyanır.
 */
export function roadLinksLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const g = net.graph;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  let main = -1;
  for (let c = 0; c < g.compCount; c++) if (main < 0 || g.compTiles[c] > g.compTiles[main]) main = c;
  const mainRgb = hexToRgb(LAYER_COLORS.good);
  const otherRgb = hexToRgb(LAYER_COLORS.mid);
  let mainTiles = 0;
  let otherTiles = 0;
  for (let i = 0; i < world.road.length; i++) {
    if (!world.road[i]) continue;
    if (g.compOfTile(i) === main) {
      paintTile(tiles, i, mainRgb, 0.9);
      mainTiles++;
    } else {
      paintTile(tiles, i, otherRgb, 0.9);
      otherTiles++;
    }
  }
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of sim.city.index().all) {
    const ap = net.access(b);
    const key = !ap ? "none" : ap.comp === main ? "main" : "other";
    buildings.set(b.id, rgba(key === "main" ? LAYER_COLORS.good : key === "other" ? LAYER_COLORS.mid : LAYER_COLORS.bad));
    c.add(key);
  }
  const pieces = Math.max(0, g.compCount - 1);
  return {
    id: "roadLinks",
    tiles,
    buildings,
    smooth: false,
    note: "Yapılar yalnızca çevresindeki bir yol karesinden ağa girer (otoyol ve köprü giriş vermez). Ayrı bir parçadaki yapı ana ağdaki işlere ve hizmetlere yoldan ulaşamaz.",
    legend: visible([
      item(LAYER_COLORS.good, "Ana yol ağı", "line", km(mainTiles), "km"),
      item(LAYER_COLORS.mid, `Ana ağa bağlı olmayan yol (${pieces} parça)`, "line", km(otherTiles), "km"),
      item(LAYER_COLORS.good, "Yapı: ana ağa bağlı", "check", c.get("main")),
      item(LAYER_COLORS.mid, "Yapı: ayrı bir yol parçasına bağlı", "dot", c.get("other")),
      item(LAYER_COLORS.bad, "Yapı: yol girişi yok", "cross", c.get("none")),
    ]).concat(mainTiles + otherTiles ? [] : [item(LAYER_COLORS.empty, "Henüz yol yok", "dash", null)]),
  };
}

/** Trafik yoğunluğu: bu saatteki akım / kapasite, kesim başına (iki yönün yoğun olanı). */
export function trafficLayer(sim: Simulation, hour: number): InfoLayerData {
  const world = sim.world;
  const g = sim.transport.graph;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const st = sim.traffic.current(hour);
  const levelOfSection = (s: number): TrafficLevel => {
    const cap = g.secCapacity[s];
    if (!(cap > 0) || 2 * s + 1 >= st.flow.length) return 0;
    return levelOf(Math.max(st.flow[2 * s], st.flow[2 * s + 1]) / cap);
  };
  const counts = [0, 0, 0, 0];
  const nodeLevel = new Int8Array(g.nodeCount);
  for (let s = 0; s < g.sectionCount; s++) {
    const lv = levelOfSection(s);
    const rgb = hexToRgb(TRAFFIC_COLORS[lv]);
    const list = g.tilesOf(s);
    for (let k = 1; k < list.length - 1; k++) {
      paintTile(tiles, list[k], rgb, 0.95);
      counts[lv]++;
    }
    nodeLevel[g.secA[s]] = Math.max(nodeLevel[g.secA[s]], lv);
    nodeLevel[g.secB[s]] = Math.max(nodeLevel[g.secB[s]], lv);
  }
  for (let n = 0; n < g.nodeCount; n++) {
    const lv = nodeLevel[n] as TrafficLevel;
    paintTile(tiles, g.nodeTile[n], hexToRgb(TRAFFIC_COLORS[lv]), 0.95);
    counts[lv]++;
  }
  const levels: TrafficLevel[] = [0, 1, 2, 3];
  return {
    id: "traffic",
    tiles,
    buildings: new Map(),
    smooth: false,
    note: `Saat ${String(hour).padStart(2, "0")}.00 için yol başına araç akımı / kapasite (iki yönün yoğun olanı). Akım, şehrin bugünkü yolculuk talebinin yol ağına atanmasıyla hesaplanır; saat değiştikçe güncellenir.`,
    legend: levels.map((lv) => item(TRAFFIC_COLORS[lv], LEVEL_NAMES[lv], TRAFFIC_ICONS[lv], km(counts[lv]), "km")),
  };
}

/** Süre dilimi (dk): sınırlar dahil üst sınırlar. */
function band(t: number, edges: readonly number[]): number {
  for (let k = 0; k < edges.length; k++) if (t <= edges[k]) return k;
  return edges.length;
}

/**
 * Yol erişilebilirliği: her konuttan, çalışan (elektriği ve suyu olan) en yakın iş yerine yol
 * üzerinden serbest akıştaki süre. Yol kareleri aynı süreyle boyanır.
 */
export function roadAccessLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const g = net.graph;
  const city = sim.city;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const sources = [];
  for (const b of city.index().all) {
    const p = city.profileOf(b);
    if (p.jobsCapacity <= 0 || !city.sims.get(b.id)?.active) continue;
    const ap = net.access(b);
    if (ap) sources.push(ap);
  }
  // İş aramasının kullandığı süre: otomobil, dünkü tıkanıklığa göre (EmploymentSystem ile aynı model).
  const cost = net.car;
  const limit = TRANSPORT.maxCommuteMinutes;
  const edges = [5, 10, 20, limit];
  const f = nearestField(net, sources, cost, limit);
  for (let s = 0; s < g.sectionCount; s++) {
    const list = g.tilesOf(s);
    for (let k = 0; k < list.length; k++) {
      const n = g.nodeAt[list[k]];
      const t = n >= 0 ? f.time[n] : fieldTime(net, f, cost, { tile: list[k], node: -1, section: s, pos: k, comp: g.secComp[s] });
      if (!(t <= limit)) continue;
      paintTile(tiles, list[k], hexToRgb(TIME_COLORS[Math.min(3, band(t, edges))]), 0.85);
    }
  }
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of city.index().homes) {
    const ap = net.access(b);
    if (!ap) {
      buildings.set(b.id, rgba(LAYER_COLORS.bad));
      c.add("noRoad");
      continue;
    }
    const t = fieldTime(net, f, cost, ap);
    if (!(t <= limit)) {
      buildings.set(b.id, rgba(LAYER_COLORS.empty));
      c.add("none");
      continue;
    }
    const k = Math.min(3, band(t, edges));
    buildings.set(b.id, rgba(TIME_COLORS[k]));
    c.add(`b${k}`);
  }
  return {
    id: "roadAccess",
    tiles,
    buildings,
    smooth: false,
    note: `Konuttan çalışan en yakın iş yerine yol üzerinden otomobil süresi (dünkü trafiğe göre; iş aramasının kullandığı süre). Bir çalışan en fazla ${limit} dakikalık işe gider; toplu taşıma bu katmanda yoktur.`,
    legend: visible([
      item(TIME_COLORS[0], `${edges[0]} dk'ya kadar`, "check", c.get("b0")),
      item(TIME_COLORS[1], `${edges[0]}–${edges[1]} dk`, "dot", c.get("b1")),
      item(TIME_COLORS[2], `${edges[1]}–${edges[2]} dk`, "dot", c.get("b2")),
      item(TIME_COLORS[3], `${edges[2]}–${edges[3]} dk`, "dash", c.get("b3")),
      item(LAYER_COLORS.empty, `${limit} dk içinde iş yeri yok`, "dash", c.get("none")),
      item(LAYER_COLORS.bad, "Konutun yol girişi yok", "cross", c.get("noRoad")),
    ]).concat(sources.length ? [] : [item(LAYER_COLORS.empty, "Çalışan iş yeri yok", "dash", null)]),
  };
}

/** Otobüs ya da feribot hatları: güzergâhlar hat rengiyle, duraklar ve durakların yürüme alanı. */
export function linesLayer(sim: Simulation, mode: LineModeId): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const transit = sim.transit;
  const city = sim.city;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const plans = [...transit.plans().values()].filter((p) => p.line.mode === mode);
  // Durakların yürüme alanı (soluk), sonra güzergâhlar (hat rengi) üstüne.
  const walked = new Set<number>();
  const stops = new Set<number>();
  for (const b of city.index().all) {
    if (city.profileOf(b).stopRadius <= 0) continue;
    const isMode = mode === "bus" ? b.defId === "bus_stop" : b.defId === "ferry_terminal";
    if (!isMode) continue;
    stops.add(b.id);
    const root = net.access(b);
    if (!root) continue;
    const limit = transit.walkLimitOf(b);
    const { entries, tree } = reachFrom(net, root, net.walk, limit, () => true);
    for (const e of entries) walked.add(e.id);
    roadTilesWithin(net, tree, net.walk, limit, (tile) => paintTile(tiles, tile, hexToRgb(LAYER_COLORS.service), 0.35));
  }
  const legend = [];
  let working = 0;
  for (const p of plans) {
    const color = LINE_COLORS[p.line.color % LINE_COLORS.length];
    const rgb = hexToRgb(color);
    if (p.ok) {
      working++;
      for (const leg of p.legs) for (const t of leg.tiles) paintTile(tiles, t, rgb, 0.95);
    }
    const day = transit.lastDay.get(p.line.id);
    legend.push(item(color, p.ok ? p.line.name : `${p.line.name} (çalışmıyor)`, p.ok ? "line" : "cross", p.ok ? Math.round(day?.carried ?? 0) : null, p.ok ? "yolcu/gün" : undefined));
  }
  let served = 0;
  let unserved = 0;
  for (const b of city.index().homes) {
    if (walked.has(b.id)) {
      buildings.set(b.id, rgba(LAYER_COLORS.good));
      served++;
    } else {
      buildings.set(b.id, rgba(LAYER_COLORS.empty));
      unserved++;
    }
  }
  for (const id of stops) buildings.set(id, rgba(LAYER_COLORS.service));
  const kind = mode === "bus" ? "Otobüs durağı" : "Feribot terminali";
  const v = LINE_VEHICLES[mode];
  return {
    id: mode === "bus" ? "busLines" : "ferryLines",
    tiles,
    buildings,
    smooth: false,
    note:
      mode === "bus"
        ? `Otobüs güzergâhları yol ağındaki gerçek rotadır (trafiğe uyar). Soluk alan durağa yürüme mesafesidir; ${working}/${plans.length} hat çalışıyor. Bir otobüs ${v.capacity} yolcu alır.`
        : `Feribot güzergâhları denizdeki rotadır (karadan ve alçak köprülerin altından geçmez). Soluk alan terminale yürüme mesafesidir; ${working}/${plans.length} hat çalışıyor. Bir feribot ${v.capacity} yolcu alır.`,
    legend: [
      ...legend,
      ...visible([
        item(LAYER_COLORS.service, kind, "star", stops.size),
        item(LAYER_COLORS.good, "Konut: durağa yürüme mesafesinde", "check", served),
        item(LAYER_COLORS.empty, "Konut: yürüme mesafesinde durak yok", "dash", unserved),
      ]),
      ...(plans.length ? [] : [item(LAYER_COLORS.empty, mode === "bus" ? "Henüz otobüs hattı yok" : "Henüz feribot hattı yok", "dash", null)]),
    ],
  };
}

/**
 * Hizmet erişim süreleri: konutlardan seçili türdeki çalışan en yakın hizmete yol üzerinden süre
 * (hizmet kapsamının kullandığı değer). Seçili bir hizmet yapısı varsa yalnızca onun ulaştığı
 * konutlar ve yollar gösterilir. Feribot hizmet erişimine sayılmaz.
 */
export function serviceTimeLayer(sim: Simulation, type: ServiceType, selected: number | null): InfoLayerData {
  const world = sim.world;
  const net = sim.transport;
  const city = sim.city;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  const cost = net.free;
  const sel = selected !== null ? world.buildings.get(selected) : undefined;
  const selProfile = sel ? city.profileOf(sel) : null;
  const focus = sel && selProfile?.serviceType === type ? sel : null;
  const services = city.index().services.filter((b) => city.profileOf(b).serviceType === type);
  let maxLimit = 0;
  for (const b of services) maxLimit = Math.max(maxLimit, serviceLimitMinutes(city.profileOf(b).serviceRadius));
  const edges = [maxLimit / 4, maxLimit / 2, (3 * maxLimit) / 4, maxLimit].map((v) => Math.round(v * 10) / 10);
  const fmt = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

  if (focus) {
    const reach = sim.services.reachOf(focus.id);
    const limit = reach?.limit ?? 0;
    const root = net.access(focus);
    if (root) {
      const { tree } = reachFrom(net, root, cost, limit, () => false);
      roadTilesWithin(net, tree, cost, limit, (tile, t) => paintTile(tiles, tile, hexToRgb(TIME_COLORS[Math.min(3, band(t, edges))]), 0.85));
    }
    const homes = new Map<number, number>();
    reach?.homes.forEach((id, k) => homes.set(id, reach.times[k]));
    for (const b of city.index().homes) {
      const t = homes.get(b.id);
      if (t === undefined) {
        buildings.set(b.id, rgba(LAYER_COLORS.empty));
        c.add("out");
        continue;
      }
      const k = Math.min(3, band(t, edges));
      buildings.set(b.id, rgba(TIME_COLORS[k]));
      c.add(`b${k}`);
    }
    buildings.set(focus.id, rgba(LAYER_COLORS.service));
    const name = getBuildingDef(focus.defId).name;
    return {
      id: "serviceTime",
      tiles,
      buildings,
      smooth: false,
      note: `Seçili ${name}: yol üzerinden ${fmt(limit)} dakikada ulaştığı konutlar (serbest akışta otomobil süresi). Seçimi kaldırınca bütün ${SERVICE_NAMES[type].toLocaleLowerCase("tr")} yapıları gösterilir.`,
      legend: visible([
        item(LAYER_COLORS.service, name, "star", 1),
        item(TIME_COLORS[0], `${fmt(edges[0])} dk'ya kadar`, "check", c.get("b0")),
        item(TIME_COLORS[1], `${fmt(edges[0])}–${fmt(edges[1])} dk`, "dot", c.get("b1")),
        item(TIME_COLORS[2], `${fmt(edges[1])}–${fmt(edges[2])} dk`, "dot", c.get("b2")),
        item(TIME_COLORS[3], `${fmt(edges[2])}–${fmt(edges[3])} dk`, "dash", c.get("b3")),
        item(LAYER_COLORS.empty, "Konut: bu yapının alanı dışında", "dash", c.get("out")),
      ]),
    };
  }

  const active = services.filter((b) => city.sims.get(b.id)?.active);
  const sources = active.map((b) => net.access(b)).filter((p): p is NonNullable<typeof p> => !!p);
  if (sources.length && maxLimit > 0) {
    const f = nearestField(net, sources, cost, maxLimit);
    const g = net.graph;
    for (let s = 0; s < g.sectionCount; s++) {
      const list = g.tilesOf(s);
      for (let k = 0; k < list.length; k++) {
        const n = g.nodeAt[list[k]];
        const t = n >= 0 ? f.time[n] : fieldTime(net, f, cost, { tile: list[k], node: -1, section: s, pos: k, comp: g.secComp[s] });
        if (!(t <= maxLimit)) continue;
        paintTile(tiles, list[k], hexToRgb(TIME_COLORS[Math.min(3, band(t, edges))]), 0.85);
      }
    }
  }
  for (const b of services) {
    const on = !!city.sims.get(b.id)?.active;
    buildings.set(b.id, rgba(on ? LAYER_COLORS.service : LAYER_COLORS.stopped));
    c.add(on ? "service" : "stopped");
  }
  for (const b of city.index().homes) {
    const s = city.sims.get(b.id);
    if (!s?.access) continue;
    if (!s.access.roadAccess) {
      buildings.set(b.id, rgba(LAYER_COLORS.bad));
      c.add("noRoad");
      continue;
    }
    const t = s.access.serviceTime[type];
    if (t === undefined) {
      buildings.set(b.id, rgba(LAYER_COLORS.empty));
      c.add("out");
      continue;
    }
    const k = Math.min(3, band(t, edges));
    buildings.set(b.id, rgba(TIME_COLORS[k]));
    c.add(`b${k}`);
  }
  const emergency = type === "health" || type === "fire" || type === "police";
  return {
    id: "serviceTime",
    tiles,
    buildings,
    smooth: false,
    note: `${SERVICE_NAMES[type]}: konuttan çalışan en yakın yapıya yol üzerinden süre (serbest akışta otomobil). Köprü yolun parçasıdır; feribot ${emergency ? "acil hizmetlere" : "hizmet erişimine"} sayılmaz. Bir yapıyı seçersen yalnızca onun ulaştığı konutlar görünür.`,
    legend: visible([
      item(LAYER_COLORS.service, "Hizmet yapısı", "star", c.get("service")),
      item(LAYER_COLORS.stopped, "Hizmet yapısı çalışmıyor", "pause", c.get("stopped")),
      item(TIME_COLORS[0], `${fmt(edges[0])} dk'ya kadar`, "check", c.get("b0")),
      item(TIME_COLORS[1], `${fmt(edges[0])}–${fmt(edges[1])} dk`, "dot", c.get("b1")),
      item(TIME_COLORS[2], `${fmt(edges[1])}–${fmt(edges[2])} dk`, "dot", c.get("b2")),
      item(TIME_COLORS[3], `${fmt(edges[2])}–${fmt(edges[3])} dk`, "dash", c.get("b3")),
      item(LAYER_COLORS.empty, "Konut: hiçbir yapının alanında değil", "dash", c.get("out")),
      item(LAYER_COLORS.bad, "Konutun yol girişi yok", "cross", c.get("noRoad")),
    ]).concat(services.length ? [] : [item(LAYER_COLORS.empty, `Henüz ${SERVICE_NAMES[type].toLocaleLowerCase("tr")} yapısı yok`, "dash", null)]),
  };
}
