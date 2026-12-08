/**
 * Yapı kataloğu: her yapının maliyeti, bakımı, kapasitesi ve yerleşim kuralı.
 *
 * Kapasite alanları (sakin, iş, ziyaretçi, öğrenci, hasta, hizmet alanı, elektrik, su)
 * şehir simülasyonu (Aşama 2) tarafından kullanılır; simülasyonun okuduğu birleşik değerler
 * `sim/profile.ts` içindeki `buildingProfile()` ile türetilir. Aşama 2 alanları
 * (vergi türü, iş türü, hizmet türü, su deposu …) isteğe bağlıdır; yoksa kategoriden türetilir.
 * Birimler: elektrik kW (+ üretir, − tüketir), su m³/gün (+ üretir, − tüketir),
 * su deposu m³, bakım ₺/ay, hizmet alanı kare yarıçapı, hizmet kapasitesi kişi.
 */

import type { AirFacilityDef } from "./air";
import type { RailModeId, TrackFamily } from "./rail";
import type { ModeId } from "./transport";

export type CategoryId = "residential" | "commercial" | "public" | "transport" | "social" | "energy" | "tram" | "metro" | "rail" | "air";

export interface Category {
  id: CategoryId;
  name: string;
  eyebrow: string;
  color: string;
}

export const CATEGORIES: readonly Category[] = [
  { id: "residential", name: "Konut", eyebrow: "Homes", color: "#7fd1ae" },
  { id: "commercial", name: "Ticaret", eyebrow: "Trade", color: "#f4c15d" },
  { id: "public", name: "Kamu", eyebrow: "Civic", color: "#79aef2" },
  { id: "transport", name: "Ulaşım", eyebrow: "Transit", color: "#c9c3b8" },
  { id: "social", name: "Sosyal", eyebrow: "Leisure", color: "#f29bb8" },
  { id: "energy", name: "Enerji ve altyapı", eyebrow: "Utilities", color: "#a9dc6b" },
  { id: "tram", name: "Tramvay", eyebrow: "Tram", color: "#d46a9b" },
  { id: "metro", name: "Metro", eyebrow: "Metro", color: "#c25bd6" },
  { id: "rail", name: "Demiryolu", eyebrow: "Railway", color: "#8d7ae0" },
  { id: "air", name: "Havalimanı", eyebrow: "Airport", color: "#9ab8f0" },
];

/** Toplu taşıma yapılarının kategorileri (gider türü ve iş türü için hepsi "ulaşım" sayılır). */
export const TRANSIT_CATEGORIES: ReadonlySet<CategoryId> = new Set(["transport", "tram", "metro", "rail", "air"]);

export type PlacementKind = "land" | "coast" | "beach" | "nearWater" | "roadside";

export interface Stats {
  residents?: number;
  jobs?: number;
  visitors?: number;
  students?: number;
  patients?: number;
  serviceRadius?: number;
  /** Hizmet kapasitesi: aynı anda hizmet verebildiği kişi (okulda öğrenci). */
  serviceCapacity?: number;
  power?: number;
  water?: number;
  /** Su deposu kapasitesi (m³). */
  waterStorage?: number;
}

/** Vergi türü: konut vergisi hanelerin gelirinden, ticari vergi işletmelerin cirosundan. */
export type TaxCategory = "residential" | "commercial";

/** İş türü: ücret çarpanını ve ticari ciroyu belirler. */
export type JobType = "commerce" | "office" | "public" | "industry" | "transport" | "leisure" | "utility";

/**
 * Hizmet türü (kapsam hesabı). Eğitim üç kademedir: ilkokul çocukları, lise gençleri,
 * üniversite öğrencileri ayrı yük oluşturur.
 */
export type ServiceType = "health" | "primary" | "secondary" | "university" | "police" | "fire" | "social" | "waste";

/** Peronun ya da depo bağlantısının yeri: ön cephe, arka cephe ya da yapının altı (metro tüneli). */
export type PlatformSide = "front" | "back" | "under";

/** Raylı istasyon (Aşama 4). */
export interface StationDef {
  /** Bu istasyonda duran ray araçları. */
  modes: readonly RailModeId[];
  /** Peron: ön/arka cephenin dışındaki ray sırası ya da yapının altındaki tünel. */
  platform: PlatformSide;
  /** Aynı istasyonda iki hat arasında aktarma süresi (dk): peronlar arası yürüme, merdiven. */
  transferMinutes: number;
  /** İstasyonun saatte rahatça geçirebildiği yolcu (biniş + iniş); aşılınca istasyon kalabalık sayılır. */
  capacityPerHour: number;
}

