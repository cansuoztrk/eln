/**
 * Raylı sistem kataloğu (Aşama 4): ray türleri, ray araçları ve sekiz yönlü bağlantı kuralları.
 * Ulaşım kataloğu gibi tek kaynaktır: yeni bir ray türü ya da araç bu tablolara bir satır
 * eklenerek gelir. Araç ile ray arasındaki uyum da buradaki veriyle belirlenir (`tracks`);
 * örneğin hızlı tren metro ya da tramvay rayına giremez çünkü onun listesinde yoktur.
 *
 * Ölçek: 1 kare = 100 m. Hız km/sa, ivme m/s², bedel ₺, bakım ₺/ay, uzunluk m.
 */

import { TILE_METERS } from "./units";

// ───────────── Sekiz yön ─────────────

/**
 * Ray bağlantı yönleri (bağlantı maskesi bitleriyle aynı sıra): 0 kuzey (−z), 1 kuzeydoğu,
 * 2 doğu (+x), 3 güneydoğu, 4 güney (+z), 5 güneybatı, 6 batı (−x), 7 kuzeybatı.
 * Çift numaralılar kare kenarından, tek numaralılar köşeden (çapraz) komşuya gider.
 */
export const DIR8_DX: readonly number[] = [0, 1, 1, 1, 0, -1, -1, -1];
export const DIR8_DZ: readonly number[] = [-1, -1, 0, 1, 1, 1, 0, -1];
export const DIR8_NAMES: readonly string[] = ["kuzey", "kuzeydoğu", "doğu", "güneydoğu", "güney", "güneybatı", "batı", "kuzeybatı"];

export function oppositeDir(d: number): number {
  return (d + 4) & 7;
}

/** İki yön arasındaki dönüş, 45° adımıyla (0 düz, 1 = 45°, 2 = 90°, 3 = 135°, 4 = geri). */
export function turnSteps(a: number, b: number): number {
  const t = (a - b) & 7;
  return t > 4 ? 8 - t : t;
}

export function isDiagonalDir(d: number): boolean {
  return (d & 1) === 1;
}

/** Bir kareden komşusuna gidilen yol (m): kenar komşusu 100 m, köşe komşusu 141,4 m. */
export function stepMeters(d: number): number {
  return d & 1 ? TILE_METERS * Math.SQRT2 : TILE_METERS;
}

/** Komşu kareye giden yön; komşu değilse −1. */
export function dirTo(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) > 1 || Math.abs(dz) > 1 || (dx === 0 && dz === 0)) return -1;
  for (let d = 0; d < 8; d++) if (DIR8_DX[d] === dx && DIR8_DZ[d] === dz) return d;
  return -1;
}

/** Eksen yönleri: 0 = doğu–batı (x boyunca: 2, 6), 1 = kuzey–güney (z boyunca: 0, 4). */
export function axisDirs(axis: 0 | 1): readonly [number, number] {
  return axis === 0 ? [2, 6] : [0, 4];
}

// ───────────── Ray türleri ─────────────

/** Ray ailesi: bağlantılar yalnızca aynı ailedeki türler arasında kurulur. */
export type TrackFamily = "tram" | "metro" | "rail" | "air";
/** Ray aileleri (altyapı bakımı ve katmanlar bu sırayla). */
export const TRACK_FAMILIES: readonly TrackFamily[] = ["tram", "metro", "rail", "air"];
/** 0: yüzey (`world.track`), 1: yer altı (`world.tunnel`). */
export type TrackLevel = 0 | 1;

export type TrackTypeId = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type TrackTypeKey = "tram" | "tramSingle" | "metro" | "commuter" | "highSpeed" | "taxiway" | "runway";

