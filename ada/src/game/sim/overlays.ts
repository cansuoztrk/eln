import type { ServiceType } from "../catalog/buildings";
import { withSuffix } from "../core/turkish";
import type { Building } from "../world/world";
import { SERVICE_NAMES } from "./ServiceCoverageSystem";
import type { Simulation } from "./Simulation";

/**
 * Bilgi katmanları: haritayı bir konuya göre boyayan görünümler. Buradaki hesap saftır
 * (çizim motorundan bağımsız); sonuç kare başına bir renk, yapı başına bir renk ve bir
 * lejanttır. Lejanttaki sayılar o anki gerçek durumdan sayılır.
 */
export type InfoLayerId = "none" | "power" | "water" | "coverage" | "density" | "occupancy" | "happiness";

export const INFO_LAYERS: readonly { id: Exclude<InfoLayerId, "none">; name: string }[] = [
  { id: "power", name: "Elektrik" },
  { id: "water", name: "Su" },
  { id: "coverage", name: "Hizmet kapsamı" },
  { id: "density", name: "Nüfus yoğunluğu" },
  { id: "occupancy", name: "Konut doluluğu" },
  { id: "happiness", name: "Mutluluk" },
];

export const INFO_LAYER_NAMES: Record<InfoLayerId, string> = {
  none: "Normal görünüm",
  power: "Elektrik",
  water: "Su",
  coverage: "Hizmet kapsamı",
  density: "Nüfus yoğunluğu",
  occupancy: "Konut doluluğu",
  happiness: "Mutluluk",
};

/** Lejant simgesi: renk körlüğünde de ayırt edilebilsin diye her durumun bir işareti var. */
export type LegendIcon = "check" | "cross" | "dash" | "bolt" | "drop" | "tank" | "pause" | "line" | "pipe" | "dot" | "star" | "home";

export interface LegendItem {
  color: string;
  label: string;
  icon: LegendIcon;
  /** O durumdaki yapı (ya da kare) sayısı; sayılamayan öğelerde null. */
  count: number | null;
  unit?: string;
}

export interface InfoLayerData {
  id: InfoLayerId;
  /** Kare başına RGBA (sRGB, 0–255). Alfa 0: kare boyanmaz (yalnızca soluklaşır). */
  tiles: Uint8Array;
  /** Yapı kimliği → [r, g, b, a] (sRGB, 0–255). Listede olmayan yapı soluk görünür. */
  buildings: Map<number, [number, number, number, number]>;
  legend: LegendItem[];
  /** Kareler yumuşak geçişle çizilsin mi (kapsam ve yoğunluk). */
  smooth: boolean;
  /** Katmanın neyi gösterdiğine dair kısa not. */
  note: string;
}

export const LAYER_COLORS = {
  producer: "#ffd166",
  stopped: "#c9733a",
  served: "#58d68d",
  outage: "#ff5d5d",
  unconnected: "#9aa3ad",
  line: "#4cc9f0",
  lineDim: "#2f6f80",
  waterProducer: "#3a86ff",
  tower: "#8ecae6",
  watered: "#2ec4b6",
  pipe: "#3a86ff",
  pipeDim: "#2d5a7a",
  service: "#b48cff",
  good: "#58d68d",
  mid: "#ffd166",
  bad: "#ff5d5d",
  empty: "#9aa3ad",
  density: ["#ffe8a3", "#ffc15e", "#ff8f3d", "#e8553a"],
  occupancy: ["#ffd166", "#8bd17c", "#2fb67c"],
  happiness: ["#ff5d5d", "#ffd166", "#a3d977", "#2fb67c"],
} as const;

type RGBA = [number, number, number, number];

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgba(hex: string, alpha = 1): RGBA {
  const [r, g, b] = hexToRgb(hex);
  return [r, g, b, Math.round(alpha * 255)];
}

function mixHex(a: string, b: string, t: number): [number, number, number] {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return [0, 1, 2].map((i) => Math.round(x[i] + (y[i] - x[i]) * t)) as [number, number, number];
}

/** 0–1 değerini kırmızı → sarı → yeşil rampasına çevirir. */
export function rampColor(v: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  return t < 0.5 ? mixHex(LAYER_COLORS.bad, LAYER_COLORS.mid, t / 0.5) : mixHex(LAYER_COLORS.mid, LAYER_COLORS.good, (t - 0.5) / 0.5);
}

class Counter {
  private readonly counts = new Map<string, number>();
  add(key: string, n = 1): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + n);
  }
  get(key: string): number {
    return this.counts.get(key) ?? 0;
  }
}

function paintTile(tiles: Uint8Array, i: number, c: readonly number[], alpha: number): void {
  tiles[i * 4] = c[0];
  tiles[i * 4 + 1] = c[1];
  tiles[i * 4 + 2] = c[2];
  tiles[i * 4 + 3] = Math.round(alpha * 255);
}

function item(color: string, label: string, icon: LegendIcon, count: number | null, unit?: string): LegendItem {
  return unit ? { color, label, icon, count, unit } : { color, label, icon, count };
}

/** Sayısı sıfır olan yapı durumları lejantta gösterilmez (ama hat/boru öğeleri hep durur). */
function visible(items: LegendItem[]): LegendItem[] {
  return items.filter((i) => i.count === null || i.count > 0);
}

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
export function computeInfoLayer(sim: Simulation, id: InfoLayerId, service: ServiceType): InfoLayerData | null {
  sim.ensureFresh();
  switch (id) {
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
