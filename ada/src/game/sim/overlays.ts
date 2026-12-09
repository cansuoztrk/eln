import type { ServiceType } from "../catalog/buildings";
import { withSuffix } from "../core/turkish";
import type { Building } from "../world/world";
import { SERVICE_NAMES } from "./ServiceCoverageSystem";
import { Counter, hexToRgb, item, LAYER_COLORS, paintTile, rampColor, rgba, visible, type InfoLayerData, type RGBA } from "./layerKit";
import { airRoutesLayer, hubsLayer, passengerLayer, railNetworkLayer } from "./networkLayers";
import { undergroundLayer } from "./railLayers";
import type { Simulation } from "./Simulation";
import { linesLayer, roadAccessLayer, roadLinksLayer, roadNetworkLayer, serviceTimeLayer, trafficLayer } from "./transportLayers";

/**
 * Bilgi katmanları: haritayı bir konuya göre boyayan görünümler. Buradaki hesap saftır
 * (çizim motorundan bağımsız); sonuç kare başına bir renk, yapı başına bir renk ve bir
 * lejanttır. Lejanttaki sayılar o anki gerçek durumdan sayılır.
 */
export type InfoLayerId =
  | "none"
  | "power"
  | "water"
  | "coverage"
  | "density"
  | "occupancy"
  | "happiness"
  | "roads"
  | "roadLinks"
  | "traffic"
  | "roadAccess"
  | "busLines"
  | "ferryLines"
  | "serviceTime"
  | "underground"
  | "tramLines"
  | "metroLines"
  | "railLines"
  | "hsrLines"
  | "airRoutes"
  | "passengers"
  | "hubs";

/** Katman menüsündeki öbek: şehir (Aşama 2), yol ulaşımı (Aşama 3) ve toplu taşıma (Aşama 3–4). */
export type InfoLayerGroup = "city" | "transport" | "transit";

export const INFO_LAYERS: readonly { id: Exclude<InfoLayerId, "none">; name: string; group: InfoLayerGroup }[] = [
  { id: "power", name: "Elektrik", group: "city" },
  { id: "water", name: "Su", group: "city" },
  { id: "coverage", name: "Hizmet kapsamı", group: "city" },
  { id: "density", name: "Nüfus yoğunluğu", group: "city" },
  { id: "occupancy", name: "Konut doluluğu", group: "city" },
  { id: "happiness", name: "Mutluluk", group: "city" },
  { id: "roads", name: "Yol ağı", group: "transport" },
  { id: "roadLinks", name: "Yol bağlantıları", group: "transport" },
  { id: "traffic", name: "Trafik yoğunluğu", group: "transport" },
  { id: "roadAccess", name: "Yol erişilebilirliği", group: "transport" },
  { id: "serviceTime", name: "Hizmet erişim süreleri", group: "transport" },
  { id: "busLines", name: "Otobüs hatları", group: "transit" },
  { id: "ferryLines", name: "Feribot hatları", group: "transit" },
  { id: "tramLines", name: "Tramvay ağı", group: "transit" },
  { id: "metroLines", name: "Metro ağı", group: "transit" },
  { id: "underground", name: "Yer altı görünümü", group: "transit" },
  { id: "railLines", name: "Banliyö ağı", group: "transit" },
  { id: "hsrLines", name: "Hızlı tren ağı", group: "transit" },
  { id: "airRoutes", name: "Havalimanı ve uçuş rotaları", group: "transit" },
  { id: "passengers", name: "Yolcu yoğunluğu", group: "transit" },
  { id: "hubs", name: "Aktarma merkezleri", group: "transit" },
];

export const INFO_LAYER_NAMES: Record<InfoLayerId, string> = {
  none: "Normal görünüm",
  ...(Object.fromEntries(INFO_LAYERS.map((l) => [l.id, l.name])) as Record<Exclude<InfoLayerId, "none">, string>),
};

/** Hizmet türü seçilen katmanlar (menüde hizmet düğmeleri çıkar). */
export const SERVICE_LAYERS: readonly InfoLayerId[] = ["coverage", "serviceTime"];