export interface TrackTypeDef {
  id: TrackTypeId;
  key: TrackTypeKey;
  name: string;
  /** İngilizce küçük üst etiket (lang="en"). */
  eyebrow: string;
  description: string;
  family: TrackFamily;
  level: TrackLevel;
  /** 2: iki yönlü çift hat; 1: tek hat (karşılıklı seferler birbirini bekler). */
  tracks: 1 | 2;
  /** Rayın hız sınırı (km/sa). */
  maxSpeedKmh: number;
  /** Viraj hız sınırı: 45° ve 90° dönüşte (km/sa). */
  curveSpeedKmh: readonly [number, number];
  /** Bir karede izin verilen en büyük dönüş (45° adımı): 0 yalnızca düz, 1 = 45°, 2 = 90°. */
  maxTurn: 0 | 1 | 2;
  /**
   * Yolla ilişkisi: "shared" yol karesinde yolla birlikte (sokak tramvayı), "viaduct" yolun
   * üstünden düz bir geçitle geçer, "none" yol karesine giremez. Yer altı türleri yoldan bağımsızdır.
   */
  road: "shared" | "viaduct" | "none";
  /** Suyu ray köprüsüyle geçebilir mi. */
  bridges: boolean;
  /** Bir ray karesinin köşeleri arasındaki en büyük fark (yer altında sınır yok). */
  maxSlope: number;
  /** Kare başına yapım bedeli (₺). */
  costPerTile: number;
  /** Kare başına aylık bakım (₺). */
  upkeepPerTile: number;
  /** Elektrikli hat: üzerindeki araçlar elektrikle çalışır. */
  electrified: boolean;
  /** Harita, katman ve çizim rengi. */
  color: string;
}

export const TRACK_TYPES: Readonly<Record<TrackTypeId, TrackTypeDef>> = {
  1: {
    id: 1,
    key: "tram",
    name: "Tramvay hattı",
    eyebrow: "Tramway",
    description: "Çift hatlı tramvay yolu: karşılıklı tramvaylar birbirini beklemeden geçer.",
    family: "tram",
    level: 0,
    tracks: 2,
    maxSpeedKmh: 50,
    curveSpeedKmh: [30, 20],
    maxTurn: 2,
    road: "shared",
    bridges: true,
    maxSlope: 0.75,
    costPerTile: 1_600,
    upkeepPerTile: 16,
    electrified: true,
    color: "#d46a9b",
  },
  2: {
    id: 2,
    key: "tramSingle",
    name: "Tek hatlı tramvay",
    eyebrow: "Single track",
    description: "Ucuz, tek hatlı tramvay yolu. Karşılıklı tramvaylar birbirini bekler: sefer aralığı uzar.",
    family: "tram",
    level: 0,
    tracks: 1,
    maxSpeedKmh: 50,
    curveSpeedKmh: [30, 20],
    maxTurn: 2,
    road: "shared",
    bridges: true,
    maxSlope: 0.75,
    costPerTile: 1_000,
    upkeepPerTile: 10,
    electrified: true,
    color: "#e08fb5",
  },
  3: {
    id: 3,
    key: "metro",
    name: "Metro tüneli",
    eyebrow: "Subway",
    description: "Yer altında çift hatlı tünel; yollardan, yapılardan ve sudan bağımsızdır.",
    family: "metro",
    level: 1,
    tracks: 2,
    maxSpeedKmh: 80,
    curveSpeedKmh: [55, 0],
    maxTurn: 1,
    road: "none",
    bridges: false,
    maxSlope: Infinity,
    costPerTile: 5_200,
    upkeepPerTile: 45,
    electrified: true,
    color: "#c25bd6",
  },
  4: {
    id: 4,
    key: "commuter",
    name: "Banliyö demiryolu",
    eyebrow: "Railway",
    description: "Çift hatlı elektrikli demiryolu; banliyö trenleri de hızlı trenler de kullanabilir.",
    family: "rail",
    level: 0,
    tracks: 2,
    maxSpeedKmh: 120,
    curveSpeedKmh: [80, 0],
    maxTurn: 1,
    road: "viaduct",
    bridges: true,
    maxSlope: 0.5,
    costPerTile: 2_200,
    upkeepPerTile: 22,
    electrified: true,
    color: "#8d7ae0",
  },
  5: {
    id: 5,
    key: "highSpeed",
    name: "Hızlı tren yolu",
    eyebrow: "High-speed",
    description: "Hızlı trenler için yüksek hızlı çift hat. Geniş virajlar ve az eğim ister; banliyö trenleri de kullanabilir.",
    family: "rail",
    level: 0,
    tracks: 2,
    maxSpeedKmh: 250,
    curveSpeedKmh: [160, 0],
    maxTurn: 1,
    road: "viaduct",
    bridges: true,
    maxSlope: 0.35,
    costPerTile: 6_500,
    upkeepPerTile: 60,
    electrified: true,
    color: "#6a6fe0",
  },
  6: {
    id: 6,
    key: "taxiway",
    name: "Taksi yolu",
    eyebrow: "Taxiway",
    description: "Uçakların apron ile pist arasında yavaşça ilerlediği yol.",
    family: "air",
    level: 0,
    tracks: 1,
    maxSpeedKmh: 35,
    curveSpeedKmh: [25, 15],
    maxTurn: 2,
    road: "none",
    bridges: false,
    maxSlope: 0.3,
    costPerTile: 900,
    upkeepPerTile: 8,
    electrified: false,
    color: "#9aa3ad",
  },
  7: {
    id: 7,
    key: "runway",
    name: "Pist",
    eyebrow: "Runway",
    description: "Kalkış ve iniş pisti. Düz olmalı; uzunluğu hangi uçakların kullanabileceğini belirler.",
    family: "air",
    level: 0,
    tracks: 1,
    maxSpeedKmh: 300,
    curveSpeedKmh: [0, 0],
    maxTurn: 0,
    road: "none",
    bridges: false,
    maxSlope: 0.25,
    costPerTile: 4_000,
    upkeepPerTile: 40,
    electrified: false,
    color: "#59616b",
  },
};

