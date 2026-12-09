import type { ServiceType } from "../catalog/buildings";
import type { HappinessFactor } from "./balance";

/** Hane türü: 0 aile, 1 genç yetişkin, 2 öğrenci, 3 emekli. */
export type HouseholdKind = 0 | 1 | 2 | 3;
export const HOUSEHOLD_KINDS: readonly HouseholdKind[] = [0, 1, 2, 3];
export const HOUSEHOLD_KIND_NAMES: Record<HouseholdKind, string> = {
  0: "Aile",
  1: "Genç yetişkin",
  2: "Öğrenci",
  3: "Emekli",
};

/** Eğitim düzeyi: 0 temel, 1 lise, 2 üniversite. */
export type EducationLevel = 0 | 1 | 2;
export const EDUCATION_NAMES: Record<EducationLevel, string> = { 0: "Temel", 1: "Lise", 2: "Üniversite" };

/**
 * Hane (vatandaş grubu). Nüfus tek tek kişi yerine hane olarak tutulur; ileride tek tek
 * vatandaşa genişletilebilir: kişi sayıları yaş gruplarına göre ayrıdır.
 */
export interface Household {
  id: number;
  kind: HouseholdKind;
  /** Oturduğu konut yapısının kimliği. */
  home: number;
  /** Kişi sayısı. */
  size: number;
  /** İlkokul çağındaki çocuklar. */
  kids: number;
  /** Lise çağındaki gençler. */
  teens: number;
  /** Üniversite öğrencileri. */
  students: number;
  /** İş arayan/çalışan yetişkinler. */
  workers: number;
  /** Çalıştıkları iş yerlerinin kimlikleri (çalışan başına bir tane). */
  jobs: number[];
  education: EducationLevel;
  /** 0–100 */
  happiness: number;
  /** 0–1: 1'e ulaşırsa hane şehirden taşınır. */
  unrest: number;
  /** Taşındığı oyun dakikası. */
  since: number;
}

/** Konutun hizmetlere erişimi (0–1) ve çevre değerleri. */
export interface HomeAccess {
  service: Record<ServiceType, number>;
  /** Çalışan en yakın hizmet yapısına yol üzerinden süre (dk, serbest akış); ulaşan yoksa alan yok. */
  serviceTime: Partial<Record<ServiceType, number>>;
  /** Çevre puanı (0–1). */
  environment: number;
  /** Kirlilik (0–1, çevreden düşülen). */
  pollution: number;
  /** Yeşil alan (ağaç) puanı (0–1). */
  green: number;
  /** Yol üzerinden ulaşılan çalışan bir park/meydan/plaj var mı. */
  park: boolean;
  /** Konutun yola bağlı bir girişi var mı. */
  roadAccess: boolean;
}

/** Bir yapının simülasyon durumu. Kalıcı alanlar kayda yazılır, diğerleri yeniden hesaplanır. */
export interface BuildingSim {
  id: number;
  // ── kalıcı ──
  /** Su deposundaki su (m³). */
  stored: number;
  // ── türetilmiş ──
  occupants: number;
  households: number;
  employees: number;
  /** Elektrik ağı bileşeni (−1: hiçbir ağa bağlı değil). */
  powerNet: number;
  waterNet: number;
  /** Elektrik ihtiyacı karşılanıyor mu (ihtiyacı yoksa true). */
  powered: boolean;
  watered: boolean;
  /** Bütün işletme şartları sağlanıyor mu. */
  active: boolean;
  /** Üreticinin bu saatteki fiili üretimi (kW ya da m³/gün). */
  output: number;
  /** Üretici girdisi (elektrik/su) yetiyor mu. */
  producing: boolean;
  /** Hizmet: kapsamındaki ilgili nüfus. */
  serviceLoad: number;
  /** Hizmet: çalışanlarla ulaşılan etkin kapasite. */
  serviceCapacity: number;
  /** Hizmet: kapasite / yük oranı (kapsam hesabının ilk adımı). */
  serviceRatio: number;
  /** Konutlar: hizmet erişimi ve çevre. */
  access: HomeAccess | null;
  /** Konutlar: sakinlerin ortalama mutluluğu (0–100, boşsa null). */
  happiness: number | null;
}