/** Katman hesabının o ana bağlı girdileri. */
export interface InfoLayerOptions {
  /** Trafik katmanının saati (verilmezse oyun saati). */
  hour?: number;
  /** Seçili yapı: hizmet erişim süreleri katmanı yalnızca onun ulaştıklarını gösterir. */
  selected?: number | null;
}

export { hexToRgb, LAYER_COLORS, rampColor, type InfoLayerData, type LegendIcon, type LegendItem } from "./layerKit";

function utilityLayer(sim: Simulation, kind: "power" | "water"): InfoLayerData {
  const city = sim.city;
  const world = sim.world;
  const net = kind === "power" ? sim.power : sim.water;
  const layer = kind === "power" ? world.power : world.pipes;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  let liveTiles = 0;
  let deadTiles = 0;
  const live = hexToRgb(kind === "power" ? LAYER_COLORS.line : LAYER_COLORS.pipe);
  const dead = hexToRgb(kind === "power" ? LAYER_COLORS.lineDim : LAYER_COLORS.pipeDim);
  for (let z = 0; z < world.height; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x;
      if (!layer[i]) continue;
      const n = net.netAt(world, x, z);
      if (n >= 0 && net.sourceNets.has(n)) {
        paintTile(tiles, i, live, 0.85);
        liveTiles++;
      } else {
        paintTile(tiles, i, dead, 0.8);
        deadTiles++;
      }
    }
  }
  for (const b of city.index().all) {
    const p = city.profileOf(b);
    const s = city.sims.get(b.id);
    if (!s) continue;
    const produces = kind === "power" ? p.electricityProduction > 0 : p.waterProduction > 0;
    const stores = kind === "water" && p.waterStorage > 0;
    const needs = kind === "power" ? p.operationalRequirements.power : p.operationalRequirements.water;
    const served = kind === "power" ? s.powered : s.watered;
    const netId = kind === "power" ? s.powerNet : s.waterNet;
    if (produces) {
      const key = s.producing ? "producer" : "stopped";
      buildings.set(b.id, rgba(s.producing ? (kind === "power" ? LAYER_COLORS.producer : LAYER_COLORS.waterProducer) : LAYER_COLORS.stopped));
      c.add(key);
    } else if (stores) {
      buildings.set(b.id, rgba(s.producing ? LAYER_COLORS.tower : LAYER_COLORS.stopped));
      c.add(s.producing ? "tower" : "stopped");
    } else if (needs) {
      if (served) {
        buildings.set(b.id, rgba(kind === "power" ? LAYER_COLORS.served : LAYER_COLORS.watered));
        c.add("served");
      } else if (netId >= 0 && net.sourceNets.has(netId)) {
        buildings.set(b.id, rgba(LAYER_COLORS.outage));
        c.add("outage");
      } else {
        buildings.set(b.id, rgba(LAYER_COLORS.unconnected));
        c.add("unconnected");
      }
    }
  }
  if (kind === "power") {
    return {
      id: "power",
      tiles,
      buildings,
      smooth: false,
      note: "Yapılar elektriği hatlardan ve bitişik yapılardan alır. Üretim yetmezse önce en düşük öncelikli yapılar kesilir.",
      legend: [
        ...visible([
          item(LAYER_COLORS.producer, "Santral (çalışıyor)", "bolt", c.get("producer")),
          item(LAYER_COLORS.stopped, "Santral durdu (suyu yok)", "pause", c.get("stopped")),
          item(LAYER_COLORS.served, "Elektriği var", "check", c.get("served")),
          item(LAYER_COLORS.outage, "Kesinti: üretim yetmiyor", "cross", c.get("outage")),
          item(LAYER_COLORS.unconnected, "Şebekeye bağlı değil", "dash", c.get("unconnected")),
        ]),
        item(LAYER_COLORS.line, "Hat (santrale bağlı)", "line", liveTiles, "kare"),
        item(LAYER_COLORS.lineDim, "Hat (santrale ulaşmıyor)", "line", deadTiles, "kare"),
      ],
    };
  }
  return {
    id: "water",
    tiles,
    buildings,
    smooth: false,
    note: "Borular yer altındadır; yalnızca bu katmanda ve boru aracında görünür. Pompa ve arıtma tesisi elektrik ister.",
    legend: [
      ...visible([
        item(LAYER_COLORS.waterProducer, "Su tesisi (çalışıyor)", "drop", c.get("producer")),
        item(LAYER_COLORS.tower, "Su deposu", "tank", c.get("tower")),
        item(LAYER_COLORS.stopped, "Tesis durdu (elektriği yok)", "pause", c.get("stopped")),
        item(LAYER_COLORS.watered, "Suyu var", "check", c.get("served")),
        item(LAYER_COLORS.outage, "Su yetmiyor", "cross", c.get("outage")),
        item(LAYER_COLORS.unconnected, "Şebekeye bağlı değil", "dash", c.get("unconnected")),
      ]),
      item(LAYER_COLORS.pipe, "Boru (tesise bağlı)", "pipe", liveTiles, "kare"),
      item(LAYER_COLORS.pipeDim, "Boru (tesise ulaşmıyor)", "pipe", deadTiles, "kare"),
    ],
  };
}

