/**
 * Ulaşım kataloğu (Aşama 3): yol türleri, köprü türleri, ulaşım biçimleri ve araç türleri.
 * Yapı kataloğu gibi tek kaynaktır; yeni bir yol/köprü/araç türü bu tablolara bir satır
 * eklenerek gelir (çizim tarafında bir görünüm de eklenir). Ulaşım simülasyonunun denge
 * sabitleri (yolculuk oranları, tıkanıklık formülü, bekleme süreleri) `sim/balance.ts`
 * içindeki `TRANSPORT` bölümündedir.
 *
 * Ölçek: 1 kare = 100 m. Hız km/sa, kapasite yön başına araç/saat, bedel ₺, bakım ₺/ay.
 */

import { BALANCE } from "../economy/balance";
import { RAIL_VEHICLES, type RailModeId } from "./rail";
import { TILE_METERS } from "./units";

export { TILE_METERS };

// ───────────── Yol türleri ─────────────

/**
 * Yol türü kimliği `world.road` dizisinde saklanır (0 = yol yok). 1 = Şehir yolu: Aşama 1–2
 * kayıtlarındaki bütün yollar bu türdür, böylece eski kayıtlar dönüştürülmeden açılır.
 */
export type RoadTypeId = 1 | 2 | 3 | 4 | 5;
export type RoadTypeKey = "street" | "local" | "arterial" | "boulevard" | "highway";

export interface RoadTypeDef {
  id: RoadTypeId;
  key: RoadTypeKey;
  name: string;
  /** İngilizce küçük üst etiket (lang="en"). */
  eyebrow: string;
  description: string;
  /** Kare başına yapım bedeli (₺). */
  costPerTile: number;
  /** Kare başına aylık bakım (₺). */
  upkeepPerTile: number;
  /** Serbest akış hızı (hız sınırı), km/sa. */
  speedKmh: number;
  /** Yön başına şerit sayısı. */
  lanes: number;
  /** Şerit başına saatlik araç kapasitesi. */
  laneCapacity: number;
  /** Yapılar bu yoldan giriş alabilir mi (otoyolda hayır). */
  entrances: boolean;
  /** Yayalar bu yolu kullanabilir mi (otoyolda hayır). */
  pedestrians: boolean;
  /** Kavşak gecikmesi çarpanı (otoyol kavşakları katlıdır, neredeyse beklemesizdir). */
  junctionFactor: number;
  /** Harita ve bilgi katmanı rengi. */
  color: string;
}

export const ROAD_TYPES: Readonly<Record<RoadTypeId, RoadTypeDef>> = {
  1: {
    id: 1,
    key: "street",
    name: "Şehir yolu",
    eyebrow: "Street",
    description: "İki şeritli, kaldırımlı mahalle caddesi. Her yapı buradan giriş alabilir.",
    costPerTile: BALANCE.roadPerTile,
    upkeepPerTile: 8,
    speedKmh: 50,
    lanes: 1,
    laneCapacity: 900,
    entrances: true,
    pedestrians: true,
    junctionFactor: 1,
    color: "#c9c3b8",
  },
  2: {
    id: 2,
    key: "local",
    name: "Yerel yol",
    eyebrow: "Lane",
    description: "Dar, yavaş ve ucuz sokak. Az trafikli konut aralarına uygun.",
    costPerTile: 250,
    upkeepPerTile: 5,
    speedKmh: 30,
    lanes: 1,
    laneCapacity: 600,
    entrances: true,
    pedestrians: true,
    junctionFactor: 0.8,
    color: "#9fa6ad",
  },
  3: {
    id: 3,
    key: "arterial",
    name: "Ana arter",
    eyebrow: "Arterial",
    description: "Yön başına iki şerit. Mahalleleri birbirine bağlayan ana cadde.",
    costPerTile: 900,
    upkeepPerTile: 15,
    speedKmh: 60,
    lanes: 2,
    laneCapacity: 900,
    entrances: true,
    pedestrians: true,
    junctionFactor: 1.2,
    color: "#e8b04a",
  },
  4: {
    id: 4,
    key: "boulevard",
    name: "Geniş bulvar",
    eyebrow: "Boulevard",
    description: "Yön başına üç şerit ve ağaçlı orta refüj. Yüksek kapasite, kavşaklarda uzun bekleme.",
    costPerTile: 1_500,
    upkeepPerTile: 24,
    speedKmh: 70,
    lanes: 3,
    laneCapacity: 900,
    entrances: true,
    pedestrians: true,
    junctionFactor: 1.4,
    color: "#e07a4a",
  },
  5: {
    id: 5,
    key: "highway",
    name: "Otoyol",
    eyebrow: "Highway",
    description: "Hızlı ve yüksek kapasiteli. Yapılar otoyoldan giriş alamaz, yaya giremez.",
    costPerTile: 2_400,
    upkeepPerTile: 36,
    speedKmh: 100,
    lanes: 3,
    laneCapacity: 1_600,
    entrances: false,
    pedestrians: false,
    junctionFactor: 0.25,
    color: "#7a8fd6",
  },
};