export function newBuildingSim(id: number): BuildingSim {
  return {
    id,
    stored: 0,
    occupants: 0,
    households: 0,
    employees: 0,
    powerNet: -1,
    waterNet: -1,
    powered: false,
    watered: false,
    active: false,
    output: 0,
    producing: true,
    serviceLoad: 0,
    serviceCapacity: 0,
    serviceRatio: 0,
    access: null,
    happiness: null,
  };
}

/** Bir ayın gelir ve gider birikimi (₺). */
export interface MonthAccount {
  residentialTax: number;
  commercialTax: number;
  operating: number;
  /** Aşama 3: hat bilet gelirleri (gün sonunda taşınan yolcudan). */
  busFares: number;
  ferryFares: number;
  maintenance: number;
  electricity: number;
  water: number;
  services: number;
  /** Aşama 3: yol bakımı (yol türüne göre kare başına), köprü bakımı (köprü türüne göre). */
  roadUpkeep: number;
  bridgeUpkeep: number;
  /** Aşama 3: hat işletmesi (araç başına günlük gider, gün sonunda). */
  busOperating: number;
  ferryOperating: number;
  /** Aşama 3: otobüs durakları ve feribot terminallerinin bakımı. */
  stationUpkeep: number;
  /** Aşama 3: diğer ulaşım yapılarının bakımı (Aşama 4'ten sonra raylı ve hava yapıları kendi kalemlerinde). */
  transportInfra: number;
  /** Aşama 4: raylı hat bilet gelirleri (gün sonunda taşınan yolcudan). */
  tramFares: number;
  metroFares: number;
  railFares: number;
  hsrFares: number;
  /** Aşama 4: raylı hat işletmesi (araç başına personel ve bakım, gün sonunda). */
  tramOperating: number;
  metroOperating: number;
  railOperating: number;
  hsrOperating: number;
  /**
   * Aşama 4 geliştirme sürümü: bütün raylı araçların çekiş elektriği ve bütün ray bakımı tek kalemdi.
   * Artık işlenmez (tür kalemlerine bölündü); eski kayıtların ayları ve raporları için durur.
   */
  tractionEnergy: number;
  trackUpkeep: number;
  /** Aşama 4: uçuş biletleri ve uçuş işletmesi (uçak başına günlük gider + uçuş başına km gideri), gün sonunda. */
  airFares: number;
  airOperating: number;
  /** Aşama 4: raylı araçların çekiş elektriği, hat türüne göre (araç-km başına, gün sonunda). */
  tramEnergy: number;
  metroEnergy: number;
  railEnergy: number;
  hsrEnergy: number;
  /**
   * Aşama 4: ray ailesine göre altyapı bakımı (saat saat): o ailenin ray kareleri (köprü ve geçit dahil)
   * ve kategorisindeki yapılar (durak, istasyon, giriş, depo; havalimanında pist, taksi yolu, terminal,
   * park yeri, kule). Demiryolu banliyö ve hızlı trenin ortak altyapısıdır.
   */
  tramInfra: number;
  metroInfra: number;
  railInfra: number;
  airInfra: number;
  /** Aşama 4: havalimanı yolcu gelirleri (terminaldeki harcama; şehirdeki her havalimanından geçen yolcu başına, gün sonunda). */
  airportFees: number;
}

export function emptyAccount(): MonthAccount {
  return {
    residentialTax: 0,
    commercialTax: 0,
    operating: 0,
    busFares: 0,
    ferryFares: 0,
    maintenance: 0,
    electricity: 0,
    water: 0,
    services: 0,
    roadUpkeep: 0,
    bridgeUpkeep: 0,
    busOperating: 0,
    ferryOperating: 0,
    stationUpkeep: 0,
    transportInfra: 0,
    tramFares: 0,
    metroFares: 0,
    railFares: 0,
    hsrFares: 0,
    tramOperating: 0,
    metroOperating: 0,
    railOperating: 0,
    hsrOperating: 0,
    tractionEnergy: 0,
    trackUpkeep: 0,
    airFares: 0,
    airOperating: 0,
    tramEnergy: 0,
    metroEnergy: 0,
    railEnergy: 0,
    hsrEnergy: 0,
    tramInfra: 0,
    metroInfra: 0,
    railInfra: 0,
    airInfra: 0,
    airportFees: 0,
  };
}