const COVERAGE_CLASS_COLOR = {
  good: LAYER_COLORS.good,
  mid: LAYER_COLORS.mid,
  low: LAYER_COLORS.bad,
  none: LAYER_COLORS.empty,
} as const;

function coverageLayer(sim: Simulation, type: ServiceType): InfoLayerData {
  const city = sim.city;
  const world = sim.world;
  const field = sim.services.field(type);
  const tiles = new Uint8Array(field.length * 4);
  for (let i = 0; i < field.length; i++) {
    const v = field[i];
    if (v <= 0) continue;
    paintTile(tiles, i, rampColor(v), 0.5);
  }
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of city.index().all) {
    const p = city.profileOf(b);
    const s = city.sims.get(b.id);
    if (!s) continue;
    if (p.serviceType === type) {
      buildings.set(b.id, rgba(s.active ? LAYER_COLORS.service : LAYER_COLORS.stopped));
      c.add(s.active ? "service" : "stopped");
      continue;
    }
    if (p.residentialCapacity <= 0 || !s.access) continue;
    // Konut rengi lejanttaki sınıfla birebir aynıdır (zemin ise sürekli rampayla boyanır).
    const v = s.access.service[type];
    const key = v >= 2 / 3 ? "good" : v >= 1 / 3 ? "mid" : v > 0 ? "low" : "none";
    buildings.set(b.id, rgba(COVERAGE_CLASS_COLOR[key]));
    c.add(key);
  }
  void world;
  return {
    id: "coverage",
    tiles,
    buildings,
    smooth: true,
    note: `${SERVICE_NAMES[type]}: kapsam yol üzerinden, serbest akıştaki otomobil süresiyle ölçülür (yarıçap × 100 m × 1,3 ÷ 500 m/dk sınırı); yolu olmayan konut kapsam dışındadır. Kapasitesi aşılan yapının kapsamı zayıflar.`,
    legend: visible([
      item(LAYER_COLORS.service, "Hizmet yapısı", "star", c.get("service")),
      item(LAYER_COLORS.stopped, "Hizmet yapısı çalışmıyor", "pause", c.get("stopped")),
      item(COVERAGE_CLASS_COLOR.good, "Konut: kapsam iyi", "check", c.get("good")),
      item(COVERAGE_CLASS_COLOR.mid, "Konut: kapsam orta", "dot", c.get("mid")),
      item(COVERAGE_CLASS_COLOR.low, "Konut: kapsam zayıf", "dot", c.get("low")),
      item(COVERAGE_CLASS_COLOR.none, "Konut: kapsam dışında", "cross", c.get("none")),
    ]).concat(c.get("good") + c.get("mid") + c.get("low") + c.get("none") === 0 ? [item(LAYER_COLORS.mid, "Kapsam alanı (zemin)", "dot", null)] : []),
  };
}

const DENSITY_STEPS = [5, 15, 40] as const;