/** Ray deposu: araçların gece park ettiği ve bakım gördüğü yer. */
export interface DepotDef {
  family: TrackFamily;
  /** Depo yeri (araç; hızlı tren iki yer kaplar). */
  capacity: number;
  /** Ray bağlantısı: ön/arka cephenin dışındaki raylar ya da yapının altındaki tünel. */
  connect: PlatformSide;
}

/** İstasyon girişi (metro girişi): yakındaki bir istasyonun yürüme alanını genişletir. */
export interface EntranceDef {
  modes: readonly RailModeId[];
  /** En çok bu kadar kare uzaktaki istasyona bağlanır (yapıların en yakın kareleri arası). */
  range: number;
  /** Girişten perona yürüme (dk; yer altı geçidi). */
  walkMinutes: number;
}

export interface UpgradeDef {
  name: string;
  description: string;
  cost: number;
  upkeepDelta: number;
  stats: Stats;
}

export interface BuildingDef {
  id: string;
  name: string;
  category: CategoryId;
  description: string;
  /** [genişlik (x), derinlik (z)] — döndürme 0'da ön cephe +z yönüne bakar. */
  size: readonly [number, number];
  cost: number;
  upkeep: number;
  stats: Stats;
  placement: PlacementKind;
  /** Düzleştirilebilecek en büyük yükseklik farkı (dünya birimi). */
  maxFlatten: number;
  upgrades: UpgradeDef[];

  // ── Aşama 2: şehir simülasyonu (isteğe bağlı; yoksa kategoriden türetilir) ──
  /** Vergi türü. Konutlar konut, ticaret yapıları ticari vergi öder. */
  taxCategory?: TaxCategory;
  /** İş türü (iş kapasitesi olan yapılar). */
  jobType?: JobType;
  /** Verdiği kamu hizmeti (kapsam hesabı). */
  serviceType?: ServiceType;
  /** Biletli tesislerin işletme geliri: hizmet verilen kişi başına aylık ₺. */
  operatingFee?: number;
  /** Üretimin değişken gideri: üretilen her kW (ya da m³/gün) için aylık ₺ (yakıt, kimyasal). */
  productionCost?: number;
  /** Çevreye kirlilik/gürültü: yarıçap (kare) ve merkezdeki etki (0–1). */
  pollution?: { radius: number; amount: number };

  // ── Aşama 4: raylı sistemler ve havacılık ──
  station?: StationDef;
  depot?: DepotDef;
  entrance?: EntranceDef;
  /** Havalimanı yapısı (terminal, park yeri, kule ya da hazır bölgesel havalimanı). */
  air?: AirFacilityDef;
  /** Bu ulaşım biçimi açılmadan yapı kurulamaz (inşa menüsünde görünmez). */
  requiresMode?: ModeId;
}

const def = (d: Omit<BuildingDef, "maxFlatten" | "upgrades" | "placement"> & Partial<BuildingDef>): BuildingDef => ({
  placement: "land",
  maxFlatten: d.size[0] * d.size[1] <= 1 ? 0.8 : 1.0,
  upgrades: [],
  ...d,
});