export const INCOME_KEYS = ["residentialTax", "commercialTax", "operating", "busFares", "ferryFares", "tramFares", "metroFares", "railFares", "hsrFares", "airFares", "airportFees"] as const;
export const EXPENSE_KEYS = [
  "maintenance",
  "electricity",
  "water",
  "services",
  "roadUpkeep",
  "bridgeUpkeep",
  "busOperating",
  "ferryOperating",
  "stationUpkeep",
  "transportInfra",
  "tramOperating",
  "tramEnergy",
  "tramInfra",
  "metroOperating",
  "metroEnergy",
  "metroInfra",
  "railOperating",
  "railEnergy",
  "hsrOperating",
  "hsrEnergy",
  "railInfra",
  "tractionEnergy",
  "trackUpkeep",
  "airOperating",
  "airInfra",
] as const;
/** Saat saat değil, gün sonunda (o günün gerçekleşen yolcu ve seferlerinden) işlenen kalemler. */
export const DAILY_KEYS = [
  "busFares",
  "ferryFares",
  "busOperating",
  "ferryOperating",
  "tramFares",
  "metroFares",
  "railFares",
  "hsrFares",
  "tramOperating",
  "metroOperating",
  "railOperating",
  "hsrOperating",
  "tractionEnergy",
  "airFares",
  "airOperating",
  "tramEnergy",
  "metroEnergy",
  "railEnergy",
  "hsrEnergy",
  "airportFees",
] as const;

/** Hat biçimi → bilet geliri ve işletme gideri kalemleri. */
export const FARE_KEY = { bus: "busFares", ferry: "ferryFares", tram: "tramFares", metro: "metroFares", rail: "railFares", highSpeedRail: "hsrFares", air: "airFares" } as const;
export const OPERATING_KEY = {
  bus: "busOperating",
  ferry: "ferryOperating",
  tram: "tramOperating",
  metro: "metroOperating",
  rail: "railOperating",
  highSpeedRail: "hsrOperating",
  air: "airOperating",
} as const;
/** Raylı hat biçimi → çekiş elektriği kalemi. */
export const ENERGY_KEY = { tram: "tramEnergy", metro: "metroEnergy", rail: "railEnergy", highSpeedRail: "hsrEnergy" } as const;
/** Ray ailesi (ve aynı adlı yapı kategorisi) → altyapı bakımı kalemi. */
export const INFRA_KEY = { tram: "tramInfra", metro: "metroInfra", rail: "railInfra", air: "airInfra" } as const;
/** Aşama 4'te eklenen hesap kalemleri (eski kayıtlarda yoktur; 0 başlar). */
export const PHASE4_ACCOUNT_KEYS = [
  "tramFares",
  "metroFares",
  "railFares",
  "hsrFares",
  "tramOperating",
  "metroOperating",
  "railOperating",
  "hsrOperating",
  "tractionEnergy",
  "trackUpkeep",
  "airFares",
  "airOperating",
  "tramEnergy",
  "metroEnergy",
  "railEnergy",
  "hsrEnergy",
  "tramInfra",
  "metroInfra",
  "railInfra",
  "airInfra",
  "airportFees",
] as const;

export const ACCOUNT_LABELS: Record<keyof MonthAccount, string> = {
  residentialTax: "Konut vergisi",
  commercialTax: "Ticari vergi",
  operating: "İşletme geliri",
  busFares: "Otobüs biletleri",
  ferryFares: "Feribot biletleri",
  maintenance: "Bakım giderleri",
  electricity: "Elektrik üretimi",
  water: "Su üretimi",
  services: "Kamu hizmetleri",
  roadUpkeep: "Yol bakımı",
  bridgeUpkeep: "Köprü bakımı",
  busOperating: "Otobüs işletmesi",
  ferryOperating: "Feribot işletmesi",
  stationUpkeep: "Durak ve terminal bakımı",
  transportInfra: "Ulaşım altyapısı",
  tramFares: "Tramvay biletleri",
  metroFares: "Metro biletleri",
  railFares: "Banliyö biletleri",
  hsrFares: "Hızlı tren biletleri",
  tramOperating: "Tramvay işletmesi",
  metroOperating: "Metro işletmesi",
  railOperating: "Banliyö işletmesi",
  hsrOperating: "Hızlı tren işletmesi",
  tractionEnergy: "Raylı sistem elektriği",
  trackUpkeep: "Ray bakımı",
  airFares: "Uçuş biletleri",
  airOperating: "Uçuş işletmesi",
  tramEnergy: "Tramvay elektriği",
  metroEnergy: "Metro elektriği",
  railEnergy: "Banliyö elektriği",
  hsrEnergy: "Hızlı tren elektriği",
  tramInfra: "Tramvay rayı ve durak bakımı",
  metroInfra: "Metro tüneli ve istasyon bakımı",
  railInfra: "Demiryolu ve istasyon bakımı",
  airInfra: "Havalimanı ve pist bakımı",
  airportFees: "Havalimanı yolcu gelirleri",
};