function densityLayer(sim: Simulation): InfoLayerData {
  const city = sim.city;
  const world = sim.world;
  const W = world.width;
  const H = world.height;
  const per = new Float32Array(W * H);
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of city.index().homes) {
    const s = city.sims.get(b.id);
    const people = s?.occupants ?? 0;
    const area = Math.max(1, b.w * b.d);
    const d = people / area;
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) per[z * W + x] = d;
    if (people <= 0) {
      buildings.set(b.id, rgba(LAYER_COLORS.empty));
      c.add("empty");
      continue;
    }
    const step = d <= DENSITY_STEPS[0] ? 0 : d <= DENSITY_STEPS[1] ? 1 : d <= DENSITY_STEPS[2] ? 2 : 3;
    buildings.set(b.id, rgba(LAYER_COLORS.density[step]));
    c.add(`d${step}`);
  }
  // Zemin: yakın çevreye yayılmış yoğunluk (iki geçişli kutu bulanıklığı, yarıçap 2).
  const blurred = boxBlur(boxBlur(per, W, H, 2, true), W, H, 2, false);
  const tiles = new Uint8Array(W * H * 4);
  for (let i = 0; i < blurred.length; i++) {
    const d = blurred[i];
    if (d < 0.25) continue;
    const step = d <= DENSITY_STEPS[0] ? 0 : d <= DENSITY_STEPS[1] ? 1 : d <= DENSITY_STEPS[2] ? 2 : 3;
    paintTile(tiles, i, hexToRgb(LAYER_COLORS.density[step]), Math.min(0.55, 0.2 + d / 30));
  }
  return {
    id: "density",
    tiles,
    buildings,
    smooth: true,
    note: "Konut başına düşen kişi, yapının kapladığı kare sayısına bölünür. Zemin rengi yakın çevredeki ortalamadır.",
    legend: visible([
      // Yoğunluk kesirli olabilir (ör. 2×2 konutta 22 kişi = 5,5): aralıklar sınırı paylaşır.
      item(LAYER_COLORS.density[0], `Seyrek (kare başına ${DENSITY_STEPS[0]} kişiye kadar)`, "dot", c.get("d0")),
      item(LAYER_COLORS.density[1], `Orta (${DENSITY_STEPS[0]}–${DENSITY_STEPS[1]})`, "dot", c.get("d1")),
      item(LAYER_COLORS.density[2], `Yoğun (${DENSITY_STEPS[1]}–${DENSITY_STEPS[2]})`, "dot", c.get("d2")),
      item(LAYER_COLORS.density[3], `Çok yoğun (${withSuffix(DENSITY_STEPS[2], "ablative")} fazla)`, "dot", c.get("d3")),
      item(LAYER_COLORS.empty, "Boş konut", "dash", c.get("empty")),
    ]),
  };
}

function boxBlur(src: Float32Array, W: number, H: number, r: number, horizontal: boolean): Float32Array {
  const out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let a = 0; a < (horizontal ? H : W); a++) {
    for (let b = 0; b < (horizontal ? W : H); b++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const t = b + k;
        if (t < 0 || t >= (horizontal ? W : H)) continue;
        sum += horizontal ? src[a * W + t] : src[t * W + a];
      }
      out[horizontal ? a * W + b : b * W + a] = sum / n;
    }
  }
  return out;
}

function occupancyLayer(sim: Simulation): InfoLayerData {
  const city = sim.city;
  const world = sim.world;
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of city.index().homes) {
    const s = city.sims.get(b.id);
    const cap = city.profileOf(b).residentialCapacity;
    if (!s || cap <= 0) continue;
    const occ = s.occupants / cap;
    let key: string;
    let color: string;
    if (!s.active) {
      key = "inactive";
      color = LAYER_COLORS.outage;
    } else if (s.occupants === 0) {
      key = "empty";
      color = LAYER_COLORS.empty;
    } else if (occ < 0.5) {
      key = "low";
      color = LAYER_COLORS.occupancy[0];
    } else if (occ < 0.95) {
      key = "mid";
      color = LAYER_COLORS.occupancy[1];
    } else {
      key = "full";
      color = LAYER_COLORS.occupancy[2];
    }
    buildings.set(b.id, rgba(color));
    c.add(key);
  }
  return {
    id: "occupancy",
    tiles: new Uint8Array(world.width * world.height * 4),
    buildings,
    smooth: false,
    note: "Yalnızca konutlar boyanır. Elektriği ya da suyu olmayan konuta kimse taşınmaz.",
    legend: visible([
      item(LAYER_COLORS.occupancy[2], "Dolu (%95 ve üstü)", "check", c.get("full")),
      item(LAYER_COLORS.occupancy[1], "Doluyor (%50–94)", "dot", c.get("mid")),
      item(LAYER_COLORS.occupancy[0], "Az dolu (%50'nin altı)", "dot", c.get("low")),
      item(LAYER_COLORS.empty, "Boş", "dash", c.get("empty")),
      item(LAYER_COLORS.outage, "Kullanılamıyor (elektrik ya da su yok)", "cross", c.get("inactive")),
    ]),
  };
}