/** Araç çubuğundaki sıra: ucuzdan pahalıya. */
export const ROAD_TYPE_ORDER: readonly RoadTypeId[] = [2, 1, 3, 4, 5];
export const DEFAULT_ROAD_TYPE: RoadTypeId = 1;
export const MAX_ROAD_TYPE = 5;

export function isRoadTypeId(v: number): v is RoadTypeId {
  return v >= 1 && v <= MAX_ROAD_TYPE && Number.isInteger(v);
}

/** Yol türü tanımı; bilinmeyen sıfır olmayan değer şehir yolu sayılır (bozuk kayda karşı). */
export function roadTypeDef(id: number): RoadTypeDef {
  return ROAD_TYPES[(isRoadTypeId(id) ? id : DEFAULT_ROAD_TYPE) as RoadTypeId];
}

/** Yön başına saatlik araç kapasitesi. */
export function roadCapacity(def: RoadTypeDef): number {
  return def.lanes * def.laneCapacity;
}

/** Bir kareyi serbest akışta geçme süresi (dakika). */
export function minutesPerTile(speedKmh: number): number {
  return TILE_METERS / ((speedKmh * 1000) / 60);
}

// ───────────── Köprü türleri ─────────────

export type BridgeTypeId = 1 | 2 | 3;

export interface BridgeTypeDef {
  id: BridgeTypeId;
  key: "beam" | "arch" | "suspension";
  name: string;
  eyebrow: string;
  description: string;
  /** Kıyıdaki iki uç kare arasındaki en uzun açıklık (kare). */
  maxSpan: number;
  /** Köprü karesi başına yapım bedeli (₺); üstündeki yolun bedeli ayrıca eklenir. */
  costPerTile: number;
  /** Köprü karesi başına aylık bakım (₺); yol bakımına ek. */
  upkeepPerTile: number;
  /** Açıklığın ortasında tabliyenin deniz seviyesinden yüksekliği (dünya birimi). */
  clearance: number;
}

export const BRIDGE_TYPES: Readonly<Record<BridgeTypeId, BridgeTypeDef>> = {
  1: {
    id: 1,
    key: "beam",
    name: "Kiriş köprü",
    eyebrow: "Beam",
    description: "Ayaklar üzerinde düz tabliye. Kısa geçişler için en ucuzu.",
    maxSpan: 8,
    costPerTile: 2_600,
    upkeepPerTile: 30,
    clearance: 0.75,
  },
  2: {
    id: 2,
    key: "arch",
    name: "Kemer köprü",
    eyebrow: "Arch",
    description: "Taş görünümlü kemerler üzerinde yükselen tabliye. Orta açıklıklar.",
    maxSpan: 14,
    costPerTile: 3_800,
    upkeepPerTile: 45,
    clearance: 1.1,
  },
  3: {
    id: 3,
    key: "suspension",
    name: "Asma köprü",
    eyebrow: "Suspension",
    description: "İki kule ve taşıyıcı halatlar. Geniş boğazları geçer.",
    maxSpan: 26,
    costPerTile: 5_600,
    upkeepPerTile: 70,
    clearance: 1.6,
  },
};