export const MAX_TRACK_TYPE = 7;

export function isTrackTypeId(v: number): v is TrackTypeId {
  return Number.isInteger(v) && v >= 1 && v <= MAX_TRACK_TYPE;
}

/** Ray türü tanımı; geçersiz kimlikte null. */
export function trackTypeDef(id: number): TrackTypeDef | null {
  return isTrackTypeId(id) ? TRACK_TYPES[id] : null;
}

export const TRACK_BY_KEY: Readonly<Record<TrackTypeKey, TrackTypeDef>> = Object.fromEntries(Object.values(TRACK_TYPES).map((t) => [t.key, t])) as Record<TrackTypeKey, TrackTypeDef>;

/** İki ray türü aynı karede/komşu karelerde birbirine bağlanabilir mi (aynı aile). */
export function tracksConnect(a: number, b: number): boolean {
  const da = trackTypeDef(a);
  const db = trackTypeDef(b);
  return !!da && !!db && da.family === db.family && da.level === db.level;
}

/** Bir dönüşte (45° adımı) bu rayın hız sınırı (km/sa); izin verilmeyen dönüşte 0. */
export function curveLimitKmh(def: TrackTypeDef, steps: number): number {
  if (steps === 0) return def.maxSpeedKmh;
  if (steps > def.maxTurn) return 0;
  return Math.min(def.maxSpeedKmh, def.curveSpeedKmh[steps - 1]);
}

/** Yol üstü geçidin (viyadük) kare başına ek bedeli ve aylık bakımı. */
export const VIADUCT_COST_PER_TILE = 2_800;
export const VIADUCT_UPKEEP_PER_TILE = 28;

// ───────────── Ray araçları ─────────────

export type RailModeId = "tram" | "metro" | "rail" | "highSpeedRail";
export const RAIL_MODES: readonly RailModeId[] = ["tram", "metro", "rail", "highSpeedRail"];

export interface RailVehicleDef {
  mode: RailModeId;
  name: string;
  eyebrow: string;
  /** Girebildiği ray türleri (uyumluluk verisi). */
  tracks: readonly TrackTypeKey[];
  /** Vagon sayısı ve vagon boyu (m): tren boyu = vagon × boy; peron en az bu kadar uzun olmalı. */
  cars: number;
  carLengthM: number;
  /** Tren başına yolcu kapasitesi. */
  capacity: number;
  maxSpeedKmh: number;
  /** Kalkış ivmesi ve fren yavaşlaması (m/s²). */
  accel: number;
  decel: number;
  /** İstasyonda bekleme (dk). */
  dwellMinutes: number;
  /** Bir aracın satın alma bedeli (₺). */
  price: number;
  /** Araç başına günlük işletme gideri (₺; personel, bakım), 17 saatlik sefer günü için. */
  dailyCost: number;
  /** Elektrik gideri: araç-km başına ₺ (yalnızca elektrikli araçlar). */
  energyPerKm: number;
  /** Bir depo yerinin kaç araç kapladığı. */
  depotSlots: number;
}