export const BUILDINGS: readonly BuildingDef[] = [
  // ───────────── KONUT ─────────────
  def({
    id: "house",
    name: "Küçük ev",
    category: "residential",
    description: "Bahçeli, kiremit çatılı müstakil ev. Adanın ilk sakinleri için.",
    size: [1, 1],
    cost: 6_000,
    upkeep: 120,
    stats: { residents: 4, power: -5, water: -1.2 },
    upgrades: [
      { name: "Yan ek bina", description: "Bir oda ve kapalı veranda eklenir.", cost: 4_000, upkeepDelta: 40, stats: { residents: 2 } },
      { name: "Çatı katı ve güneş paneli", description: "İkinci kat ve çatıda paneller.", cost: 7_000, upkeepDelta: 50, stats: { residents: 2, power: 3 } },
    ],
  }),
  def({
    id: "apartment",
    name: "Apartman",
    category: "residential",
    description: "Balkonlu, beş katlı apartman. Orta yoğunluklu mahallelerin bel kemiği.",
    size: [2, 2],
    cost: 38_000,
    upkeep: 650,
    stats: { residents: 48, power: -60, water: -14 },
    upgrades: [
      { name: "İki kat daha", description: "Bina yedi kata çıkar.", cost: 22_000, upkeepDelta: 220, stats: { residents: 18, power: -20, water: -5 } },
      { name: "Çatı terası", description: "Dokuz kat ve ortak çatı terası.", cost: 26_000, upkeepDelta: 240, stats: { residents: 18, power: -20, water: -5 } },
    ],
  }),
  def({
    id: "luxury",
    name: "Lüks konut",
    category: "residential",
    description: "Teraslı, geniş camlı, kademeli modern konut.",
    size: [2, 2],
    cost: 85_000,
    upkeep: 1_300,
    stats: { residents: 20, power: -45, water: -10 },
    upgrades: [
      { name: "Çatı bahçesi ve havuz", description: "Üst terasa havuz ve bahçe.", cost: 30_000, upkeepDelta: 300, stats: { residents: 4, power: -10, water: -4 } },
    ],
  }),
  def({
    id: "skyscraper",
    name: "Gökdelen",
    category: "residential",
    description: "Kademeli cam kule. Az alanda çok konut.",
    size: [2, 2],
    cost: 420_000,
    upkeep: 6_500,
    stats: { residents: 320, power: -420, water: -90 },
    maxFlatten: 0.9,
    upgrades: [
      { name: "On kat daha", description: "Kule yükselir.", cost: 160_000, upkeepDelta: 2_000, stats: { residents: 120, power: -150, water: -30 } },
      { name: "Taç ve gözlem katı", description: "Işıklı taç ve sivri kule.", cost: 120_000, upkeepDelta: 1_400, stats: { residents: 80, power: -110, water: -20 } },
    ],
  }),
  def({
    id: "villa",
    name: "Sahil villası",
    category: "residential",
    description: "Beyaz badanalı, denize bakan teraslı villa. Denize en fazla 3 kare uzakta kurulur.",
    size: [2, 2],
    cost: 70_000,
    upkeep: 900,
    stats: { residents: 6, power: -18, water: -6 },
    placement: "nearWater",
    upgrades: [
      { name: "Sonsuzluk havuzu", description: "Bahçeye havuz ve pergola.", cost: 18_000, upkeepDelta: 160, stats: { water: -3 } },
    ],
  }),
  def({
    id: "housing_block",
    name: "Toplu konut",
    category: "residential",
    description: "Uzun, sade blok. Uygun fiyatlı çok sayıda konut.",
    size: [3, 2],
    cost: 120_000,
    upkeep: 1_800,
    stats: { residents: 150, power: -160, water: -40 },
    upgrades: [
      { name: "İki kat daha", description: "Blok sekiz kata çıkar.", cost: 45_000, upkeepDelta: 500, stats: { residents: 40, power: -40, water: -10 } },
    ],
  }),

  // ───────────── TİCARET ─────────────
  def({
    id: "shop",
    name: "Küçük mağaza",
    category: "commercial",
    description: "Tenteli mahalle dükkânı. Altta vitrin, üstte depo.",
    size: [1, 1],
    cost: 9_000,
    upkeep: 180,
    stats: { jobs: 6, visitors: 120, power: -8, water: -1 },
    upgrades: [
      { name: "Üst kat", description: "Dükkân büyür, ikinci kat eklenir.", cost: 7_000, upkeepDelta: 80, stats: { jobs: 3, visitors: 60, power: -4 } },
    ],
  }),
  def({
    id: "mall",
    name: "Alışveriş merkezi",
    category: "commercial",
    description: "Cam atriumlu, çatısı ışıklıklı büyük alışveriş merkezi.",
    size: [4, 3],
    cost: 260_000,
    upkeep: 4_200,
    stats: { jobs: 140, visitors: 2_400, power: -380, water: -30 },
    maxFlatten: 1.2,
    upgrades: [
      { name: "Sinema katı", description: "Çatıya eğlence katı eklenir.", cost: 90_000, upkeepDelta: 1_200, stats: { jobs: 40, visitors: 900, power: -120 } },
    ],
  }),
  def({
    id: "restaurant",
    name: "Restoran",
    category: "commercial",
    description: "Şemsiyeli terası olan aile restoranı.",
    size: [2, 1],
    cost: 22_000,
    upkeep: 420,
    stats: { jobs: 14, visitors: 160, power: -20, water: -6 },
  }),
  def({
    id: "cafe",
    name: "Kafe",
    category: "commercial",
    description: "Kaldırıma taşan masalarıyla köşe kafesi.",
    size: [1, 1],
    cost: 12_000,
    upkeep: 220,
    stats: { jobs: 6, visitors: 90, power: -8, water: -3 },
  }),
  def({
    id: "office",
    name: "Ofis binası",
    category: "commercial",
    description: "Cam bantlı orta yükseklikte ofis binası.",
    size: [2, 2],
    cost: 95_000,
    upkeep: 1_500,
    jobType: "office",
    stats: { jobs: 90, power: -140, water: -12 },
    upgrades: [
      { name: "Üç kat daha", description: "Bina yükselir.", cost: 45_000, upkeepDelta: 600, stats: { jobs: 30, power: -45, water: -4 } },
      { name: "Üç kat ve çatı bahçesi", description: "Bina yükselir, çatıya bahçe yapılır.", cost: 52_000, upkeepDelta: 650, stats: { jobs: 30, power: -45, water: -4 } },
    ],
  }),
  def({
    id: "business_center",
    name: "İş merkezi",
    category: "commercial",
    description: "Ortak podyum üzerinde iki kule, aralarında gökyüzü köprüsü.",
    size: [3, 3],
    cost: 340_000,
    upkeep: 5_200,
    jobType: "office",
    stats: { jobs: 320, power: -520, water: -40 },
    upgrades: [
      { name: "Kuleleri yükselt", description: "Her iki kule de yükselir.", cost: 150_000, upkeepDelta: 1_800, stats: { jobs: 120, power: -160, water: -12 } },
    ],
  }),
  def({
    id: "hotel",
    name: "Otel",
    category: "commercial",
    description: "Balkonlu, havuzlu otel. Adaya gelen ziyaretçiler burada kalır.",
    size: [2, 3],
    cost: 180_000,
    upkeep: 2_600,
    stats: { jobs: 60, visitors: 220, power: -210, water: -70 },
    upgrades: [
      { name: "Dört kat daha", description: "Daha fazla oda.", cost: 70_000, upkeepDelta: 800, stats: { jobs: 20, visitors: 90, power: -70, water: -25 } },
    ],
  }),

  // ───────────── KAMU ─────────────
  def({
    id: "town_hall",
    name: "Belediye",
    category: "public",
    description: "Sütunlu girişi ve saat kulesiyle ada yönetiminin merkezi.",
    size: [3, 3],
    cost: 150_000,
    upkeep: 2_400,
    stats: { jobs: 45, serviceRadius: 22, serviceCapacity: 4_000, power: -60, water: -8 },
    serviceType: "social",
  }),
  def({
    id: "hospital",
    name: "Hastane",
    category: "public",
    description: "Helikopter pistli genel hastane.",
    size: [3, 3],
    cost: 240_000,
    upkeep: 4_800,
    stats: { jobs: 110, patients: 120, serviceRadius: 18, serviceCapacity: 2_000, power: -300, water: -60 },
    serviceType: "health",
    upgrades: [
      { name: "Yeni kanat", description: "Yatak kapasitesi artar.", cost: 90_000, upkeepDelta: 1_600, stats: { jobs: 40, patients: 80, serviceCapacity: 1_200, power: -100, water: -20 } },
    ],
  }),
  def({
    id: "fire_station",
    name: "İtfaiye",
    category: "public",
    description: "Üç garaj kapılı, hortum kuleli itfaiye istasyonu.",
    size: [2, 2],
    cost: 60_000,
    upkeep: 1_300,
    stats: { jobs: 24, serviceRadius: 14, serviceCapacity: 3_500, power: -30, water: -20 },
    serviceType: "fire",
  }),
  def({
    id: "police",
    name: "Polis merkezi",
    category: "public",
    description: "Anten direkli karakol.",
    size: [2, 2],
    cost: 60_000,
    upkeep: 1_300,
    stats: { jobs: 28, serviceRadius: 14, serviceCapacity: 3_000, power: -35, water: -5 },
    serviceType: "police",
  }),
  def({
    id: "primary_school",
    name: "İlkokul",
    category: "public",
    description: "Renkli cepheli, oyun bahçeli ilkokul.",
    size: [3, 2],
    cost: 70_000,
    upkeep: 1_400,
    stats: { jobs: 22, students: 300, serviceRadius: 12, serviceCapacity: 300, power: -40, water: -10 },
    serviceType: "primary",
  }),
  def({
    id: "high_school",
    name: "Lise",
    category: "public",
    description: "Basketbol sahalı, L biçimli lise binası.",
    size: [3, 3],
    cost: 110_000,
    upkeep: 2_100,
    stats: { jobs: 40, students: 600, serviceRadius: 18, serviceCapacity: 600, power: -70, water: -15 },
    serviceType: "secondary",
  }),
  def({
    id: "university",
    name: "Üniversite",
    category: "public",
    description: "Kubbeli ana salon, kütüphane ve ağaçlı avlusuyla kampüs.",
    size: [4, 4],
    cost: 380_000,
    upkeep: 6_000,
    stats: { jobs: 160, students: 2_400, serviceRadius: 40, serviceCapacity: 2_400, power: -400, water: -60 },
    serviceType: "university",
    maxFlatten: 1.2,
    upgrades: [
      { name: "Araştırma merkezi", description: "Kampüse cam bir araştırma binası eklenir.", cost: 140_000, upkeepDelta: 2_000, stats: { jobs: 60, students: 600, serviceCapacity: 600, power: -150 } },
    ],
  }),
  def({
    id: "library",
    name: "Kütüphane",
    category: "public",
    description: "Yüksek pencereli, alınlıklı kütüphane.",
    size: [2, 2],
    cost: 55_000,
    upkeep: 900,
    stats: { jobs: 12, visitors: 400, serviceRadius: 14, serviceCapacity: 1_500, power: -30, water: -3 },
    serviceType: "social",
  }),
  def({
    id: "courthouse",
    name: "Adliye",
    category: "public",
    description: "Geniş merdivenli, sütunlu adalet sarayı.",
    size: [3, 2],
    cost: 160_000,
    upkeep: 2_400,
    stats: { jobs: 60, serviceRadius: 30, serviceCapacity: 4_000, power: -70, water: -8 },
    serviceType: "police",
  }),

  // ───────────── ULAŞIM ─────────────
  def({
    id: "ferry_terminal",
    name: "Feribot terminali",
    category: "transport",
    description: "Dalga çatılı terminal ve denize uzanan iskele. Ön cephesi denize bakmalı.",
    size: [2, 2],
    cost: 90_000,
    upkeep: 1_500,
    stats: { jobs: 16, visitors: 600, serviceRadius: 8, power: -40, water: -4 },
    placement: "coast",
    maxFlatten: 1.2,
  }),
  def({
    id: "port",
    name: "Liman",
    category: "transport",
    description: "Vinçli rıhtım, konteyner sahası ve depo. Ön cephesi denize bakmalı.",
    size: [3, 3],
    cost: 210_000,
    upkeep: 3_400,
    stats: { jobs: 120, power: -260, water: -10 },
    taxCategory: "commercial",
    jobType: "industry",
    pollution: { radius: 9, amount: 0.25 },
    placement: "coast",
    maxFlatten: 1.3,
    upgrades: [
      { name: "İkinci vinç", description: "Rıhtıma ikinci bir portal vinç.", cost: 80_000, upkeepDelta: 1_000, stats: { jobs: 40, power: -90 } },
    ],
  }),
  def({
    id: "bus_stop",
    name: "Otobüs durağı",
    category: "transport",
    description: "Bekleme kulübesi ve tabela. Önünde yol olmalı.",
    size: [1, 1],
    cost: 3_000,
    upkeep: 60,
    stats: { visitors: 120, serviceRadius: 6 },
    placement: "roadside",
  }),
  def({
    id: "train_station",
    name: "Tren istasyonu",
    category: "rail",
    description: "Kemerli çatılı istasyon binası ve sundurmalı peron. Banliyö trenleri arka cephedeki raya yanaşır.",
    size: [4, 2],
    cost: 180_000,
    upkeep: 2_800,
    stats: { jobs: 30, visitors: 3_000, serviceRadius: 10, power: -150, water: -6 },
    maxFlatten: 1.2,
    station: { modes: ["rail"], platform: "back", transferMinutes: 2.5, capacityPerHour: 14_000 },
  }),
  def({
    id: "metro_station",
    name: "Metro istasyonu",
    category: "metro",
    description: "Cam saçaklı giriş ve havalandırma kulesi. Peronu altındaki metro tünelindedir.",
    size: [2, 1],
    cost: 140_000,
    upkeep: 2_200,
    stats: { jobs: 18, visitors: 4_000, serviceRadius: 9, power: -120, water: -2 },
    station: { modes: ["metro"], platform: "under", transferMinutes: 2, capacityPerHour: 20_000 },
  }),
  def({
    id: "airport",
    name: "Bölgesel havalimanı",
    category: "air",
    description: "Hazır küçük havalimanı: 800 m pist, iki park yeri, terminal ve kule. Yalnızca pervaneli uçaklar kalkabilir. Geniş düz alan ister.",
    size: [8, 5],
    cost: 900_000,
    upkeep: 12_000,
    stats: { jobs: 380, power: -900, water: -50 },
    pollution: { radius: 14, amount: 0.4 },
    maxFlatten: 1.6,
    air: { kind: "regional", runwayM: 800, stands: 2, passengersPerHour: 500, movementsPerHour: 12 },
  }),

  // ───────────── TRAMVAY ─────────────
  def({
    id: "tram_stop",
    name: "Tramvay durağı",
    category: "tram",
    description: "Sundurmalı alçak peron. Ön cephesindeki karede (yolda ya da kendi yolunda) tramvay rayı olmalı.",
    size: [1, 1],
    cost: 4_500,
    upkeep: 90,
    stats: { visitors: 150, serviceRadius: 7, power: -3 },
    maxFlatten: 0.8,
    station: { modes: ["tram"], platform: "front", transferMinutes: 1, capacityPerHour: 1_500 },
    requiresMode: "tram",
  }),
  def({
    id: "tram_station",
    name: "Tramvay istasyonu",
    category: "tram",
    description: "Uzun, camlı peron ve bilet makineleri. Ön cephesi boyunca tramvay rayı geçmeli.",
    size: [2, 1],
    cost: 22_000,
    upkeep: 320,
    stats: { jobs: 4, visitors: 600, serviceRadius: 8, power: -20, water: -1 },
    station: { modes: ["tram"], platform: "front", transferMinutes: 1.5, capacityPerHour: 4_000 },
    requiresMode: "tram",
  }),
  def({
    id: "tram_depot",
    name: "Tramvay deposu",
    category: "tram",
    description: "Tramvayların gece park ettiği ve bakım gördüğü hangar. Ön cephesindeki tramvay rayına bağlanır.",
    size: [3, 2],
    cost: 95_000,
    upkeep: 1_500,
    stats: { jobs: 30, power: -180, water: -4 },
    depot: { family: "tram", capacity: 10, connect: "front" },
    requiresMode: "tram",
  }),

  // ───────────── METRO ─────────────
  def({
    id: "metro_transfer",
    name: "Aktarma istasyonu",
    category: "metro",
    description: "Büyük metro istasyonu: altında iki yönde peron olabilir, hatlar arasında aktarma kısa sürer.",
    size: [3, 3],
    cost: 280_000,
    upkeep: 4_200,
    stats: { jobs: 36, visitors: 9_000, serviceRadius: 10, power: -260, water: -4 },
    maxFlatten: 1.2,
    station: { modes: ["metro"], platform: "under", transferMinutes: 2.5, capacityPerHour: 36_000 },
    requiresMode: "metro",
  }),
  def({
    id: "metro_entrance",
    name: "Metro girişi",
    category: "metro",
    description: "Merdivenli küçük giriş. En çok 4 kare uzaktaki metro istasyonuna yer altı geçidiyle bağlanır, yürüme alanını genişletir.",
    size: [1, 1],
    cost: 18_000,
    upkeep: 220,
    stats: { serviceRadius: 8, power: -10 },
    entrance: { modes: ["metro"], range: 4, walkMinutes: 1.5 },
    requiresMode: "metro",
  }),
  def({
    id: "metro_depot",
    name: "Metro deposu",
    category: "metro",
    description: "Trenlerin bakım hangarı ve rampası. Metro tüneli yapının altından geçmeli.",
    size: [4, 2],
    cost: 220_000,
    upkeep: 3_200,
    stats: { jobs: 60, power: -420, water: -6 },
    maxFlatten: 1.2,
    depot: { family: "metro", capacity: 14, connect: "under" },
    requiresMode: "metro",
  }),

  // ───────────── DEMİRYOLU ─────────────
  def({
    id: "rail_depot",
    name: "Tren deposu",
    category: "rail",
    description: "Tren bakım atölyesi ve park hatları. Arka cephesindeki demiryoluna bağlanır.",
    size: [5, 2],
    cost: 260_000,
    upkeep: 3_600,
    stats: { jobs: 70, power: -380, water: -8 },
    maxFlatten: 1.3,
    depot: { family: "rail", capacity: 12, connect: "back" },
    requiresMode: "rail",
  }),
  def({
    id: "intercity_station",
    name: "Şehirlerarası istasyon",
    category: "rail",
    description: "Uzun peronlu büyük gar: banliyö ve hızlı trenler arka cephedeki raylara yanaşır.",
    size: [5, 2],
    cost: 320_000,
    upkeep: 4_400,
    stats: { jobs: 48, visitors: 5_000, serviceRadius: 11, power: -240, water: -10 },
    maxFlatten: 1.3,
    station: { modes: ["rail", "highSpeedRail"], platform: "back", transferMinutes: 3, capacityPerHour: 16_000 },
    requiresMode: "rail",
  }),
  def({
    id: "hsr_station",
    name: "Hızlı tren garı",
    category: "rail",
    description: "Hızlı trenler için uzun peronlu, çelik çatılı gar. Peronlar arka cephededir.",
    size: [6, 2],
    cost: 420_000,
    upkeep: 5_200,
    stats: { jobs: 56, visitors: 4_000, serviceRadius: 12, power: -300, water: -10 },
    maxFlatten: 1.4,
    station: { modes: ["highSpeedRail"], platform: "back", transferMinutes: 3, capacityPerHour: 12_000 },
    requiresMode: "highSpeedRail",
  }),

  // ───────────── HAVALİMANI ─────────────
  def({
    id: "air_terminal",
    name: "Yolcu terminali",
    category: "air",
    description:
      "Cam cepheli terminal binası. Ön cephesi yola, arka cephesi (hava tarafı) park yerlerine ya da taksi yoluna bakmalı; arkasına bitişik park yerleri köprülü kapı olur.",
    size: [4, 2],
    cost: 420_000,
    upkeep: 6_000,
    stats: { jobs: 160, power: -600, water: -30 },
    maxFlatten: 1.2,
    air: { kind: "terminal", passengersPerHour: 1_200 },
    requiresMode: "air",
  }),
  def({
    id: "aircraft_stand",
    name: "Apron park yeri",
    category: "air",
    description: "Bir uçaklık beton park yeri. Ön cephesindeki taksi yoluna bağlanır; uçaklar geceyi burada geçirir.",
    size: [2, 2],
    cost: 60_000,
    upkeep: 500,
    stats: {},
    maxFlatten: 0.8,
    air: { kind: "stand" },
    requiresMode: "air",
  }),
  def({
    id: "atc_tower",
    name: "Kontrol kulesi",
    category: "air",
    description: "Pistleri yöneten kule. En yakın pist karesine en çok 12 kare uzakta olmalı; pistler saatte 30 kalkış ve iniş kaldırır.",
    size: [1, 1],
    cost: 150_000,
    upkeep: 2_500,
    stats: { jobs: 24, power: -80, water: -2 },
    maxFlatten: 0.6,
    air: { kind: "tower", movementsPerHour: 30, range: 12 },
    requiresMode: "air",
  }),

  // ───────────── SOSYAL ─────────────
  def({
    id: "park",
    name: "Park",
    category: "social",
    description: "Göletli, banklı, ağaçlı mahalle parkı.",
    size: [2, 2],
    cost: 8_000,
    upkeep: 150,
    stats: { visitors: 300, serviceRadius: 8, serviceCapacity: 600 },
    serviceType: "social",
  }),
  def({
    id: "beach",
    name: "Plaj",
    category: "social",
    description: "Şemsiyeler, şezlonglar ve cankurtaran kulesi. Kumsalda, denize değerek kurulur.",
    size: [2, 2],
    cost: 15_000,
    upkeep: 260,
    stats: { visitors: 500, serviceRadius: 10, serviceCapacity: 800, jobs: 4 },
    serviceType: "social",
    placement: "beach",
  }),
  def({
    id: "stadium",
    name: "Stadyum",
    category: "social",
    description: "Oval tribünlü, ışık kuleli büyük stadyum.",
    size: [5, 5],
    cost: 520_000,
    upkeep: 7_800,
    stats: { jobs: 70, visitors: 18_000, serviceRadius: 30, serviceCapacity: 8_000, power: -600, water: -40 },
    serviceType: "social",
    operatingFee: 1.2,
    pollution: { radius: 7, amount: 0.12 },
    maxFlatten: 1.3,
  }),
  def({
    id: "sports_hall",
    name: "Spor salonu",
    category: "social",
    description: "Tonoz çatılı kapalı salon ve açık saha.",
    size: [3, 2],
    cost: 75_000,
    upkeep: 1_200,
    stats: { jobs: 14, visitors: 800, serviceRadius: 14, serviceCapacity: 1_500, power: -70, water: -20 },
    serviceType: "social",
    operatingFee: 0.8,
  }),
  def({
    id: "cinema",
    name: "Sinema",
    category: "social",
    description: "Işıklı saçaklı, afiş panolu sinema.",
    size: [2, 2],
    cost: 65_000,
    upkeep: 1_000,
    stats: { jobs: 16, visitors: 900, serviceRadius: 16, serviceCapacity: 1_800, power: -90, water: -4 },
    serviceType: "social",
    operatingFee: 1,
  }),
  def({
    id: "museum",
    name: "Müze",
    category: "social",
    description: "Konsol çıkmalı, eğik ışıklıklı çağdaş müze.",
    size: [3, 3],
    cost: 130_000,
    upkeep: 1_900,
    stats: { jobs: 26, visitors: 1_500, serviceRadius: 22, serviceCapacity: 2_500, power: -80, water: -4 },
    serviceType: "social",
    operatingFee: 0.8,
  }),
  def({
    id: "amusement",
    name: "Eğlence merkezi",
    category: "social",
    description: "Dönme dolap, atlıkarınca ve renkli çadırlar.",
    size: [4, 4],
    cost: 260_000,
    upkeep: 4_100,
    stats: { jobs: 60, visitors: 5_000, serviceRadius: 26, serviceCapacity: 5_000, power: -350, water: -30 },
    serviceType: "social",
    operatingFee: 1.4,
    maxFlatten: 1.2,
  }),
  def({
    id: "plaza",
    name: "Meydan",
    category: "social",
    description: "Desenli taş zeminli, çeşmeli kent meydanı.",
    size: [3, 3],
    cost: 30_000,
    upkeep: 400,
    stats: { visitors: 1_000, serviceRadius: 10, serviceCapacity: 1_000 },
    serviceType: "social",
  }),

  // ───────────── ENERJİ VE ALTYAPI ─────────────
  def({
    id: "power_plant",
    name: "Elektrik santrali",
    category: "energy",
    description: "Doğal gaz çevrim santrali: türbin binası, bacalar ve soğutma kulesi.",
    size: [4, 3],
    cost: 280_000,
    upkeep: 5_600,
    stats: { jobs: 60, power: 60_000, water: -120 },
    productionCost: 0.05,
    pollution: { radius: 12, amount: 0.45 },
    maxFlatten: 1.2,
    upgrades: [
      { name: "İkinci ünite", description: "Bir soğutma kulesi ve baca daha.", cost: 140_000, upkeepDelta: 2_400, stats: { jobs: 20, power: 40_000, water: -80 } },
    ],
  }),
  def({
    id: "solar_farm",
    name: "Güneş enerjisi",
    category: "energy",
    description: "Sıra sıra eğik güneş panelleri.",
    size: [3, 3],
    cost: 120_000,
    upkeep: 900,
    stats: { jobs: 4, power: 8_000 },
  }),
  def({
    id: "wind_turbine",
    name: "Rüzgâr türbini",
    category: "energy",
    description: "Üç kanatlı rüzgâr türbini. Rüzgârla döner.",
    size: [1, 1],
    cost: 38_000,
    upkeep: 400,
    stats: { jobs: 1, power: 2_500 },
  }),
  def({
    id: "water_treatment",
    name: "Su arıtma tesisi",
    category: "energy",
    description: "Dairesel çöktürme havuzları ve pompa binası.",
    size: [3, 3],
    cost: 150_000,
    upkeep: 2_900,
    stats: { jobs: 30, water: 6_000, power: -180 },
    productionCost: 0.25,
  }),
  def({
    id: "waste",
    name: "Atık yönetimi",
    category: "energy",
    description: "Geri dönüşüm hangarı, ayrıştırma bantları ve konteynerler.",
    size: [3, 3],
    cost: 130_000,
    upkeep: 2_600,
    stats: { jobs: 40, serviceRadius: 30, serviceCapacity: 6_000, power: -150, water: -10 },
    serviceType: "waste",
    jobType: "public",
    pollution: { radius: 8, amount: 0.3 },
  }),
  def({
    id: "water_tower",
    name: "Su deposu",
    category: "energy",
    description: "Ayaklı su kulesi. Fazla suyu depolar, üretim yetmediğinde şebekeyi besler.",
    size: [1, 1],
    cost: 25_000,
    upkeep: 300,
    stats: { jobs: 1, waterStorage: 500, power: -5 },
  }),
  def({
    id: "water_pump",
    name: "Su pompası",
    category: "energy",
    description: "Yeraltı suyunu şebekeye basan küçük pompa istasyonu. Çalışmak için elektrik ister.",
    size: [2, 2],
    cost: 32_000,
    upkeep: 450,
    stats: { jobs: 3, water: 1_200, power: -45 },
    productionCost: 0.25,
  }),
];