export const BRIDGE_TYPE_ORDER: readonly BridgeTypeId[] = [1, 2, 3];
export const DEFAULT_BRIDGE_TYPE: BridgeTypeId = 1;

export function isBridgeTypeId(v: number): v is BridgeTypeId {
  return v === 1 || v === 2 || v === 3;
}

/**
 * `world.bridge` kodlaması: 0 = köprü yok; aksi hâlde (tür << 1) | eksen.
 * Eksen 0 = doğu–batı (x boyunca), 1 = kuzey–güney (z boyunca).
 */
export function bridgeCode(type: BridgeTypeId, axis: 0 | 1): number {
  return (type << 1) | axis;
}

export function bridgeTypeOf(code: number): BridgeTypeId | 0 {
  const t = code >> 1;
  return isBridgeTypeId(t) ? t : 0;
}

export function bridgeAxisOf(code: number): 0 | 1 {
  return (code & 1) as 0 | 1;
}

// ───────────── Ulaşım biçimleri ─────────────

/**
 * Ulaşım biçimi (mod). Yolcu yolculukları bu biçimlerden birini (ya da toplu taşımada
 * birkaçını aktarmayla) kullanır. `available: false` olanlar ileriki aşamalar için yer
 * tutar: rotalama ve yolculuk modeli onları tanır ama oyunda kurulamaz, hiçbir yolculuk
 * onlara atanmaz.
 */
export type ModeId = "walk" | "car" | "taxi" | "bus" | "ferry" | "tram" | "metro" | "rail" | "highSpeedRail" | "air" | "seaBus";

/** Biçimin altyapısı: hangi ağ üzerinde rotalanır. */
export type InfraKind = "road" | "sea" | "rail" | "air";

export interface ModeDef {
  id: ModeId;
  name: string;
  /** Hat kodunun öneki (araç tabelası ve etiketlerde: "M3", "T5"); hat kimliğiyle birleşir. */
  code: string;
  /** "foot": yürüme · "private": kendi aracı/taksi (yol ağı) · "line": tarifeli hat. */
  kind: "foot" | "private" | "line";
  infra: InfraKind;
  available: boolean;
  /** Acil hizmetler (sağlık, itfaiye, polis) bu biçimle ulaşabilir mi. */
  emergency: boolean;
  /** Hat biçimlerinde durak olabilecek yapılar. */
  stopBuildings: readonly string[];
  color: string;
}

export const MODES: Readonly<Record<ModeId, ModeDef>> = {
  walk: { id: "walk", name: "Yürüme", code: "", kind: "foot", infra: "road", available: true, emergency: false, stopBuildings: [], color: "#8fd3a7" },
  car: { id: "car", name: "Otomobil", code: "", kind: "private", infra: "road", available: true, emergency: true, stopBuildings: [], color: "#e8e2d4" },
  taxi: { id: "taxi", name: "Taksi", code: "", kind: "private", infra: "road", available: true, emergency: false, stopBuildings: [], color: "#f4c84a" },
  bus: { id: "bus", name: "Otobüs", code: "", kind: "line", infra: "road", available: true, emergency: false, stopBuildings: ["bus_stop"], color: "#4fb3e8" },
  ferry: { id: "ferry", name: "Feribot", code: "F", kind: "line", infra: "sea", available: true, emergency: false, stopBuildings: ["ferry_terminal"], color: "#5ad1c4" },
  tram: { id: "tram", name: "Tramvay", code: "T", kind: "line", infra: "rail", available: true, emergency: false, stopBuildings: ["tram_stop", "tram_station"], color: "#d46a9b" },
  metro: { id: "metro", name: "Metro", code: "M", kind: "line", infra: "rail", available: true, emergency: false, stopBuildings: ["metro_station", "metro_transfer"], color: "#c25bd6" },
  rail: { id: "rail", name: "Banliyö treni", code: "B", kind: "line", infra: "rail", available: true, emergency: false, stopBuildings: ["train_station", "intercity_station"], color: "#8d7ae0" },
  highSpeedRail: { id: "highSpeedRail", name: "Hızlı tren", code: "YHT", kind: "line", infra: "rail", available: true, emergency: false, stopBuildings: ["intercity_station", "hsr_station"], color: "#6a6fe0" },
  air: { id: "air", name: "Hava yolu", code: "U", kind: "line", infra: "air", available: false, emergency: false, stopBuildings: ["airport", "air_terminal"], color: "#9ab8f0" },
  seaBus: { id: "seaBus", name: "Deniz otobüsü", code: "D", kind: "line", infra: "sea", available: false, emergency: false, stopBuildings: ["ferry_terminal"], color: "#3fa7b8" },
};

