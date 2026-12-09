import {
  BUILDINGS,
  statsAtLevel,
  TRANSIT_CATEGORIES,
  upkeepAtLevel,
  type BuildingDef,
  type CategoryId,
  type JobType,
  type ServiceType,
  type TaxCategory,
  type UpgradeDef,
} from "../catalog/buildings";
import { MODES } from "../catalog/transport";
import { TRIPS } from "./balance";
import { INFRA_KEY } from "./state";

/**
 * Elektrik ve su dağıtım önceliği (1 en yüksek). Üretim talebi karşılamazsa önce en
 * düşük öncelikli sınıf kesilir; aynı sınıfta en son kurulan yapı önce kesilir.
 */
export type SupplyPriority = 1 | 2 | 3 | 4 | 5 | 6;

export const PRIORITY_NAMES: Record<SupplyPriority, string> = {
  1: "Altyapı tesisleri",
  2: "Acil hizmetler",
  3: "Kamu ve eğitim",
  4: "Konutlar",
  5: "Ticaret ve iş yerleri",
  6: "Ulaşım ve eğlence",
};

/** Aylık gider kalemi: bakım, elektrik üretimi, su üretimi, kamu hizmetleri, duraklar, ulaşım altyapısı. */
export type ExpenseCategory = "maintenance" | "electricity" | "water" | "services" | "stationUpkeep" | "transportInfra" | (typeof INFRA_KEY)[keyof typeof INFRA_KEY];

/**
 * Bir yapının simülasyonun okuduğu birleşik değerleri (seviyeye göre). Katalogda açıkça
 * yazılmayan alanlar kategoriden ve kapasite değerlerinden türetilir; böylece eski
 * katalog alanları geçerli kalır.
 */
export interface BuildingProfile {
  residentialCapacity: number;
  jobsCapacity: number;
  jobType: JobType | null;
  /** kW */
  electricityDemand: number;
  electricityProduction: number;
  /** m³/gün */
  waterDemand: number;
  waterProduction: number;
  /** m³ */
  waterStorage: number;
  monthlyMaintenance: number;
  taxCategory: TaxCategory | null;
  serviceType: ServiceType | null;
  serviceRadius: number;
  serviceCapacity: number;
  /** Çalışması için gerekenler: elektrik ve/veya su. */
  operationalRequirements: { power: boolean; water: boolean };
  priority: SupplyPriority;
  expense: ExpenseCategory;
  operatingFee: number;
  productionCost: number;
  pollution: { radius: number; amount: number } | null;
  /** Aşama 3: günlük ziyaretçi kapasitesi (alışveriş ve eğlence yolculuklarının hedefi; otelde konaklayan turist). */
  visitors: number;
  /** Aşama 3: okulun öğrenci kapasitesi (okul yolculukları). */
  students: number;
  /** Aşama 3: hastanenin günlük hasta kapasitesi (hastane yolculukları). */
  patients: number;
  /** Aşama 3: toplu taşıma durağının (Aşama 4: istasyon girişinin de) yürüme alanı yarıçapı (kare); durak değilse 0. */
  stopRadius: number;
  /** Aşama 4: raylı istasyon, depo, metro girişi ya da havalimanı yapısı mı (çalışma durumu değişince hat planları yenilenir). */
  railFacility: boolean;
  /** Bu seviyeden sonra kalan yükseltmeler (etkileriyle). */
  upgradeEffects: readonly UpgradeDef[];
}

const DEFAULT_JOB: Record<CategoryId, JobType | null> = {
  residential: null,
  commercial: "commerce",
  public: "public",
  transport: "transport",
  social: "leisure",
  energy: "utility",
  tram: "transport",
  metro: "transport",
  rail: "transport",
  air: "transport",
};

const EMERGENCY: ReadonlySet<ServiceType> = new Set(["health", "fire", "police"]);

function priorityOf(def: BuildingDef, service: ServiceType | null): SupplyPriority {
  switch (def.category) {
    case "energy":
      return service ? 3 : 1;
    case "public":
      return service && EMERGENCY.has(service) && def.id !== "courthouse" ? 2 : 3;
    case "residential":
      return 4;
    case "commercial":
      return 5;
    default:
      return def.taxCategory === "commercial" ? 5 : 6;
  }
}

/** Durak olabilen yapılar (kurulabilen hat türlerinin durakları). */
const STOP_BUILDINGS: ReadonlySet<string> = new Set(Object.values(MODES).filter((m) => m.available && m.kind === "line").flatMap((m) => m.stopBuildings));

function expenseOf(def: BuildingDef, p: { electricityProduction: number; waterProduction: number; waterStorage: number }): ExpenseCategory {
  if (TRANSIT_CATEGORIES.has(def.category) && !def.taxCategory) {
    // Raylı ve hava yapıları kendi ailesinin altyapı kalemine (rayıyla birlikte); otobüs ve feribot durakları ortak kaleme.
    if (def.category in INFRA_KEY) return INFRA_KEY[def.category as keyof typeof INFRA_KEY];
    return STOP_BUILDINGS.has(def.id) ? "stationUpkeep" : "transportInfra";
  }
  if (def.category === "energy") {
    if (p.electricityProduction > 0) return "electricity";
    if (p.waterProduction > 0 || p.waterStorage > 0) return "water";
    return "services";
  }
  if (def.category === "public" || def.category === "social") return "services";
  return "maintenance";
}