function happinessLayer(sim: Simulation): InfoLayerData {
  const city = sim.city;
  const world = sim.world;
  const buildings = new Map<number, RGBA>();
  const c = new Counter();
  for (const b of city.index().homes) {
    const s = city.sims.get(b.id);
    if (!s) continue;
    if (s.happiness === null || s.occupants === 0) {
      buildings.set(b.id, rgba(LAYER_COLORS.empty));
      c.add("empty");
      continue;
    }
    // Arayüz mutluluğu yuvarlanmış gösterir; katman da aynı sayıya göre boyar (74,6 → 75 → "Mutlu").
    const h = Math.round(s.happiness);
    const step = h < 35 ? 0 : h < 55 ? 1 : h < 75 ? 2 : 3;
    buildings.set(b.id, rgba(LAYER_COLORS.happiness[step]));
    c.add(`h${step}`);
  }
  return {
    id: "happiness",
    tiles: new Uint8Array(world.width * world.height * 4),
    buildings,
    smooth: false,
    note: "Konuttaki hanelerin ortalama mutluluğu. 35'in altında kalan haneler zamanla şehirden ayrılır.",
    legend: visible([
      item(LAYER_COLORS.happiness[3], "Mutlu (75–100)", "check", c.get("h3")),
      item(LAYER_COLORS.happiness[2], "Memnun (55–74)", "dot", c.get("h2")),
      item(LAYER_COLORS.happiness[1], "Kararsız (35–54)", "dot", c.get("h1")),
      item(LAYER_COLORS.happiness[0], "Mutsuz (35'in altı)", "cross", c.get("h0")),
      item(LAYER_COLORS.empty, "Boş konut", "dash", c.get("empty")),
    ]),
  };
}

/** Seçilen katmanın verisini o anki simülasyon durumundan üretir. */
export function computeInfoLayer(sim: Simulation, id: InfoLayerId, service: ServiceType, opts: InfoLayerOptions = {}): InfoLayerData | null {
  sim.ensureFresh();
  switch (id) {
    case "roads":
      return roadNetworkLayer(sim);
    case "roadLinks":
      return roadLinksLayer(sim);
    case "traffic":
      return trafficLayer(sim, opts.hour ?? Math.floor(sim.time.minutes / 60) % 24);
    case "roadAccess":
      return roadAccessLayer(sim);
    case "busLines":
      return linesLayer(sim, "bus");
    case "ferryLines":
      return linesLayer(sim, "ferry");
    case "serviceTime":
      return serviceTimeLayer(sim, service, opts.selected ?? null);
    case "underground":
      return undergroundLayer(sim);
    case "tramLines":
      return railNetworkLayer(sim, "tram");
    case "metroLines":
      return railNetworkLayer(sim, "metro");
    case "railLines":
      return railNetworkLayer(sim, "rail");
    case "hsrLines":
      return railNetworkLayer(sim, "highSpeedRail");
    case "airRoutes":
      return airRoutesLayer(sim);
    case "passengers":
      return passengerLayer(sim);
    case "hubs":
      return hubsLayer(sim);
    case "power":
      return utilityLayer(sim, "power");
    case "water":
      return utilityLayer(sim, "water");
    case "coverage":
      return coverageLayer(sim, service);
    case "density":
      return densityLayer(sim);
    case "occupancy":
      return occupancyLayer(sim);
    case "happiness":
      return happinessLayer(sim);
    default:
      return null;
  }
}

/** Testler için: bir yapının katmandaki rengi (yoksa null). */
export function buildingColor(data: InfoLayerData, b: Building): string | null {
  const c = data.buildings.get(b.id);
  if (!c) return null;
  return `#${((1 << 24) | (c[0] << 16) | (c[1] << 8) | c[2]).toString(16).slice(1)}`;
}