/** Tarifeli hat biçimleri (otobüs, feribot, raylı sistemler ve uçuş hatları). */
export type LineModeId = "bus" | "ferry" | RailModeId | "air";
/** Bütün hat biçimleri (kayıt ve ücret tablosu sırası). */
export const ALL_LINE_MODES: readonly LineModeId[] = ["bus", "ferry", "tram", "metro", "rail", "highSpeedRail", "air"];
/** Şu an kurulabilen hat biçimleri (`MODES[m].available`). */
export const LINE_MODES: readonly LineModeId[] = ALL_LINE_MODES.filter((m) => MODES[m].available);

/** Raylı hat biçimi mi (raylı ağ, satın alınan araç, depo). */
export function isRailMode(m: LineModeId): m is RailModeId {
  return m === "tram" || m === "metro" || m === "rail" || m === "highSpeedRail";
}

/** Araçları satın alınan hat biçimi mi (raylı hatlar ve uçuş hatları). */
export function hasOwnedFleet(m: LineModeId): boolean {
  return m === "air" || isRailMode(m);
}

// ───────────── Araç türleri ─────────────

/** Hat aracı türü: kapasite, hız ve işletme gideri. */
export interface LineVehicleDef {
  mode: LineModeId;
  name: string;
  /** Araç başına yolcu kapasitesi. */
  capacity: number;
  /** Seyir hızı (km/sa). Otobüs yolda trafiğe uyar; bu değer üst sınırdır. */
  speedKmh: number;
  /** Durakta/iskelede bekleme (dakika). */
  dwellMinutes: number;
  /** Araç başına günlük işletme gideri (₺): yakıt, personel, bakım. */
  dailyCost: number;
  /** Trafik hesabında otomobil eşdeğeri (yalnızca yol araçları). */
  pcu: number;
  /**
   * Su üstündeki en yüksek noktası (dünya birimi, yalnızca deniz araçları): feribot bir köprünün
   * altından ancak tabliye o karede bu yükseklikteyse geçer.
   */
  airDraft: number;
}

/** Raylı aracın ortak hat aracı görünümü (ayrıntılar: `RAIL_VEHICLES`). */
function railLineVehicle(mode: RailModeId): LineVehicleDef {
  const v = RAIL_VEHICLES[mode];
  return { mode, name: v.name, capacity: v.capacity, speedKmh: v.maxSpeedKmh, dwellMinutes: v.dwellMinutes, dailyCost: v.dailyCost, pcu: 0, airDraft: 0 };
}

export const LINE_VEHICLES: Readonly<Record<LineModeId, LineVehicleDef>> = {
  bus: { mode: "bus", name: "Otobüs", capacity: 70, speedKmh: 45, dwellMinutes: 0.5, dailyCost: 70, pcu: 2.5, airDraft: 0 },
  ferry: { mode: "ferry", name: "Yolcu feribotu", capacity: 250, speedKmh: 28, dwellMinutes: 4, dailyCost: 260, pcu: 0, airDraft: 1 },
  tram: railLineVehicle("tram"),
  metro: railLineVehicle("metro"),
  rail: railLineVehicle("rail"),
  highSpeedRail: railLineVehicle("highSpeedRail"),
  // Uçuş hatlarında koltuk, hız ve gider hattın uçak türünden gelir (`catalog/air.ts` → `AIRCRAFT`);
  // bu kayıt yalnızca ortak ad içindir.
  air: { mode: "air", name: "Uçak", capacity: 0, speedKmh: 0, dwellMinutes: 0, dailyCost: 0, pcu: 0, airDraft: 0 },
};