/** Tanım → seviyeye göre profiller (sıcak döngülerde çağrıldığı için dize anahtarı kurulmaz). */
const cache = new WeakMap<BuildingDef, BuildingProfile[]>();

/** Yapının verilen seviyedeki simülasyon değerleri (önbellekli, değiştirilmemeli). */
export function buildingProfile(def: BuildingDef, level = 1): BuildingProfile {
  let levels = cache.get(def);
  if (!levels) cache.set(def, (levels = []));
  const hit = levels[level];
  if (hit) return hit;
  const s = statsAtLevel(def, level);
  const power = s.power ?? 0;
  const water = s.water ?? 0;
  const jobs = s.jobs ?? 0;
  const service = def.serviceType ?? null;
  const base = {
    electricityProduction: Math.max(0, power),
    waterProduction: Math.max(0, water),
    waterStorage: Math.max(0, s.waterStorage ?? 0),
  };
  const profile: BuildingProfile = {
    residentialCapacity: Math.max(0, s.residents ?? 0),
    jobsCapacity: Math.max(0, jobs),
    jobType: jobs > 0 ? (def.jobType ?? DEFAULT_JOB[def.category]) : null,
    electricityDemand: Math.max(0, -power),
    electricityProduction: base.electricityProduction,
    waterDemand: Math.max(0, -water),
    waterProduction: base.waterProduction,
    waterStorage: base.waterStorage,
    monthlyMaintenance: upkeepAtLevel(def, level),
    taxCategory: def.taxCategory ?? (def.category === "residential" ? "residential" : def.category === "commercial" ? "commercial" : null),
    serviceType: service,
    serviceRadius: service ? Math.max(0, s.serviceRadius ?? 0) : 0,
    serviceCapacity: service ? Math.max(0, s.serviceCapacity ?? 0) : 0,
    operationalRequirements: { power: power < 0, water: water < 0 },
    priority: priorityOf(def, service),
    expense: expenseOf(def, base),
    operatingFee: def.operatingFee ?? 0,
    productionCost: def.productionCost ?? 0,
    pollution: def.pollution ?? null,
    visitors: Math.max(0, s.visitors ?? 0),
    students: Math.max(0, s.students ?? 0),
    patients: Math.max(0, s.patients ?? 0),
    stopRadius: STOP_BUILDINGS.has(def.id) || def.entrance ? Math.max(0, s.serviceRadius ?? 0) : 0,
    railFacility: Boolean(def.station || def.depot || def.entrance || def.air),
    upgradeEffects: def.upgrades.slice(Math.max(0, level - 1)),
  };
  levels[level] = profile;
  return profile;
}

/** Okul kademeleri: okul yolculuklarının hedefi olan hizmet türleri. */
export const SCHOOL_SERVICES: readonly ServiceType[] = ["primary", "secondary", "university"];

/** Bir yapının yolculuk hedefi olarak rolleri (trafik ataması bu sınıflandırmayı kullanır). */
export interface TripRoles {
  /** Turist konaklaması (ziyaretçi kapasitesi = konuk). */
  lodging: boolean;
  /** Alışveriş hedefi (ziyaretçi kapasitesiyle). */
  shop: boolean;
  /** Eğlence hedefi (ziyaretçi kapasitesiyle). */
  leisure: boolean;
  /** Okul kademesi (öğrenci kapasitesiyle); okul değilse null. */
  school: ServiceType | null;
  /** Hastane yolculuğu hedefi (günlük hasta kapasitesiyle). */
  hospital: boolean;
}

export function tripRoles(def: BuildingDef, p: BuildingProfile): TripRoles {
  const visitors = p.visitors > 0;
  const lodging = visitors && TRIPS.lodging.includes(def.id);
  return {
    lodging,
    shop: visitors && !lodging && p.jobType === "commerce" && p.taxCategory === "commercial",
    leisure: visitors && (def.category === "social" || p.serviceType === "social"),
    school: p.students > 0 && p.serviceType && SCHOOL_SERVICES.includes(p.serviceType) ? p.serviceType : null,
    hospital: p.patients > 0,
  };
}

/** Katalogdaki her yapının profili tutarlı mı? (testler ve geliştirme için) */
export function profileProblems(): string[] {
  const out: string[] = [];
  for (const d of BUILDINGS) {
    const p = buildingProfile(d, 1);
    if (p.serviceType && (p.serviceRadius <= 0 || p.serviceCapacity <= 0)) out.push(`${d.id}: hizmet yarıçapı/kapasitesi yok`);
    if (p.jobsCapacity > 0 && !p.jobType) out.push(`${d.id}: iş türü yok`);
    if (p.residentialCapacity > 0 && p.taxCategory !== "residential") out.push(`${d.id}: konut vergisi yok`);
  }
  return out;
}