export const BUILDINGS_BY_ID: ReadonlyMap<string, BuildingDef> = new Map(BUILDINGS.map((b) => [b.id, b]));

export function getBuildingDef(id: string): BuildingDef {
  const d = BUILDINGS_BY_ID.get(id);
  if (!d) throw new Error(`Bilinmeyen yapı: ${id}`);
  return d;
}

export function buildingsInCategory(category: CategoryId): BuildingDef[] {
  return BUILDINGS.filter((b) => b.category === category);
}

/** Bir yapının verilen seviyedeki istatistikleri (taban + yükseltmeler). */
export function statsAtLevel(d: BuildingDef, level: number): Stats {
  const out: Stats = { ...d.stats };
  for (let i = 0; i < level - 1 && i < d.upgrades.length; i++) {
    const s = d.upgrades[i].stats;
    for (const key of Object.keys(s) as (keyof Stats)[]) {
      out[key] = (out[key] ?? 0) + (s[key] ?? 0);
    }
  }
  return out;
}

export function upkeepAtLevel(d: BuildingDef, level: number): number {
  let u = d.upkeep;
  for (let i = 0; i < level - 1 && i < d.upgrades.length; i++) u += d.upgrades[i].upkeepDelta;
  return u;
}

export function maxLevel(d: BuildingDef): number {
  return d.upgrades.length + 1;
}