export function accountIncome(a: MonthAccount): number {
  let v = 0;
  for (const k of INCOME_KEYS) v += a[k];
  return v;
}

export function accountExpense(a: MonthAccount): number {
  let v = 0;
  for (const k of EXPENSE_KEYS) v += a[k];
  return v;
}

/** Kapanmış bir ayın raporu. */
export interface MonthReport {
  year: number;
  month: number;
  account: MonthAccount;
  income: number;
  expense: number;
  net: number;
  /** Ay sonundaki değerler. */
  population: number;
  happiness: number | null;
  employed: number;
  workforce: number;
  money: number;
}

/** Günlük örnek (grafikler için). */
export interface DaySample {
  /** Günün başladığı oyun dakikası. */
  t: number;
  population: number;
  capacity: number;
  households: number;
  happiness: number | null;
  workforce: number;
  employed: number;
  jobs: number;
  money: number;
  powerCapacity: number;
  powerUse: number;
  powerDemand: number;
  waterCapacity: number;
  waterUse: number;
  waterDemand: number;
  stored: number;
  arrivals: number;
  departures: number;
}

/** Bir faktörün şehir ortalaması: değer 0–100, kaç kişiye uygulandığı ve ağırlığı. */
export interface FactorSummary {
  factor: HappinessFactor;
  value: number;
  people: number;
  weight: number;
}

/** Ağ özetleri. */
export interface NetworkTotals {
  /** Çalışan üreticilerin toplam kapasitesi. */
  capacity: number;
  /** Karşılanan tüketim. */
  use: number;
  /** Bağlı olsun olmasın bütün talep. */
  demand: number;
  /** Ağa bağlı tüketicilerin talebi. */
  connectedDemand: number;
  /** Kullanılabilir (boşta) kapasite. */
  available: number;
  /** Talebi olup hiçbir üreticiye bağlı olmayan yapı. */
  unconnected: number;
  /** Bağlı olduğu hâlde beslenemeyen yapı (yetersiz üretim). */
  unserved: number;
  /** İhtiyacı olup karşılanmayan yapıların toplamı (bağlı değil + yetersiz). */
  without: number;
  producers: number;
  consumers: number;
  networks: number;
}

export interface WaterTotals extends NetworkTotals {
  stored: number;
  storageCapacity: number;
}

export interface ServiceTotals {
  type: ServiceType;
  buildings: number;
  capacity: number;
  load: number;
  /** Bu hizmete ihtiyacı olan nüfus. */
  needed: number;
  /** Erişimi yeterli (≥ %50) olan ihtiyaç sahibi nüfus. */
  covered: number;
}

/** Şehrin anlık özeti (her saat ve ağ değişince güncellenir). */
export interface CityTotals {
  population: number;
  households: number;
  capacity: number;
  vacant: number;
  emptyHomes: number;
  homes: number;
  settled: number;
  occupancy: number;
  arrivalsToday: number;
  departuresToday: number;
  arrivals30: number;
  departures30: number;
  workforce: number;
  employed: number;
  unemployed: number;
  unemploymentRate: number;
  jobs: number;
  jobsFilled: number;
  /** Çalışan yapılardaki boş iş. */
  openJobs: number;
  understaffed: number;
  /** İşsiz olup yol ya da hatla hiçbir çalışan iş yerine ulaşamayan çalışanlar. */
  unreachable: number;
  happiness: number | null;
  /** Hanelerin yöneldiği mutluluk (şu anki koşullar sürerse); eğilimi gösterir. */
  happinessTarget: number | null;
  attraction: number;
  attractionParts: { happiness: number; jobs: number; tax: number };
  factors: FactorSummary[];
  power: NetworkTotals;
  water: WaterTotals;
  services: ServiceTotals[];
  kinds: Record<HouseholdKind, number>;
  education: Record<EducationLevel, number>;
  ageGroups: { kids: number; teens: number; students: number; adults: number; seniors: number };
  inactive: number;
}