export const RAIL_VEHICLES: Readonly<Record<RailModeId, RailVehicleDef>> = {
  tram: {
    mode: "tram",
    name: "Tramvay",
    eyebrow: "Tram",
    tracks: ["tram", "tramSingle"],
    cars: 3,
    carLengthM: 11,
    capacity: 200,
    maxSpeedKmh: 70,
    accel: 1.2,
    decel: 1.3,
    dwellMinutes: 0.4,
    price: 60_000,
    dailyCost: 150,
    energyPerKm: 0.25,
    depotSlots: 1,
  },
  metro: {
    mode: "metro",
    name: "Metro treni",
    eyebrow: "Metro",
    tracks: ["metro"],
    cars: 6,
    carLengthM: 20,
    capacity: 900,
    maxSpeedKmh: 80,
    accel: 1.0,
    decel: 1.1,
    dwellMinutes: 0.5,
    price: 240_000,
    dailyCost: 420,
    energyPerKm: 0.6,
    depotSlots: 1,
  },
  rail: {
    mode: "rail",
    name: "Banliyö treni",
    eyebrow: "Commuter",
    tracks: ["commuter", "highSpeed"],
    cars: 6,
    carLengthM: 22,
    capacity: 1_100,
    maxSpeedKmh: 140,
    accel: 0.8,
    decel: 0.9,
    dwellMinutes: 1,
    price: 320_000,
    dailyCost: 600,
    energyPerKm: 0.8,
    depotSlots: 1,
  },
  highSpeedRail: {
    mode: "highSpeedRail",
    name: "Hızlı tren",
    eyebrow: "High-speed",
    tracks: ["highSpeed", "commuter"],
    cars: 8,
    carLengthM: 25,
    capacity: 450,
    maxSpeedKmh: 280,
    accel: 0.5,
    decel: 0.6,
    dwellMinutes: 2,
    price: 900_000,
    dailyCost: 2_200,
    energyPerKm: 2.0,
    depotSlots: 2,
  },
};

/**
 * Durak aralığı: bir bacakta tren, o bacağın ray ve araç sınırının bu oranına bile çıkamıyorsa
 * istasyonlar o araç için fazla yakındır (hat uyarısı). Eşik uzaklığı aracın ivme, fren ve hız
 * değerlerinden doğar; kendi rayında, durup kalkan bir tren için yaklaşık tramvayda 110 m, metroda
 * 170 m, banliyöde 640 m, hızlı trende 4 km.
 */
export const STOP_SPACING_RATIO = 0.6;

/** Ray ailesi → bu ailede çalışan ray araçları. */
export function railModesOfFamily(family: TrackFamily): RailModeId[] {
  return RAIL_MODES.filter((m) => RAIL_VEHICLES[m].tracks.some((k) => TRACK_BY_KEY[k].family === family));
}

/** Aracın ailesi (girebildiği ilk rayın ailesi; bütün rayları aynı ailedendir). */
export function railFamilyOf(mode: RailModeId): TrackFamily {
  return TRACK_BY_KEY[RAIL_VEHICLES[mode].tracks[0]].family;
}

/** Aracın yer düzeyi (metro yer altında). */
export function railLevelOf(mode: RailModeId): TrackLevel {
  return TRACK_BY_KEY[RAIL_VEHICLES[mode].tracks[0]].level;
}

/** Tren boyu (m). */
export function trainLengthM(v: RailVehicleDef): number {
  return v.cars * v.carLengthM;
}

/** Ray ağında ilerleyen bir aracın rota ve hız profili için gereken değerleri (tren ya da taksideki uçak). */
export type TrackMover = Pick<RailVehicleDef, "tracks" | "maxSpeedKmh" | "accel" | "decel">;

/** Bu araç bu ray türünde gidebilir mi (veri odaklı uyum). */
export function vehicleFits(v: Pick<TrackMover, "tracks">, trackType: number): boolean {
  const d = trackTypeDef(trackType);
  return !!d && v.tracks.includes(d.key);
}

/** Aracın bu rayda (ve dönüşte) çıkabildiği en yüksek hız (km/sa); giremiyorsa 0. */
export function vehicleLimitKmh(v: TrackMover, trackType: number, turn: number): number {
  const d = trackTypeDef(trackType);
  if (!d || !v.tracks.includes(d.key)) return 0;
  return Math.min(v.maxSpeedKmh, curveLimitKmh(d, turn));
}
