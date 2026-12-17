import { getBuildingDef } from "../catalog/buildings";
import type { Timings } from "../core/timings";
import { ALL_LINE_MODES, LINE_VEHICLES, TILE_METERS, type LineModeId } from "../catalog/transport";
import type { AccessPoint } from "../transport/access";
import { isDefaultSchedule, runsPerDay, type LinePlan } from "../transport/lines";
import type { RoadGraph } from "../transport/RoadGraph";
import { describeRoute, legsToRoot, reachToRoot, startTime, type CostModel, type Tree } from "../transport/routing";
import type { TransportNetwork } from "../transport/TransportNetwork";
import type { Building } from "../world/world";
import { airDemand, type AirOrigin } from "./airDemand";
import type { AirLoad, AirSystem } from "./AirSystem";
import { AIR, MODE_CHOICE, PROFILES, TRAFFIC, TRANSPORT, TRAVELERS, TRIPS } from "./balance";
import type { CityState } from "./CityState";
import { tripRoles } from "./profile";
import type { ServiceCoverageSystem } from "./ServiceCoverageSystem";
import { emptyLoad, GROUP_COUNT, inService, profileShares, type JourneyTrace, type LineLoad, type TransferHub, type TransitSystem } from "./TransitSystem";

// ───────────── Sınıflar ─────────────

/** Yol aracı kategorileri: yükler ve saatlik dağılımları bu kategorilere göre tutulur. */
export const ROAD_CATEGORIES = ["commute", "school", "other", "commercial", "service"] as const;
const CATS = ROAD_CATEGORIES.length;
const OUT_PROFILE: readonly (keyof typeof PROFILES)[] = ["commuteOut", "schoolOut", "otherOut", "commercial", "service"];
const BACK_PROFILE: readonly (keyof typeof PROFILES)[] = ["commuteBack", "schoolBack", "otherBack", "commercial", "service"];

/**
 * Bir yol kategorisinin bu saatteki gidiş (köke doğru) ve dönüş payı: günlük aracın o saate
 * düşen kesri. Saatlik hacimle aynı paylar; görsel araçlar akımları bununla saate böler.
 */
export function categoryShares(cat: number, hour: number): [number, number] {
  return [profileShares(OUT_PROFILE[cat])[hour], profileShares(BACK_PROFILE[cat])[hour]];
}

/** Kişi yolculuğu amaçları. */
export const PURPOSES = ["commute", "school", "health", "shopping", "leisure", "tourism", "air"] as const;
export const PURPOSE_NAMES: Record<(typeof PURPOSES)[number], string> = {
  commute: "İşe gidiş",
  school: "Okul",
  health: "Hastane",
  shopping: "Alışveriş",
  leisure: "Eğlence ve gezi",
  tourism: "Turist gezisi",
  air: "Havalimanı",
};
const P_COMMUTE = 0;
const P_SCHOOL = 1;
const P_HEALTH = 2;
const P_SHOPPING = 3;
const P_LEISURE = 4;
const P_TOURISM = 5;
const P_AIR = 6;
/** Amacın yol kategorisi ve toplu taşıma profil grubu (gidiş; dönüş +1). */
const PURPOSE_CAT = [0, 1, 2, 2, 2, 2, 2];
const PURPOSE_GROUP = [0, 2, 4, 4, 4, 4, 4];
const PURPOSE_OCCUPANCY = [
  MODE_CHOICE.occupancy.commute,
  MODE_CHOICE.occupancy.school,
  MODE_CHOICE.occupancy.other,
  MODE_CHOICE.occupancy.other,
  MODE_CHOICE.occupancy.other,
  MODE_CHOICE.occupancy.other,
  MODE_CHOICE.occupancy.other,
];

/** Amacın tercih profili payları (`TRAVELERS.shares`; sağlık, alışveriş ve eğlence "diğer"). */
const PURPOSE_TRAVELERS: readonly (readonly number[])[] = [
  TRAVELERS.shares.commute,
  TRAVELERS.shares.school,
  TRAVELERS.shares.other,
  TRAVELERS.shares.other,
  TRAVELERS.shares.other,
  TRAVELERS.shares.tourism,
  TRAVELERS.shares.air,
];

/** Şehir içi toplu taşıma türleri (uçuş hatları ayrı hesaplanır). */
export const TRANSIT_MODES: readonly LineModeId[] = ALL_LINE_MODES.filter((m) => m !== "air");
const MODE_COUNT = ALL_LINE_MODES.length;
const AIR_INDEX = ALL_LINE_MODES.indexOf("air");

export type ModeKey = "walk" | "car" | "taxi" | "transit";
export const MODE_KEYS: readonly ModeKey[] = ["walk", "car", "taxi", "transit"];
export const MODE_NAMES: Record<ModeKey, string> = { walk: "Yürüme", car: "Otomobil", taxi: "Taksi", transit: "Toplu taşıma" };

/** Hacim/kapasite düzeyi: 0 akıcı, 1 yoğun, 2 sıkışık, 3 tıkalı. */
export type TrafficLevel = 0 | 1 | 2 | 3;
export const LEVEL_NAMES: Record<TrafficLevel, string> = { 0: "Akıcı", 1: "Yoğun", 2: "Sıkışık", 3: "Tıkalı" };

export function levelOf(ratio: number): TrafficLevel {
  const t = TRAFFIC.levels;
  return ratio < t[0] ? 0 : ratio < t[1] ? 1 : ratio < t[2] ? 2 : 3;
}

/** BPR süre çarpanı: 1 + α (v/c)^β, üstten sınırlı. */
export function bprFactor(volume: number, capacity: number): number {
  if (!(capacity > 0) || volume <= 0) return 1;
  return Math.min(TRAFFIC.maxFactor, 1 + TRAFFIC.bprAlpha * Math.pow(volume / capacity, TRAFFIC.bprBeta));
}

/** Rotalamada kullanılan çarpan: adımına yuvarlanmış, en az 1. */
export function quantizeFactor(f: number): number {
  const step = TRAFFIC.routingStep;
  return Math.max(1, Math.round(f / step) * step);
}

// ───────────── Sonuç yapıları ─────────────

/** Aynı sefer saatlerinde çalışan otobüs hatlarının yoldaki saatlik akımı. */
export interface BusGroup {
  firstHour: number;
  lastHour: number;
  nightHeadway: number;
  /** Gündüz saatlerinde (her hat kendi aralığıyla) otomobil eşdeğeri ve araç-metre. */
  day: Float32Array;
  dayMeters: Float32Array;
  /** Gece saatlerinde (gece aralığıyla). */
  night: Float32Array;
  nightMeters: Float32Array;
}

export interface AssignmentSummary {
  /** Günlük tek yön kişi yolculuğu, ulaşım biçimine göre. */
  byMode: Record<ModeKey, number>;
  /** Günlük tek yön kişi yolculuğu, amaca göre. */
  byPurpose: number[];
  /** Hedefi belli olup hiçbir biçimle (yol, yürüme, hat) yapılamayan yolculuk. */
  unreachable: number;
  /** Alışveriş, eğlence ve turist gezisi için süre sınırı içinde ulaşılabilir hedef bulunmayan. */
  noDestination: number;
  /** Kişi × dakika (ortalama yolculuk süresi için). */
  personMinutes: number;
  /** Günlük tek yön araç seferi. */
  carVehicles: number;
  taxiVehicles: number;
  commercialVehicles: number;
  serviceVehicles: number;
  /** Okula yerleşen ve (ulaşamadığı ya da yer olmadığı için) yerleşemeyen öğrenci. */
  schoolPlaced: number;
  schoolUnplaced: number;
  /** Hastaneye günlük başvuru ve kapasite yüzünden karşılanamayan. */
  patients: number;
  patientsUnserved: number;
  /** Ziyaretçi kapasitesi yüzünden yapılamayan alışveriş/eğlence yolculuğu. */
  visitorsTurnedAway: number;
  /** Amaca göre yapılamayan yolculuk (hiçbir biçim yok). */
  unreachableByPurpose: number[];
  /** Amaç × biçim: günlük tek yön kişi yolculuğu (`PURPOSES` × `MODE_KEYS`). */
  purposeModes: Record<ModeKey, number>[];
  /** Tercih profiline göre (`TRAVELERS.profiles` sırasıyla) biçimler: günlük tek yön kişi yolculuğu. */
  byProfile: Record<ModeKey, number>[];
  /**
   * Toplu taşıma yolculuğu ana türe göre (en uzun süre binilen tür; `TRANSIT_MODES` anahtarlı,
   * tek yön). Otobüs + metro + yürüme yolculuğu, daha uzun binilen türün hanesine yazılır.
   */
  transitByMode: Record<string, number>;
  /** Toplu taşımada aktarma: kişi × aktarma, gidiş ve gerçek dönüş yolunda (iki yön). */
  transfers: number;
  /** En az bir aktarma yapan toplu taşıma yolculuğu (tek yön). */
  transferTrips: number;
  /** Birden çok türü kullanan toplu taşıma yolculuğu (ör. otobüs + metro; tek yön). */
  multimodal: number;
}

/** Bir aktarma merkezinin günlük aktarmaları (gidiş + dönüş; bugünkü atamadan). */
export interface HubLoad {
  /** Hattan hatta aktarma (kişi). */
  transfers: number;
  /** Toplu taşımadan uçağa ve uçaktan toplu taşımaya aktarma (havalimanı yolcusu). */
  air: number;
  /** Türden türe aktarma: `nereden × ALL_LINE_MODES.length + nereye` (havalimanı "air"). */
  pairs: Float64Array;
}

function emptySummary(): AssignmentSummary {
  return {
    byMode: { walk: 0, car: 0, taxi: 0, transit: 0 },
    byPurpose: PURPOSES.map(() => 0),
    unreachable: 0,
    noDestination: 0,
    personMinutes: 0,
    carVehicles: 0,
    taxiVehicles: 0,
    commercialVehicles: 0,
    serviceVehicles: 0,
    schoolPlaced: 0,
    schoolUnplaced: 0,
    patients: 0,
    patientsUnserved: 0,
    visitorsTurnedAway: 0,
    unreachableByPurpose: PURPOSES.map(() => 0),
    purposeModes: PURPOSES.map(() => ({ walk: 0, car: 0, taxi: 0, transit: 0 })),
    byProfile: TRAVELERS.profiles.map(() => ({ walk: 0, car: 0, taxi: 0, transit: 0 })),
    transitByMode: Object.fromEntries(TRANSIT_MODES.map((m) => [m, 0])),
    transfers: 0,
    transferTrips: 0,
    multimodal: 0,
  };
}

/**
 * Trafik ataması: bir günün bütün yolculuklarının yol kesimlerine ve hatlara yüklenmiş hâli.
 * Hacimler kök (hedef yapı) yönündedir; dönüş yolculuğu aynı yolu ters yönde kullanır.
 */
export interface Assignment {
  graphVersion: number;
  sections: number;
  /**
   * Kategori başına günlük araç (kök yönünde): `vol[c][2s + yön]`. Kesimin bir kısmını kullanan
   * araç da (yolculuğun başı ve sonu) o kesimin hacmine girer.
   */
  vol: Float32Array[];
  /** Kategori başına günlük araç-metre (kök yönünde; kesimde gerçekten gidilen uzunluk). */
  meters: Float32Array[];
  /** Otobüslerin saatlik otomobil eşdeğeri (gündüz seferlerinde; bütün hatlar). */
  bus: Float32Array;
  /** Otobüslerin saatlik araç-metresi (gündüz seferlerinde; bütün hatlar). */
  busMeters: Float32Array;
  /**
   * Sefer düzeni varsayılandan (06.00–23.00, gece yok) farklı bir hat varsa düzen başına akımlar;
   * yoksa null ve saatlik akım `bus`/`busMeters`'tan gelir.
   */
  busGroups: BusGroup[] | null;
  /** Geçerli hatların günlük yolcu yükleri ve hatlar (aynı sırayla; uçuş hatları hariç). */
  loads: LineLoad[];
  plans: readonly LinePlan[];
  /** Uçuşlar: seferlerin yolcuları (uçuş hattı yoksa null). */
  air: AirLoad | null;
  summary: AssignmentSummary;
  /**
   * Atama hesaplanırken geçerli olan aktarma merkezleri. Hat değişince `transit.hubs()` hemen yenilenir,
   * atama ise bir sonraki saatte: merkezin bugünkü aktarmaları bu listeyle eşlenir.
   */
  hubs: readonly TransferHub[];
  /** Aktarma merkezlerinin günlük aktarmaları (`hubs` sırasıyla). */
  hubLoads: HubLoad[];
  /** Atama hesaplanırken durak ağındaki duraklar (dizin → yapı kimliği; `stopTransfers` ile aynı sıra). */
  stopIds: readonly number[];
  /** Durak ağı dizini → bu durakta aktarmayla binen (gidiş + dönüş). */
  stopTransfers: Float64Array;
  /** Görsel araçlar için akımlar: kaynak yapı, kök yapı, kategori, günlük araç. */
  streamOrigin: Int32Array;
  streamRoot: Int32Array;
  streamCat: Uint8Array;
  streamVehicles: Float32Array;
}

/** Bir saatin yol durumu (gösterim ve gün sonu hesabı). */
export interface HourState {
  hour: number;
  /** Kesim × yön saatlik araç (otomobil eşdeğeri). */
  flow: Float32Array;
  /** BPR süre çarpanı. */
  factor: Float32Array;
  /** Araç-km ve araç-saat (bu saat). */
  vehicleKm: number;
  vehicleHours: number;
  /** v/c ≥ yoğun eşiği olan araç-km. */
  congestedKm: number;
}

/** Bir günün trafik özeti (geçmiş; kayda yazılır). */
export interface TrafficDay {
  /** Günün başladığı oyun dakikası. */
  t: number;
  /** Kişi yolculuğu (gidiş + dönüş), biçime göre. */
  walk: number;
  car: number;
  taxi: number;
  transit: number;
  /** Yol araç seferi (gidiş + dönüş; otomobil, taksi, ticari, hizmet). */
  vehicleTrips: number;
  /** Otobüs seferleri (tur başlangıcı). */
  busRuns: number;
  /** Ortalama kişi yolculuğu süresi (dk). */
  avgMinutes: number;
  vehicleKm: number;
  /** Ortalama hız (km/sa, araç-km ağırlıklı). */
  avgSpeed: number;
  /** v/c ≥ 0,85 olan yolda geçen araç-km payı (0–1). */
  congested: number;
  busRiders: number;
  ferryRiders: number;
  /** Kapasite ya da sefer saati yüzünden binemeyen. */
  unserved: number;
  /** Aşama 4: raylı türlerin taşıdığı yolcu (biniş; eski kayıtlarda yok). */
  tramRiders?: number;
  metroRiders?: number;
  railRiders?: number;
  hsrRiders?: number;
  /** Aşama 4: uçuşların taşıdığı yolcu (gidiş + dönüş seferleri). */
  airPassengers?: number;
  /** Aşama 4: toplu taşımada aktarma (kişi × aktarma, gidiş + dönüş). */
  transfers?: number;
}

/** Geçmişte tür başına yolcu alanı (raylı türler ve uçuş: eski kayıtlarda yok). */
export const RIDER_FIELDS = {
  bus: "busRiders",
  ferry: "ferryRiders",
  tram: "tramRiders",
  metro: "metroRiders",
  rail: "railRiders",
  highSpeedRail: "hsrRiders",
  air: "airPassengers",
} as const satisfies Record<LineModeId, keyof TrafficDay>;

export interface TrafficSaveState {
  /** Yumuşatılmış günlük tıkanıklık çarpanları: [kesim anahtarı × 2 + yön, çarpan]. */
  factors: [number, number][];
  history: TrafficDay[];
}

/** Bir kesimin oyuncuya gösterilen ayrıntısı. */
export interface RoadDetail {
  section: number;
  label: string;
  type: number;
  bridge: boolean;
  /** Metre. */
  length: number;
  /** Yön başına araç/sa. */
  capacity: number;
  /** km/sa. */
  freeSpeed: number;
  /** İki yön: bu saatteki araç/sa, v/c, hız (km/sa), geçiş süresi (dk), gecikme (dk), düzey. */
  dirs: { flow: number; ratio: number; speed: number; minutes: number; delay: number; level: TrafficLevel; daily: number }[];
  /** Serbest akışta geçiş (dk). */
  freeMinutes: number;
  /** Rotalamada kullanılan (dünkü) çarpan, iki yön. */
  routing: [number, number];
}

interface PersonDemand {
  origin: number;
  persons: number;
  /** Otomobil sahibi hanelerdeki kişi. */
  own: number;
  purpose: number;
}

interface VehicleDemand {
  origin: number;
  vehicles: number;
  cat: number;
}

interface RootDemand {
  persons: PersonDemand[];
  vehicles: VehicleDemand[];
}

/** Hedef adayı: kimlik, yol süresi (dk) ve hedefin giriş karesi (eşit sürede sıralama için). */
interface Candidate {
  id: number;
  time: number;
  tile: number;
}

/** Dial ağırlıkları önbelleğinin bellek sınırı (bayt). */
const DIAL_CACHE_BYTES = 16_000_000;

/** (süre, kare, kimlik) sırası: a, b'den önce mi. */
function before(time: number, tile: number, id: number, b: Candidate): boolean {
  return time < b.time || (time === b.time && (tile < b.tile || (tile === b.tile && id < b.id)));
}

/**
 * Sıralı listeye ekler; liste en çok `k` aday tutar (k'ıncıdan iyi değilse eklenmez). Nesne
 * yalnızca listeye girecek aday için üretilir.
 */
function insertCandidate(list: Candidate[], k: number, time: number, tile: number, id: number): void {
  const full = list.length >= k;
  if (full && !before(time, tile, id, list[list.length - 1])) return;
  let i = full ? list.length - 1 : list.length;
  if (!full) list.push(list[0]);
  while (i > 0 && before(time, tile, id, list[i - 1])) {
    list[i] = list[i - 1];
    i--;
  }
  list[i] = { id, time, tile };
}

/** Ziyaret türü (alışveriş, eğlence): hedef sınıfı, kaynak başına yol adayları ve süre sınırı. */
interface VisitKind {
  isTarget: (id: number) => boolean;
  lists: Map<number, Candidate[]>;
  limit: number;
}

/**
 * Trafik. Yolculuklar kentin gerçek durumundan üretilir: hanelerin işleri (işe gidiş), okul
 * çağındaki çocuklar ve öğrenciler (okul kapasitesine göre en yakın okul), hastane başvurusu
 * (hasta kapasitesiyle sınırlı), alışveriş ve eğlence (ziyaretçi kapasitesine göre çekim
 * modeli), oteldeki turistler, ticari araçlar ve hizmet araçları. Her kişi yolculuğu yürüme,
 * otomobil (hanenin otomobili varsa), taksi ve toplu taşıma arasında genelleştirilmiş
 * maliyetle (logit) bölünür. Araçlar hedefe köklü en kısa yol ağaçları üzerinde çok yollu
 * (Dial) yüklenir; saatlik hacim yolculuk profilleriyle bulunur, süre BPR formülüyle uzar.
 *
 * Belirlenimcilik: atama durumun saf bir işlevidir. Gösterim için önbellekte tutulur ve
 * değişiklik olunca yenilenir; kalıcı sonuçlar (bilet geliri, hat gideri, tıkanıklık
 * çarpanları, geçmiş) yalnızca gün sonunda, o anki durumdan yeniden hesaplanan atamadan
 * çıkar. Kaydet → yükle → devam bu yüzden kesintisiz oyunla aynıdır.
 */
export class TrafficSystem {
  /** İsteğe bağlı süre ölçümü (yalnızca ölçüm koşuları; sonucu etkilemez). */
  timings: Timings | null = null;
  /** Uçuşlar (talep buradan hesaplanır, seferlere `AirSystem` dağıtır); `Simulation` bağlar. */
  air: AirSystem | null = null;
  /** Dial ağırlıkları önbelleği (ağaç → ağırlıklar) ve geçerli olduğu ağaç dönemi. */
  private readonly dialCache = new Map<Tree, DialWeights>();
  private dialBytes = 0;
  private dialEpoch = -1;
  /** Yumuşatılmış günlük çarpanlar (kesim anahtarı × 2 + yön → çarpan; 1 olanlar tutulmaz). */
  readonly factors = new Map<number, number>();
  history: TrafficDay[] = [];
  /** Gösterilen atama ve saat (önbellek). */
  private display: Assignment | null = null;
  private hourCache: HourState | null = null;
  private dirty = true;
  private urgent = true;
  private sinceRefresh = 0;
  /**
   * Gösterilen atamanın saat adımında hesaplandığı an (oyun dakikası; bilinmiyorsa −1). Gün
   * sonu aynı adımda, araya hiçbir değişiklik girmeden hesaplanmış atamayı yeniden hesaplamaz:
   * atama durumun saf işlevidir, sonuç birebir aynıdır (tests/determinism.test.ts).
   */
  private displayAt = -1;
  /** Atama sayısı (ölçüm ve testler için). */
  runs = 0;
  /** Her yeni atamada artar (arayüz ve çizim). */
  version = 0;

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
    private readonly transit: TransitSystem,
    private readonly services: ServiceCoverageSystem,
  ) {}

  /** Yolculukları değiştirebilecek bir şey oldu. `urgent`: yol, yapı ya da hat (hemen yenilenir). */
  markDirty(urgent = false): void {
    this.dirty = true;
    if (urgent) this.urgent = true;
  }

  /** Gösterilen atama (gerekirse hemen hesaplanır). */
  assignment(): Assignment {
    if (!this.display || this.display.graphVersion !== this.net.version || this.display.sections !== this.net.graph.sectionCount) this.refresh();
    return this.display!;
  }

  private refresh(now = -1): void {
    this.display = this.compute();
    this.displayAt = now;
    this.dirty = false;
    this.urgent = false;
    this.sinceRefresh = 0;
    this.hourCache = null;
    this.version++;
  }

  /**
   * Saat başı: gösterilen atama gerekiyorsa yenilenir, saatin yol durumu hesaplanır.
   * `now`: adımın oyun dakikası (gün sonunun aynı adımdaki atamayı tanıması için).
   */
  hourly(hour: number, now = -1): HourState {
    this.sinceRefresh++;
    const stale = !this.display || this.display.graphVersion !== this.net.version;
    if (stale || (this.dirty && (this.urgent || this.sinceRefresh >= TRAFFIC.refreshHours))) this.refresh(now);
    this.hourCache = this.hourState(this.assignment(), hour);
    return this.hourCache;
  }

  /**
   * Gösterilen atama, yeniden hesaplatmadan: yol ağı değiştiyse ve atama henüz yenilenmediyse
   * null. Çizim döngüsü bunu kullanır (hesabı simülasyonun saat adımına bırakır).
   */
  peek(): Assignment | null {
    const a = this.display;
    return a && a.graphVersion === this.net.version && a.sections === this.net.graph.sectionCount ? a : null;
  }

  /** Saatin yol durumu, atamayı yeniden hesaplatmadan (çizim); atama eskimişse null. */
  peekHour(hour: number): HourState | null {
    const a = this.peek();
    if (!a) return null;
    if (!this.hourCache || this.hourCache.hour !== hour || this.hourCache.flow.length !== a.sections * 2) this.hourCache = this.hourState(a, hour);
    return this.hourCache;
  }

  /** Şu anki saatin yol durumu (gösterim). */
  current(hour: number): HourState {
    const a = this.assignment();
    if (!this.hourCache || this.hourCache.hour !== hour || this.hourCache.flow.length !== a.sections * 2) this.hourCache = this.hourState(a, hour);
    return this.hourCache;
  }

  // ───────────── Saatlik hacim ─────────────

  hourState(a: Assignment, hour: number): HourState {
    const g = this.net.graph;
    const n = a.sections * 2;
    const flow = new Float32Array(n);
    const factor = new Float32Array(n);
    const outS: number[] = [];
    const backS: number[] = [];
    for (let c = 0; c < CATS; c++) {
      outS.push(profileShares(OUT_PROFILE[c])[hour]);
      backS.push(profileShares(BACK_PROFILE[c])[hour]);
    }
    // Bu saatin otobüs akımı: bütün hatlar varsayılan düzendeyse tek dizi, değilse düzen başına.
    let busFlow: Float32Array | null = inService(hour) ? a.bus : null;
    let busMeters: Float32Array | null = inService(hour) ? a.busMeters : null;
    if (a.busGroups) {
      busFlow = new Float32Array(n);
      busMeters = new Float32Array(n);
      for (const gr of a.busGroups) {
        const day = hour >= gr.firstHour && hour < gr.lastHour;
        if (!day && gr.nightHeadway <= 0) continue;
        const f = day ? gr.day : gr.night;
        const fm = day ? gr.dayMeters : gr.nightMeters;
        for (let i = 0; i < n; i++) {
          busFlow[i] += f[i];
          busMeters[i] += fm[i];
        }
      }
    }
    let vehicleKm = 0;
    let vehicleHours = 0;
    let congestedKm = 0;
    for (let i = 0; i < n; i++) {
      const opp = i ^ 1;
      const s = i >> 1;
      let v = busFlow ? busFlow[i] : 0;
      let m = busMeters ? busMeters[i] : 0;
      for (let c = 0; c < CATS; c++) {
        v += a.vol[c][i] * outS[c] + a.vol[c][opp] * backS[c];
        m += a.meters[c][i] * outS[c] + a.meters[c][opp] * backS[c];
      }
      flow[i] = v;
      const cap = g.secCapacity[s];
      const f = bprFactor(v, cap);
      factor[i] = f;
      if (m > 0) {
        const km = m / 1000;
        vehicleKm += km;
        vehicleHours += (km * f) / g.secSpeed[s];
        if (cap > 0 && v / cap >= TRAFFIC.levels[1]) congestedKm += km;
      }
    }
    return { hour, flow, factor, vehicleKm, vehicleHours, congestedKm };
  }

  // ───────────── Atama ─────────────

  /**
   * Bir kökün Dial ağırlıkları (önbellekli). Ağırlıklar ağaca bağlıdır; ağaçlar yol ya da
   * rotalama çarpanı değişince yenilenir (ağaç dönemi), önbellek de o zaman boşalır. Bellek
   * sınırı aşılınca en eski kayıt atılır; atılan yeniden hesaplanır ve aynı sonucu verir.
   */
  private dialWeightsOf(tree: Tree): DialWeights {
    const net = this.net;
    if (this.dialEpoch !== net.treeEpoch) {
      this.dialCache.clear();
      this.dialBytes = 0;
      this.dialEpoch = net.treeEpoch;
    }
    const hit = this.dialCache.get(tree);
    if (hit) return hit;
    const w = dialWeights(net.graph, net.car, tree);
    this.dialCache.set(tree, w);
    this.dialBytes += w.W.byteLength + w.L.byteLength;
    while (this.dialBytes > DIAL_CACHE_BYTES && this.dialCache.size > 1) {
      const [oldest, ow] = this.dialCache.entries().next().value!;
      this.dialCache.delete(oldest);
      this.dialBytes -= ow.W.byteLength + ow.L.byteLength;
    }
    return w;
  }

  /**
   * Yol üzerinden `limit` dakika içinde ulaşılan hedefler, her kaynak için süre, giriş karesi ve
   * kimlik sırasıyla. Süre kaynaktan hedefe otomobil yolculuğudur (rotalama çarpanlarıyla) ve
   * hedefin kendi ağacından okunur: kaynak başına ayrı arama yapılmaz, hedef sayısı kadar ağaç
   * kurulur ve bu ağaçlar yüklemede (hedef köktür) yeniden kullanılır. Dış döngü hedeflerdedir;
   * ağaç önbelleği küçük olsa da her ağaç bir kez kurulur.
   */
  private roadReach(origins: readonly Building[], targets: readonly number[], limit: number, k = Infinity): Map<number, Candidate[]> {
    const out = new Map<number, Candidate[]>();
    if (!origins.length || !targets.length || k <= 0) return out;
    const net = this.net;
    const g = net.graph;
    const cost = net.car;
    // Kaynağın kendi kesiminin uçlarına süreleri hedeften bağımsızdır: bir kez hesaplanır.
    const O = origins.length;
    const from = origins.map((o) => net.access(o));
    const endA = new Int32Array(O).fill(-1);
    const endB = new Int32Array(O).fill(-1);
    const toA = new Float64Array(O);
    const toB = new Float64Array(O);
    for (let i = 0; i < O; i++) {
      const p = from[i];
      if (!p) continue;
      if (p.node >= 0) {
        endA[i] = p.node;
        continue;
      }
      const s = p.section;
      endA[i] = g.secA[s];
      endB[i] = g.secB[s];
      toA[i] = cost.partial(s, 1, p.pos, 0);
      toB[i] = cost.partial(s, 0, p.pos, g.chainLength(s) - 1);
    }
    const lists: (Candidate[] | undefined)[] = new Array(O);
    for (const t of targets) {
      const rp = net.accessOf(t);
      if (!rp) continue;
      const time = net.carTree(rp).time;
      for (let i = 0; i < O; i++) {
        const p = from[i];
        if (!p || p.comp !== rp.comp) continue;
        // routing.startTime ile aynı: düğümdeyse ağaç süresi; kesimdeyse iki uçtan ve (kök aynı
        // kesimdeyse) doğrudan gidişin en kısası.
        let x: number;
        if (p.node >= 0) x = rp.node === p.node ? 0 : time[p.node];
        else {
          x = Math.min(toA[i] + time[endA[i]], toB[i] + time[endB[i]]);
          if (rp.section === p.section) x = Math.min(x, cost.partial(p.section, rp.pos >= p.pos ? 0 : 1, p.pos, rp.pos));
        }
        if (!(x <= limit)) continue;
        let list = lists[i];
        if (!list) lists[i] = list = [];
        insertCandidate(list, k, x, rp.tile, t);
      }
    }
    for (let i = 0; i < O; i++) {
      const list = lists[i];
      if (list) out.set(origins[i].id, list);
    }
    return out;
  }

  /**
   * Kökü kaynak olan sürüm: köke yol süresi en kısa `k` hedef (aynı sıra ve sınır). Kökün
   * ağacı süre sırasıyla dışa doğru taranır; k'ıncı hedeften daha uzak bir düğüme gelince
   * durur (taranmamış her hedef en az o düğümün süresi kadar uzaktadır).
   */
  private nearestToRoot(root: Building, k: number, limit: number, isTarget: (id: number) => boolean): Candidate[] {
    const net = this.net;
    const rp = net.access(root);
    if (!rp || k <= 0) return [];
    const g = net.graph;
    const cost = net.car;
    const tree = net.carTree(rp);
    const best: Candidate[] = [];
    const seen = new Set<number>();
    const scanned = new Set<number>();
    const consider = (id: number) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (!isTarget(id)) return;
      const p = net.accessOf(id);
      if (!p || p.comp !== rp.comp) return;
      const time = startTime(g, tree, cost, p);
      if (time <= limit) insertCandidate(best, k, time, p.tile, id);
    };
    const scan = (s: number) => {
      if (scanned.has(s)) return;
      scanned.add(s);
      for (const id of net.buildingsOnSection(s)) consider(id);
    };
    if (rp.node < 0) scan(rp.section);
    for (let i = 0; i < tree.order.length; i++) {
      const u = tree.order[i];
      const tu = tree.time[u];
      if (!(tu <= limit)) break;
      if (best.length === k && best[k - 1].time < tu) break;
      for (const id of net.buildingsAtNode(u)) consider(id);
      for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) scan(g.adjSec[e]);
    }
    return best;
  }

  /** Bütün günün yolculuklarını üretir ve ağlara yükler (durumun saf işlevi). */
  compute(): Assignment {
    this.runs++;
    const T = this.timings;
    T?.start("yolcu talebi");
    const city = this.city;
    const net = this.net;
    const g = net.graph;
    const world = city.world;
    const summary = emptySummary();
    const roots = new Map<number, RootDemand>();
    const rootOf = (id: number) => {
      let r = roots.get(id);
      if (!r) roots.set(id, (r = { persons: [], vehicles: [] }));
      return r;
    };
    const addPersons = (root: number, origin: number, persons: number, own: number, purpose: number) => {
      if (persons <= 0) return;
      rootOf(root).persons.push({ origin, persons, own, purpose });
    };
    const addVehicles = (root: number, origin: number, vehicles: number, cat: number) => {
      if (vehicles <= 0) return;
      rootOf(root).vehicles.push({ origin, vehicles, cat });
    };
    const idx = city.index();
    const active = (b: Building) => !!city.sims.get(b.id)?.active;

    // ── Hane bilgileri: konut başına kişi, otomobil sahipliği, öğrenciler.
    const homeInfo = new Map<number, { people: number; ownShare: number; kids: number; teens: number; students: number }>();
    const households = city.householdsById();
    const commute = new Map<number, Map<number, { persons: number; own: number }>>();
    for (const h of households) {
      let info = homeInfo.get(h.home);
      if (!info) homeInfo.set(h.home, (info = { people: 0, ownShare: 0, kids: 0, teens: 0, students: 0 }));
      const own = MODE_CHOICE.carOwnership[h.kind] ?? 0;
      info.ownShare += h.size * own;
      info.people += h.size;
      info.kids += h.kids;
      info.teens += h.teens;
      info.students += h.students;
      for (const j of h.jobs) {
        let m = commute.get(j);
        if (!m) commute.set(j, (m = new Map()));
        const e = m.get(h.home) ?? { persons: 0, own: 0 };
        e.persons += 1;
        e.own += own;
        m.set(h.home, e);
      }
    }
    for (const info of homeInfo.values()) info.ownShare = info.people > 0 ? info.ownShare / info.people : 0;
    const homeIds = [...homeInfo.keys()].sort((a, b) => a - b);

    // ── 1. İşe gidiş.
    // Sıra hanelerin kimlik sırasından gelir (belirlenimci); ayrıca sıralamaya gerek yok.
    for (const [work, m] of commute) {
      for (const [home, e] of m) addPersons(work, home, e.persons, e.own, P_COMMUTE);
    }

    // ── Hedef sınıfları: her yapı bir kez sınıflandırılır.
    const schoolsOf = new Map<string, number[]>();
    const schoolCap = new Map<number, number>();
    const hospitals: number[] = [];
    const shops: number[] = [];
    const leisure: number[] = [];
    const lodgings: Building[] = [];
    for (const b of idx.all) {
      if (!active(b)) continue;
      const p = city.profileOf(b);
      const roles = tripRoles(getBuildingDef(b.defId), p);
      if (roles.school) {
        schoolCap.set(b.id, p.students);
        let list = schoolsOf.get(roles.school);
        if (!list) schoolsOf.set(roles.school, (list = []));
        list.push(b.id);
      }
      if (roles.hospital) hospitals.push(b.id);
      if (roles.lodging) lodgings.push(b);
      if (roles.shop) shops.push(b.id);
      if (roles.leisure) leisure.push(b.id);
    }
    const shopSet = new Set(shops);
    const leisureSet = new Set(leisure);
    const hospitalSet = new Set(hospitals);
    const homeBuildings = homeIds.map((id) => world.buildings.get(id)).filter((b): b is Building => !!b);

    // ── Hedef adayı: yol üzerinden en yakın K hedef (süre, giriş karesi, kimlik sırasıyla),
    // yetmezse toplu taşımayla. Yol süreleri hedeflerin kendi ağaçlarından okunur (bkz. roadReach).
    const candidates = (from: Building, list: readonly Candidate[] | undefined, limit: number, k: number, isTarget: (id: number) => boolean): { id: number; time: number }[] => {
      const out: { id: number; time: number }[] = [];
      if (list) {
        for (const c of list) {
          if (!isTarget(c.id)) continue;
          out.push(c);
          if (out.length >= k) return out;
        }
      }
      const byTransit = this.transit.candidates(from, TRANSPORT.maxCommuteMinutes, isTarget);
      if (!byTransit.length) return out;
      const seen = new Set(out.map((c) => c.id));
      for (const c of byTransit) {
        if (c.time > limit || seen.has(c.id)) continue;
        out.push(c);
        if (out.length >= k) break;
      }
      return out;
    };

    // ── 2. Okul: her kademe en yakın, yeri olan okula (kapasite: öğrenci sayısı).
    const levels: { type: string; key: "kids" | "teens" | "students" }[] = [
      { type: "primary", key: "kids" },
      { type: "secondary", key: "teens" },
      { type: "university", key: "students" },
    ];
    const levelSets = levels.map((lv) => new Set(schoolsOf.get(lv.type) ?? []));
    const hasRoom = levelSets.map((set) => (id: number) => set.has(id) && (schoolCap.get(id) ?? 0) > 0);
    const schoolLists = levels.map((lv) =>
      this.roadReach(
        homeBuildings.filter((h) => homeInfo.get(h.id)![lv.key] > 0),
        schoolsOf.get(lv.type) ?? [],
        TRIPS.schoolMaxMinutes,
      ),
    );
    for (const homeId of homeIds) {
      const home = world.buildings.get(homeId);
      const info = homeInfo.get(homeId)!;
      if (!home) continue;
      for (let li = 0; li < levels.length; li++) {
        const lv = levels[li];
        let need = info[lv.key];
        if (need <= 0) continue;
        for (const c of candidates(home, schoolLists[li].get(homeId), TRIPS.schoolMaxMinutes, 8, hasRoom[li])) {
          if (need <= 0) break;
          const room = schoolCap.get(c.id) ?? 0;
          const take = Math.min(room, need);
          if (take <= 0) continue;
          schoolCap.set(c.id, room - take);
          need -= take;
          addPersons(c.id, homeId, take, take * info.ownShare, P_SCHOOL);
          summary.schoolPlaced += take;
        }
        summary.schoolUnplaced += need;
      }
    }

    // ── 3. Hastane: kişi başına günlük başvuru, en yakın hastaneye; hasta kapasitesiyle sınırlı.
    const hospitalPatients = new Map<number, number>();
    const healthDemand: { home: number; hospital: number; persons: number; own: number }[] = [];
    const isHospital = (id: number) => hospitalSet.has(id);
    const occupied = homeBuildings.filter((h) => homeInfo.get(h.id)!.people > 0);
    const hospitalLists = this.roadReach(occupied, hospitals, TRIPS.healthMaxMinutes, 1);
    for (const homeId of homeIds) {
      const home = world.buildings.get(homeId);
      const info = homeInfo.get(homeId)!;
      if (!home || info.people <= 0) continue;
      const persons = info.people * TRIPS.healthPerPerson;
      summary.patients += persons;
      const [c] = candidates(home, hospitalLists.get(homeId), TRIPS.healthMaxMinutes, 1, isHospital);
      if (!c) {
        summary.patientsUnserved += persons;
        continue;
      }
      healthDemand.push({ home: homeId, hospital: c.id, persons, own: persons * info.ownShare });
      hospitalPatients.set(c.id, (hospitalPatients.get(c.id) ?? 0) + persons);
    }
    const hospitalScale = new Map<number, number>();
    for (const [id, demand] of hospitalPatients) {
      const cap = city.profileOf(world.buildings.get(id)!).patients;
      hospitalScale.set(id, demand > cap ? cap / demand : 1);
    }
    for (const d of healthDemand) {
      const sc = hospitalScale.get(d.hospital) ?? 1;
      summary.patientsUnserved += d.persons * (1 - sc);
      addPersons(d.hospital, d.home, d.persons * sc, d.own * sc, P_HEALTH);
    }

    // ── 4. Alışveriş, eğlence ve turist gezileri: çekim modeli, ziyaretçi kapasitesiyle sınırlı.
    const isShop = (id: number) => shopSet.has(id);
    const isLeisure = (id: number) => leisureSet.has(id);
    const visitorsOf = (id: number) => city.profileOf(world.buildings.get(id)!).visitors;
    const gravity: { origin: number; dest: number; persons: number; own: number; purpose: number }[] = [];
    const arrivals = new Map<number, number>();
    const visitorOrigins = [...occupied, ...lodgings];
    const shopLists = this.roadReach(visitorOrigins, shops, TRIPS.shoppingMaxMinutes, TRIPS.gravityTopK);
    const leisureLists = this.roadReach(visitorOrigins, leisure, TRIPS.leisureMaxMinutes, TRIPS.gravityTopK);
    const shopping: VisitKind = { isTarget: isShop, lists: shopLists, limit: TRIPS.shoppingMaxMinutes };
    const outing: VisitKind = { isTarget: isLeisure, lists: leisureLists, limit: TRIPS.leisureMaxMinutes };
    const spread = (origin: Building, persons: number, ownShare: number, purpose: number, kind: VisitKind) => {
      if (persons <= 0) return;
      const cands = candidates(origin, kind.lists.get(origin.id), kind.limit, TRIPS.gravityTopK, kind.isTarget);
      if (!cands.length) {
        summary.noDestination += persons;
        return;
      }
      const w = cands.map((c) => visitorsOf(c.id) * Math.exp(-TRIPS.gravityBeta * c.time));
      const sum = w.reduce((a, b) => a + b, 0);
      cands.forEach((c, i) => {
        const share = sum > 0 ? w[i] / sum : 1 / cands.length;
        const p = persons * share;
        gravity.push({ origin: origin.id, dest: c.id, persons: p, own: p * ownShare, purpose });
        arrivals.set(c.id, (arrivals.get(c.id) ?? 0) + p);
      });
    };
    for (const homeId of homeIds) {
      const home = world.buildings.get(homeId);
      const info = homeInfo.get(homeId)!;
      if (!home || info.people <= 0) continue;
      spread(home, info.people * TRIPS.shoppingPerPerson, info.ownShare, P_SHOPPING, shopping);
      spread(home, info.people * TRIPS.leisurePerPerson, info.ownShare, P_LEISURE, outing);
    }
    for (const b of lodgings) {
      const guests = city.profileOf(b).visitors;
      spread(b, guests * TRIPS.touristTrips * TRIPS.touristShoppingShare, 0, P_TOURISM, shopping);
      spread(b, guests * TRIPS.touristTrips * (1 - TRIPS.touristShoppingShare), 0, P_TOURISM, outing);
    }
    const destScale = new Map<number, number>();
    for (const [id, n] of arrivals) {
      const cap = visitorsOf(id);
      destScale.set(id, n > cap ? cap / n : 1);
    }
    for (const t of gravity) {
      const sc = destScale.get(t.dest) ?? 1;
      summary.visitorsTurnedAway += t.persons * (1 - sc);
      addPersons(t.dest, t.origin, t.persons * sc, t.own * sc, t.purpose);
    }

    // ── 5. Ticari araçlar: dükkân/ofis servis araçları konutlara, sanayi kamyonları dükkânlara.
    // Yalnızca yol üzerinden: servis aracında kök iş yeridir (süre konuttan iş yerine; yük de bu
    // yönde yüklenir), kamyonda kök dükkândır.
    const isOccupiedHome = (id: number) => (homeInfo.get(id)?.people ?? 0) > 0;
    const freightSources = idx.workplaces.filter((b) => {
      const s = city.sims.get(b.id);
      return !!s?.active && s.employees > 0;
    });
    const truckLists = this.roadReach(
      freightSources.filter((b) => city.profileOf(b).jobType === "industry"),
      shops,
      TRIPS.freightMaxMinutes,
      TRIPS.freightTopK,
    );
    for (const b of freightSources) {
      const s = city.sims.get(b.id)!;
      const p = city.profileOf(b);
      if (p.jobType === "commerce" || p.jobType === "office") {
        const vans = s.employees * TRIPS.vansPerJob;
        const cands = this.nearestToRoot(b, TRIPS.freightTopK, TRIPS.freightMaxMinutes, isOccupiedHome);
        const w = cands.map((c) => (homeInfo.get(c.id)?.people ?? 0) * Math.exp(-TRIPS.gravityBeta * c.time));
        const sum = w.reduce((a, x) => a + x, 0);
        cands.forEach((c, i) => addVehicles(b.id, c.id, sum > 0 ? (vans * w[i]) / sum : 0, 3));
      } else if (p.jobType === "industry") {
        const trucks = s.employees * TRIPS.trucksPerIndustryJob;
        const cands = truckLists.get(b.id) ?? [];
        const w = cands.map((c) => visitorsOf(c.id) * Math.exp(-TRIPS.gravityBeta * c.time));
        const sum = w.reduce((a, x) => a + x, 0);
        cands.forEach((c, i) => addVehicles(c.id, b.id, sum > 0 ? (trucks * w[i]) / sum : 0, 3));
      }
    }

    // ── 6. Hizmet araçları: devriye, itfaiye, ambulans, çöp kamyonu; yol üzerinden ulaştıkları konutlara.
    const servedPatients = new Map<number, number>();
    for (const d of healthDemand) servedPatients.set(d.hospital, (servedPatients.get(d.hospital) ?? 0) + d.persons * (hospitalScale.get(d.hospital) ?? 1));
    for (const b of idx.services) {
      const p = city.profileOf(b);
      if (!active(b) || !p.serviceType) continue;
      const reach = this.services.reachOf(b.id);
      if (!reach || !reach.homes.length) continue;
      let trips = 0;
      if (p.serviceType === "police") trips = TRIPS.patrolsPerPolice;
      else if (p.serviceType === "fire") trips = TRIPS.patrolsPerFire;
      else if (p.serviceType === "health") trips = (servedPatients.get(b.id) ?? 0) * TRIPS.ambulancePerPatient;
      else if (p.serviceType === "waste") trips = reach.homes.length * TRIPS.wasteTripsPerHome;
      if (trips <= 0) continue;
      let sum = 0;
      const w = reach.homes.map((id, i) => {
        const v = (homeInfo.get(id)?.people ?? 0) * reach.weights[i];
        sum += v;
        return v;
      });
      if (sum <= 0) continue;
      reach.homes.forEach((id, i) => addVehicles(b.id, id, (trips * w[i]) / sum, 4));
    }

    // ── 7. Havalimanına yolculuk: uçuş talebi nüfustan (konut sakini, otel misafiri, ofis ve ticaret
    // çalışanı; bkz. airDemand). Yalnızca seferlerin taşıyabildiği yolcular (koltuk ve terminal
    // kapasitesi) havalimanına gider ve döner; harita dışına ışınlanma yok, kara yolculuğu atanır.
    let airLoad: AirLoad | null = null;
    const airMarkets = this.air ? this.air.markets() : null;
    if (this.air && airMarkets && airMarkets.lines.length) {
      const origins: AirOrigin[] = [];
      const from: Building[] = [];
      for (const homeId of homeIds) {
        const home = world.buildings.get(homeId);
        const info = homeInfo.get(homeId)!;
        if (!home || info.people <= 0) continue;
        origins.push({ id: homeId, people: info.people, gen: info.people * AIR.tripsPerResident, own: info.ownShare });
        from.push(home);
      }
      for (const b of lodgings) {
        const guests = city.profileOf(b).visitors;
        if (guests <= 0) continue;
        origins.push({ id: b.id, people: guests, gen: guests * AIR.tripsPerGuest, own: 0 });
        from.push(b);
      }
      for (const b of freightSources) {
        const jt = city.profileOf(b).jobType;
        if (jt !== "office" && jt !== "commerce") continue;
        const e = city.sims.get(b.id)!.employees;
        origins.push({ id: b.id, people: e, gen: e * AIR.tripsPerJob, own: AIR.businessOwnShare });
        from.push(b);
      }
      const terminals = airMarkets.terminals;
      const terminalSet = new Set(terminals);
      const isTerminal = (id: number) => terminalSet.has(id);
      const lists = this.roadReach(from, terminals, AIR.accessMaxMinutes, terminals.length);
      const access = from.map((b) => candidates(b, lists.get(b.id), AIR.accessMaxMinutes, terminals.length, isTerminal));
      const demand = airDemand(origins, access, airMarkets.lines, airMarkets.terminalComplex, this.transit.fares.air);
      airLoad = this.air.allocate(demand.lineDemand);
      for (const t of demand.trips) {
        const r = airLoad.ratio.get(t.line) ?? 0;
        addPersons(t.terminal, t.origin, t.persons * r, t.own * r, P_AIR);
      }
    }

    // ── Yükleme.
    T?.stop();
    T?.start("biçim seçimi ve yol ataması");
    const S = g.sectionCount;
    const vol = Array.from({ length: CATS }, () => new Float32Array(S * 2));
    const meters = Array.from({ length: CATS }, () => new Float32Array(S * 2));
    const loads = this.transit.newLoads();
    const plans = this.transit.loadedPlans();
    // Toplu taşıma çiftleri: (profil, biniş durağı, iniş durağı) → grup başına kişi; son hane havalimanı yolcusu.
    const transitPairs = new Map<number, Float64Array>();
    const pairBase = Math.max(1, this.transit.stopCount());
    const sOrigin: number[] = [];
    const sRoot: number[] = [];
    const sCat: number[] = [];
    const sVeh: number[] = [];
    const F = new Float64Array(g.nodeCount * CATS);
    const I = new Float64Array(g.adjSec.length * CATS);
    const touched = new Uint8Array(g.nodeCount);
    const theta = MODE_CHOICE.theta;
    const consts = MODE_CHOICE.constants;
    for (const rootId of [...roots.keys()].sort((a, b) => a - b)) {
      const demand = roots.get(rootId)!;
      const rootB = world.buildings.get(rootId);
      if (!rootB) continue;
      const rp = net.access(rootB);
      const tree = rp ? net.carTree(rp) : null;
      const wtree = rp && demand.persons.length ? net.walkTree(rp) : null;
      let dial: DialLoader | null = null;
      const inject = (from: AccessPoint, veh: number, cat: number, best: { time: number; node: number; dir: 0 | 1 }) => {
        if (!tree || veh <= 0 || !(best.time < Infinity)) return;
        if (!dial) dial = new DialLoader(g, net.car, tree, rp!, this.dialWeightsOf(tree), F, I, touched, vol, meters);
        dial.inject(from, veh, cat, best);
      };
      for (const d of demand.persons) {
        const op = net.accessOf(d.origin);
        let tc = Infinity;
        let km = 0;
        let reach: ReturnType<typeof reachToRoot> | null = null;
        if (op && tree && op.comp === rp!.comp) {
          reach = reachToRoot(g, tree, net.car, op);
          tc = reach.time;
          km = reach.meters / 1000;
        }
        let tw = Infinity;
        if (op && wtree && op.comp === rp!.comp) {
          const r = reachToRoot(g, wtree, net.walk, op);
          if (r.time <= MODE_CHOICE.maxWalkMinutes) tw = r.time;
        }
        // Yolcular tercih profillerine bölünür: her profil toplu taşımada kendi en iyi yolunu ve
        // kendi biçimini seçer (zaman değeri, bekleme, yürüme, aktarma, kalabalık, konfor).
        const shares = PURPOSE_TRAVELERS[d.purpose];
        let pc = 0;
        let pt = 0;
        let made = 0;
        for (let pf = 0; pf < shares.length; pf++) {
          const share = shares[pf];
          if (share <= 0) continue;
          const tp = TRAVELERS.profiles[pf];
          const persons = d.persons * share;
          const own = d.own * share;
          const j = this.transit.journey(d.origin, rootId, pf);
          const carCost = tc + MODE_CHOICE.parkingMinutes + (MODE_CHOICE.carCostPerKm * km) / tp.valueOfTime;
          const taxiCost = tc + tp.wait * MODE_CHOICE.taxiWaitMinutes + (MODE_CHOICE.taxiOpenFare + MODE_CHOICE.taxiFarePerKm * km) / tp.valueOfTime;
          const vWalk = tw < Infinity ? Math.exp(consts.walk - theta * tp.walk * tw) : 0;
          const vCar = tc < Infinity ? Math.exp(consts.car - theta * carCost) : 0;
          const vTaxi = tc < Infinity ? Math.exp(consts.taxi - theta * taxiCost) : 0;
          const vTransit = j ? Math.exp(consts.transit - theta * j.cost) : 0;
          const noOwn = persons - own;
          const sumOwn = vWalk + vCar + vTaxi + vTransit;
          const sumNo = vWalk + vTaxi + vTransit;
          const fw = (sumOwn > 0 ? (own * vWalk) / sumOwn : 0) + (sumNo > 0 ? (noOwn * vWalk) / sumNo : 0);
          const fc = sumOwn > 0 ? (own * vCar) / sumOwn : 0;
          const ft = (sumOwn > 0 ? (own * vTaxi) / sumOwn : 0) + (sumNo > 0 ? (noOwn * vTaxi) / sumNo : 0);
          const fr = (sumOwn > 0 ? (own * vTransit) / sumOwn : 0) + (sumNo > 0 ? (noOwn * vTransit) / sumNo : 0);
          pc += fc;
          pt += ft;
          made += fw + fc + ft + fr;
          const bp = summary.byProfile[pf];
          bp.walk += fw;
          bp.car += fc;
          bp.taxi += ft;
          bp.transit += fr;
          const pm = summary.purposeModes[d.purpose];
          pm.walk += fw;
          pm.car += fc;
          pm.taxi += ft;
          pm.transit += fr;
          summary.byMode.walk += fw;
          summary.byMode.car += fc;
          summary.byMode.taxi += ft;
          summary.byMode.transit += fr;
          if (fw > 0) summary.personMinutes += fw * tw;
          if (fc > 0) summary.personMinutes += fc * (tc + MODE_CHOICE.parkingMinutes);
          if (ft > 0) summary.personMinutes += ft * (tc + MODE_CHOICE.taxiWaitMinutes);
          if (fr > 0 && j) {
            summary.personMinutes += fr * j.time;
            const key = (pf * pairBase + j.from) * pairBase + j.to;
            let row = transitPairs.get(key);
            if (!row) transitPairs.set(key, (row = new Float64Array(GROUP_COUNT + 1)));
            row[PURPOSE_GROUP[d.purpose]] += fr;
            if (d.purpose === P_AIR) row[GROUP_COUNT] += fr;
          }
        }
        // Hiçbir biçim yoksa yolculuk yapılamaz (kayan nokta artığı sayılmaz).
        if (d.persons - made > 1e-9 * d.persons) {
          summary.unreachable += d.persons - made;
          summary.unreachableByPurpose[d.purpose] += d.persons - made;
        }
        summary.byPurpose[d.purpose] += made;
        const cat = PURPOSE_CAT[d.purpose];
        const cars = pc / PURPOSE_OCCUPANCY[d.purpose];
        const taxis = pt / MODE_CHOICE.taxiOccupancy;
        summary.carVehicles += cars;
        summary.taxiVehicles += taxis;
        if (op && reach && cars + taxis > 0) {
          inject(op, cars + taxis, cat, reach);
          sOrigin.push(d.origin);
          sRoot.push(rootId);
          sCat.push(cat);
          sVeh.push(cars + taxis);
        }
      }
      for (const d of demand.vehicles) {
        const op = net.accessOf(d.origin);
        if (!op || !tree || op.comp !== rp!.comp) continue;
        const r = reachToRoot(g, tree, net.car, op);
        if (!(r.time < Infinity)) continue;
        if (d.cat === 3) summary.commercialVehicles += d.vehicles;
        else summary.serviceVehicles += d.vehicles;
        inject(op, d.vehicles, d.cat, r);
        sOrigin.push(d.origin);
        sRoot.push(rootId);
        sCat.push(d.cat);
        sVeh.push(d.vehicles);
      }
      if (dial) (dial as DialLoader).load();
    }
    T?.stop();
    T?.start("hat yükleri");
    // Toplu taşıma çiftleri: gidiş ve gerçek dönüş yolu (halka hatta aynı yön sürer) hat yüklerine;
    // yolculuğun aşamalarından ana tür, aktarma ve merkezlerin aktarmaları.
    const hubs = this.transit.hubs();
    const hubLoads: HubLoad[] = hubs.map(() => ({ transfers: 0, air: 0, pairs: new Float64Array(MODE_COUNT * MODE_COUNT) }));
    const stopTransfers = new Float64Array(this.transit.stopCount());
    const modeIndex = (pi: number) => ALL_LINE_MODES.indexOf(plans[pi].line.mode);
    const countTransfers = (tr: JourneyTrace, persons: number, air: number, toAirport: boolean) => {
      for (let r = 1; r < tr.rides.length; r++) {
        const at = this.transit.boardStop(tr.rides[r]);
        stopTransfers[at] += persons;
        let h = this.transit.hubIndexAt(at);
        if (h < 0) h = this.transit.hubIndexAt(this.transit.alightStop(tr.rides[r - 1]));
        if (h < 0) continue;
        hubLoads[h].transfers += persons;
        hubLoads[h].pairs[modeIndex(tr.rides[r - 1].plan) * MODE_COUNT + modeIndex(tr.rides[r].plan)] += persons;
      }
      if (air <= 0 || !tr.rides.length) return;
      // Havalimanı yolcusu: gidişte son inişin, dönüşte ilk binişin merkezinde terminal varsa uçağa aktarma.
      const ride = toAirport ? tr.rides[tr.rides.length - 1] : tr.rides[0];
      const h = this.transit.hubIndexAt(toAirport ? this.transit.alightStop(ride) : this.transit.boardStop(ride));
      if (h < 0 || !hubs[h].terminals.length) return;
      hubLoads[h].air += air;
      const m = modeIndex(ride.plan);
      hubLoads[h].pairs[toAirport ? m * MODE_COUNT + AIR_INDEX : AIR_INDEX * MODE_COUNT + m] += air;
    };
    const rideMinutes = new Float64Array(MODE_COUNT);
    for (const key of [...transitPairs.keys()].sort((a, b) => a - b)) {
      const row = transitPairs.get(key)!;
      const to = key % pairBase;
      const rest = Math.floor(key / pairBase);
      const from = rest % pairBase;
      const pf = Math.floor(rest / pairBase);
      const out = this.transit.trace(from, to, pf);
      if (!out) continue;
      const back = this.transit.journeyExists(to, from, pf) ? this.transit.trace(to, from, pf) : null;
      let persons = 0;
      for (let gi = 0; gi < GROUP_COUNT; gi += 2) {
        const p = row[gi];
        if (p <= 0) continue;
        persons += p;
        this.transit.applyTrace(loads, out, p, gi);
        if (back) this.transit.applyTrace(loads, back, p, gi + 1);
      }
      if (persons <= 0) continue;
      // Ana tür: en uzun süre binilen tür (eşitlikte `ALL_LINE_MODES` sırasında önce gelen).
      rideMinutes.fill(0);
      for (const r of out.rides) rideMinutes[modeIndex(r.plan)] += r.minutes;
      let main = -1;
      let used = 0;
      for (let m = 0; m < MODE_COUNT; m++) {
        if (rideMinutes[m] <= 0) continue;
        used++;
        if (main < 0 || rideMinutes[m] > rideMinutes[main]) main = m;
      }
      if (main < 0 && out.rides.length) main = modeIndex(out.rides[0].plan);
      if (main >= 0) summary.transitByMode[ALL_LINE_MODES[main]] = (summary.transitByMode[ALL_LINE_MODES[main]] ?? 0) + persons;
      if (used >= 2) summary.multimodal += persons;
      if (out.rides.length > 1) {
        summary.transfers += persons * (out.rides.length - 1);
        summary.transferTrips += persons;
      }
      if (back && back.rides.length > 1) summary.transfers += persons * (back.rides.length - 1);
      countTransfers(out, persons, row[GROUP_COUNT], true);
      if (back) countTransfers(back, persons, row[GROUP_COUNT], false);
    }
    // Otobüslerin yoldaki payı (gündüz; varsayılan dışı düzenler ayrıca gruplanır).
    const bus = new Float32Array(S * 2);
    const busMeters = new Float32Array(S * 2);
    const groups = new Map<string, BusGroup>();
    const custom = plans.some((p) => p.line.mode === "bus" && !isDefaultSchedule(p.line));
    for (const plan of plans) {
      if (plan.line.mode !== "bus") continue;
      const l = plan.line;
      const perHour = 60 / l.headway;
      let gr: BusGroup | undefined;
      if (custom) {
        const key = `${l.firstHour}:${l.lastHour}:${l.nightHeadway}`;
        gr = groups.get(key);
        if (!gr) {
          const z = () => new Float32Array(S * 2);
          gr = { firstHour: l.firstHour, lastHour: l.lastHour, nightHeadway: l.nightHeadway, day: z(), dayMeters: z(), night: z(), nightMeters: z() };
          groups.set(key, gr);
        }
      }
      const nightPerHour = l.nightHeadway > 0 ? 60 / l.nightHeadway : 0;
      for (const leg of plan.legs) {
        for (const rl of leg.roadLegs) {
          const i = 2 * rl.section + rl.dir;
          const meters = Math.abs(rl.to - rl.from) * TILE_METERS;
          bus[i] += perHour * LINE_VEHICLES.bus.pcu;
          busMeters[i] += perHour * meters;
          if (!gr) continue;
          gr.day[i] += perHour * LINE_VEHICLES.bus.pcu;
          gr.dayMeters[i] += perHour * meters;
          if (nightPerHour > 0) {
            gr.night[i] += nightPerHour * LINE_VEHICLES.bus.pcu;
            gr.nightMeters[i] += nightPerHour * meters;
          }
        }
      }
    }
    T?.stop();
    return {
      graphVersion: net.version,
      sections: S,
      vol,
      meters,
      bus,
      busMeters,
      busGroups: custom ? [...groups.values()] : null,
      loads: loads.length === plans.length ? loads : plans.map((p) => emptyLoad(p.order.seq.length)),
      plans,
      air: airLoad,
      summary,
      hubs,
      hubLoads,
      stopIds: Array.from({ length: stopTransfers.length }, (_, i) => this.transit.stopIdAt(i)),
      stopTransfers,
      streamOrigin: Int32Array.from(sOrigin),
      streamRoot: Int32Array.from(sRoot),
      streamCat: Uint8Array.from(sCat),
      streamVehicles: Float32Array.from(sVeh),
    };
  }

  // ───────────── Gün sonu ─────────────

  /**
   * Gün sonu: o anki durumdan atama yeniden hesaplanır (kalıcı sonuçlar yalnızca buradan
   * çıkar). Günün 24 saati için hacim ve çarpanlar bulunur; yumuşatılmış tıkanıklık
   * çarpanları ve geçmiş güncellenir. Dönüş: atama ve rotalama çarpanları değişti mi.
   */
  endOfDay(dayStart: number): { assignment: Assignment; routingChanged: boolean; day: TrafficDay } {
    const T = this.timings;
    T?.start("gün sonu trafik hesabı");
    // Aynı adımın saat başında, sonrasında hiçbir şey değişmeden hesaplandıysa o atama kullanılır.
    const now = dayStart + 24 * 60;
    const d = this.display;
    const fresh = d !== null && this.displayAt === now && !this.dirty && d.graphVersion === this.net.version && d.sections === this.net.graph.sectionCount;
    const a = fresh ? d : this.compute();
    T?.stop();
    T?.start("tıkanıklık çarpanları ve geçmiş");
    this.display = a;
    this.displayAt = now;
    this.dirty = false;
    this.urgent = false;
    this.sinceRefresh = 0;
    this.hourCache = null;
    this.version++;
    const g = this.net.graph;
    const n = a.sections * 2;
    const flowSum = new Float64Array(n);
    const weighted = new Float64Array(n);
    let vehicleKm = 0;
    let vehicleHours = 0;
    let congestedKm = 0;
    for (let h = 0; h < 24; h++) {
      const st = this.hourState(a, h);
      vehicleKm += st.vehicleKm;
      vehicleHours += st.vehicleHours;
      congestedKm += st.congestedKm;
      for (let i = 0; i < n; i++) {
        const v = st.flow[i];
        if (v <= 0) continue;
        flowSum[i] += v;
        weighted[i] += v * st.factor[i];
      }
    }
    // Yumuşatılmış çarpanlar (yalnızca var olan kesimler).
    const next = new Map<number, number>();
    const routing = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const key = g.secKey[i >> 1] * 2 + (i & 1);
      const prev = this.factors.get(key) ?? 1;
      const today = flowSum[i] > 0 ? weighted[i] / flowSum[i] : 1;
      const f = Math.round((prev + TRAFFIC.smoothing * (today - prev)) * 1e4) / 1e4;
      if (f > 1.0001) next.set(key, f);
      routing[i] = quantizeFactor(f);
    }
    this.factors.clear();
    for (const [k, v] of [...next.entries()].sort((x, y) => x[0] - y[0])) this.factors.set(k, v);
    const current = this.net.routingFactors();
    let routingChanged = false;
    for (let i = 0; i < n; i++) if (current[i] !== routing[i]) routingChanged = true;
    if (routingChanged) this.net.setRoutingFactors(routing);
    // Geçmiş.
    const s = a.summary;
    const riders: Record<string, number> = Object.fromEntries(ALL_LINE_MODES.map((m) => [m, 0]));
    let unserved = 0;
    let busRuns = 0;
    a.plans.forEach((plan, i) => {
      const day = this.transit.dayOf(plan, a.loads[i]);
      riders[plan.line.mode] += day.carried;
      if (plan.line.mode === "bus") busRuns += runsPerDay(plan.line);
      unserved += day.unserved;
    });
    if (a.air) for (const f of a.air.flights) riders.air += f.pax;
    const personTrips = s.byMode.walk + s.byMode.car + s.byMode.taxi + s.byMode.transit;
    const day: TrafficDay = {
      t: dayStart,
      walk: round1(2 * s.byMode.walk),
      car: round1(2 * s.byMode.car),
      taxi: round1(2 * s.byMode.taxi),
      transit: round1(2 * s.byMode.transit),
      vehicleTrips: round1(2 * (s.carVehicles + s.taxiVehicles + s.commercialVehicles + s.serviceVehicles)),
      busRuns: round1(busRuns),
      avgMinutes: personTrips > 0 ? round1(s.personMinutes / personTrips) : 0,
      vehicleKm: round1(vehicleKm),
      avgSpeed: vehicleHours > 0 ? round1(vehicleKm / vehicleHours) : 0,
      congested: vehicleKm > 0 ? Math.round((congestedKm / vehicleKm) * 1000) / 1000 : 0,
      busRiders: round1(riders.bus),
      ferryRiders: round1(riders.ferry),
      unserved: round1(unserved),
      tramRiders: round1(riders.tram),
      metroRiders: round1(riders.metro),
      railRiders: round1(riders.rail),
      hsrRiders: round1(riders.highSpeedRail),
      airPassengers: round1(riders.air),
      transfers: round1(s.transfers),
    };
    this.history.push(day);
    if (this.history.length > TRAFFIC.historyDays) this.history.splice(0, this.history.length - TRAFFIC.historyDays);
    T?.stop();
    return { assignment: a, routingChanged, day };
  }

  /** Kayıttan: yumuşatılmış çarpanlar ve geçmiş; rotalama çarpanları ağa uygulanır. */
  loadState(raw: Partial<TrafficSaveState> | undefined): void {
    this.factors.clear();
    this.history = [];
    for (const row of Array.isArray(raw?.factors) ? raw!.factors : []) {
      if (!Array.isArray(row)) continue;
      const [k, f] = row;
      if (Number.isInteger(k) && k >= 0 && typeof f === "number" && Number.isFinite(f) && f > 1) this.factors.set(k, Math.min(TRAFFIC.maxFactor, f));
    }
    for (const d of Array.isArray(raw?.history) ? raw!.history : []) {
      const day = readDay(d);
      if (day) this.history.push(day);
    }
    if (this.history.length > TRAFFIC.historyDays) this.history.splice(0, this.history.length - TRAFFIC.historyDays);
    this.applyRouting();
    this.display = null;
    this.displayAt = -1;
    this.hourCache = null;
    this.dirty = true;
    this.urgent = true;
  }

  /** Kayıtlı çarpanlardan rotalama çarpanlarını ağa uygular. */
  applyRouting(): void {
    const rows: [number, number][] = [];
    for (const [k, f] of [...this.factors.entries()].sort((a, b) => a[0] - b[0])) {
      const q = quantizeFactor(f);
      if (q !== 1) rows.push([k, q]);
    }
    this.net.loadRoutingState(rows);
  }

  saveState(): TrafficSaveState {
    return {
      factors: [...this.factors.entries()].sort((a, b) => a[0] - b[0]),
      history: this.history.map((d) => ({ ...d })),
    };
  }

  // ───────────── Sorgular ─────────────

  /** Bir yol karesinin kesimi ve o anki ayrıntısı (yol değilse null). */
  roadDetail(tile: number, hour: number): RoadDetail | null {
    const g = this.net.graph;
    // Düğüm karesinde bağlı ilk kesim gösterilir.
    const s = g.sectionForTile(tile);
    if (s < 0) return null;
    const a = this.assignment();
    const st = this.current(hour);
    const routing = this.net.routingFactors();
    const cap = g.secCapacity[s];
    const dirs = [0, 1].map((d) => {
      const i = 2 * s + d;
      const flow = st.flow[i];
      const factor = st.factor[i];
      const minutes = g.secTime[s] * factor;
      return {
        flow,
        ratio: cap > 0 ? flow / cap : 0,
        speed: g.secSpeed[s] / factor,
        minutes,
        delay: minutes - g.secTime[s],
        level: levelOf(cap > 0 ? flow / cap : 0),
        daily: dailyVolume(a, i),
      };
    });
    return {
      section: s,
      label: g.sectionLabel(s),
      type: g.secType[s],
      bridge: g.secBridge[s] === 1,
      length: g.secLength[s],
      capacity: cap,
      freeSpeed: g.secSpeed[s],
      dirs,
      freeMinutes: g.secTime[s],
      routing: [routing[2 * s], routing[2 * s + 1]],
    };
  }

  /** Günlük hacmi en yüksek kesimler (iki yön toplamı). */
  busiest(count: number): { section: number; label: string; daily: number; peakRatio: number }[] {
    const a = this.assignment();
    const g = this.net.graph;
    const rows: { section: number; label: string; daily: number; peakRatio: number }[] = [];
    for (let s = 0; s < a.sections; s++) {
      const daily = dailyVolume(a, 2 * s) + dailyVolume(a, 2 * s + 1);
      if (daily <= 0) continue;
      rows.push({ section: s, label: g.sectionLabel(s), daily, peakRatio: 0 });
    }
    rows.sort((x, y) => y.daily - x.daily || x.section - y.section);
    const top = rows.slice(0, count);
    for (const r of top) {
      let peak = 0;
      for (let h = 0; h < 24; h++) {
        const st = this.hourState(a, h);
        const cap = g.secCapacity[r.section];
        if (cap > 0) peak = Math.max(peak, st.flow[2 * r.section] / cap, st.flow[2 * r.section + 1] / cap);
      }
      r.peakRatio = peak;
    }
    return top;
  }

  /**
   * Görsel araç için yol: kaynak yapıdan kök yapıya (ya da `back` ise tersine) geçilen
   * kareler ve her adımın kesim-yön dizini (o anki tıkanıklığa göre hız için).
   */
  vehicleRoute(origin: number, root: number, back: boolean): { tiles: number[]; links: number[] } | null {
    const net = this.net;
    const g = net.graph;
    const op = net.accessOf(origin);
    const rp = net.accessOf(root);
    if (!op || !rp || op.comp !== rp.comp) return null;
    const tree = net.carTree(rp);
    const legs = legsToRoot(g, tree, net.car, op);
    if (!legs) return null;
    const r = describeRoute(g, op, rp, legs, net.car, net.free);
    const links: number[] = [];
    for (const leg of legs) for (let k = 0; k < Math.abs(leg.to - leg.from); k++) links.push(2 * leg.section + leg.dir);
    if (!back) return { tiles: r.tiles, links };
    return { tiles: [...r.tiles].reverse(), links: links.reverse().map((i) => i ^ 1) };
  }

  /** Ortalama yolculuk süresi ve paylar (gösterilen atamadan). */
  overview(hour: number): {
    trips: number;
    byMode: Record<ModeKey, number>;
    transitShare: number;
    avgMinutes: number;
    vehicleTrips: number;
    unreachable: number;
    noDestination: number;
    current: { vehicleKm: number; avgSpeed: number; congested: number; flow: number };
    summary: AssignmentSummary;
  } {
    const a = this.assignment();
    const s = a.summary;
    const trips = s.byMode.walk + s.byMode.car + s.byMode.taxi + s.byMode.transit;
    const st = this.current(hour);
    let flow = 0;
    for (let i = 0; i < st.flow.length; i++) flow += st.flow[i];
    return {
      trips: 2 * trips,
      byMode: { walk: 2 * s.byMode.walk, car: 2 * s.byMode.car, taxi: 2 * s.byMode.taxi, transit: 2 * s.byMode.transit },
      transitShare: trips > 0 ? s.byMode.transit / trips : 0,
      avgMinutes: trips > 0 ? s.personMinutes / trips : 0,
      vehicleTrips: 2 * (s.carVehicles + s.taxiVehicles + s.commercialVehicles + s.serviceVehicles),
      unreachable: 2 * s.unreachable,
      noDestination: 2 * s.noDestination,
      current: {
        vehicleKm: st.vehicleKm,
        avgSpeed: st.vehicleHours > 0 ? st.vehicleKm / st.vehicleHours : 0,
        congested: st.vehicleKm > 0 ? st.congestedKm / st.vehicleKm : 0,
        flow,
      },
      summary: s,
    };
  }
}

const THETA = TRAFFIC.dialTheta;

/**
 * Dial'in çok yollu yüklemesi (STOCH), tek bir köke (hedef yapı) giden araçlar için, hedefe köklü
 * en kısa yol ağacı üzerinde. Verimli bağlantı: köke kalan süreyi azaltan yön. Bağlantının
 * olabilirliği e^(θ·(T(u) − bekleme − kesim − T(v))) (en kısa yolda 1); ağırlığı olabilirlik ×
 * aşağı akım ağırlığı. Akım kaynaklardan köke doğru ağırlık oranında bölünür: en kısa yoldan d
 * dakika uzun bir yol e^(−θ·d) pay alır, eşit yollar trafiği eşit paylaşır.
 *
 * Kesimin içinden çıkan araç iki uca (kök aynı kesimdeyse doğrudan köke de) aynı kuralla
 * bölünür; uca varan araç geldiği kesime geri dönmez (`I`: düğüme kesim kesim giren akım) ve
 * kökün önünden geçip geri dönmez. `F`, `I` ve `W` paylaşılan çalışma dizileridir; `load()`
 * kullandığı `F` ve `I` girdilerini sıfırlar.
 */
/** Bir köke ait Dial yükleme ağırlıkları: ağaç ve süre modeliyle belirlenir, önbelleklenir. */
interface DialWeights {
  /** Düğüm ağırlığı: düğümden köke verimli yolların toplam olabilirliği. */
  W: Float64Array;
  /** Komşuluk girişi başına bağlantı ağırlığı (verimli değilse 0). */
  L: Float64Array;
  /** Kök kesimine A ucundan ve B ucundan doğrudan girişin olabilirliği. */
  rA: number;
  rB: number;
}

/**
 * Dial (STOCH) ağırlıkları, kökten dışa (süre artan sırada): düğümden köke giden her verimli
 * bağlantının olabilirliği × bağlantının ucundaki düğümün ağırlığı. Yalnızca ağaca ve süre
 * modeline bağlıdır; önbellekten gelse de yeniden hesaplansa da aynı sayılar çıkar.
 */
function dialWeights(g: RoadGraph, cost: CostModel, tree: Tree): DialWeights {
  const root = tree.root;
  const time = tree.time;
  const rootSec = root.node >= 0 ? -1 : root.section;
  const W = new Float64Array(g.nodeCount);
  const L = new Float64Array(g.adjSec.length);
  let rA = 0;
  let rB = 0;
  if (rootSec >= 0) {
    const a = g.secA[rootSec];
    const b = g.secB[rootSec];
    const last = g.chainLength(rootSec) - 1;
    if (time[a] < Infinity) rA = Math.exp(Math.min(0, THETA * (time[a] - cost.delay(a) - cost.partial(rootSec, 0, 0, root.pos))));
    if (time[b] < Infinity) rB = Math.exp(Math.min(0, THETA * (time[b] - cost.delay(b) - cost.partial(rootSec, 1, last, root.pos))));
  }
  const order = tree.order;
  for (let k = 0; k < order.length; k++) {
    const u = order[k];
    if (root.node === u) {
      W[u] = 1;
      continue;
    }
    let w = 0;
    if (rootSec >= 0) {
      if (g.secA[rootSec] === u) w += rA;
      if (g.secB[rootSec] === u) w += rB;
    }
    const tu = time[u];
    const du = cost.delay(u);
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
      const s = g.adjSec[e];
      if (s === rootSec) continue;
      const dir = g.adjDir[e] as 0 | 1;
      const v = dir === 0 ? g.secB[s] : g.secA[s];
      if (!(time[v] < tu)) continue;
      const c = cost.edge(s, dir);
      if (c === Infinity) continue;
      const l = Math.exp(Math.min(0, THETA * (tu - du - c - time[v]))) * W[v];
      L[e] = l;
      w += l;
    }
    W[u] = w;
  }
  return { W, L, rA, rB };
}

class DialLoader {
  private readonly rootSec: number;
  private readonly rootLast: number;
  private readonly W: Float64Array;
  private readonly L: Float64Array;
  private readonly lw = new Float64Array(4);

  constructor(
    private readonly g: RoadGraph,
    private readonly cost: CostModel,
    private readonly tree: Tree,
    private readonly root: AccessPoint,
    private readonly weights: DialWeights,
    private readonly F: Float64Array,
    private readonly I: Float64Array,
    /** Akım almış düğümler (F ya da I'si sıfırdan büyük); yükleme yalnızca bunları işler. */
    private readonly touched: Uint8Array,
    private readonly vol: Float32Array[],
    private readonly meters: Float32Array[],
  ) {
    this.rootSec = root.node >= 0 ? -1 : root.section;
    this.rootLast = this.rootSec >= 0 ? g.chainLength(this.rootSec) - 1 : 0;
    this.W = weights.W;
    this.L = weights.L;
  }

  /** u'dan kök kesimine `end` ucundan (0: A, 1: B) doğrudan girişin olabilirliği (u o uç değilse 0). */
  private rootLink(u: number, end: 0 | 1): number {
    const s = this.rootSec;
    if (s < 0) return 0;
    if (end === 0) return this.g.secA[s] === u ? this.weights.rA : 0;
    return this.g.secB[s] === u ? this.weights.rB : 0;
  }

  /** Komşuluk girişi e boyunca bağlantının ağırlığı (verimli değilse 0). */
  private link(e: number): number {
    return this.L[e];
  }

  /** u'nun ağırlığı, s kesimine (ve kök kesimiyse köke) geri dönüş hariç. */
  private without(u: number, s: number): number {
    if (this.root.node === u) return 1;
    const g = this.g;
    let w = this.W[u];
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) if (g.adjSec[e] === s) w -= this.link(e);
    if (s === this.rootSec) w -= this.rootLink(u, 0) + this.rootLink(u, 1);
    return w > 1e-12 ? w : 0;
  }

  private put(cat: number, i: number, x: number, tiles: number): void {
    this.vol[cat][i] += x;
    this.meters[cat][i] += x * tiles * TILE_METERS;
  }

  /** Kesimin ucuna varan akım: o kesimden giriş olarak (geri dönmesin diye). */
  private enter(u: number, s: number, x: number, cat: number): void {
    const g = this.g;
    this.touched[u] = 1;
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
      if (g.adjSec[e] === s) {
        this.I[e * CATS + cat] += x;
        return;
      }
    }
    this.F[u * CATS + cat] += x;
  }

  /** Bir kaynaktan `veh` araç (en iyi başlangıç `best`). */
  inject(from: AccessPoint, veh: number, cat: number, best: { time: number; node: number; dir: 0 | 1 }): void {
    if (from.node >= 0) {
      this.F[from.node * CATS + cat] += veh;
      this.touched[from.node] = 1;
      return;
    }
    const g = this.g;
    const cost = this.cost;
    const time = this.tree.time;
    const root = this.root;
    const s = from.section;
    const lastPos = g.chainLength(s) - 1;
    const onRoot = s === this.rootSec;
    const T = best.time;
    let wD = 0;
    let dD: 0 | 1 = 0;
    if (onRoot) {
      dD = root.pos >= from.pos ? 0 : 1;
      wD = Math.exp(Math.min(0, THETA * (T - cost.partial(s, dD, from.pos, root.pos))));
    }
    const a = g.secA[s];
    const b = g.secB[s];
    let wA = 0;
    let wB = 0;
    if (!(onRoot && root.pos <= from.pos) && time[a] < T) wA = Math.exp(Math.min(0, THETA * (T - cost.partial(s, 1, from.pos, 0) - time[a]))) * this.without(a, s);
    if (!(onRoot && root.pos >= from.pos) && time[b] < T) wB = Math.exp(Math.min(0, THETA * (T - cost.partial(s, 0, from.pos, lastPos) - time[b]))) * this.without(b, s);
    const total = wD + wA + wB;
    if (!(total > 0)) {
      // Olağan dışı (yalnızca geri dönüşlü yol): en iyi başlangıç aynen kullanılır.
      if (best.node < 0) this.put(cat, 2 * s + best.dir, veh, Math.abs(root.pos - from.pos));
      else {
        this.put(cat, 2 * s + best.dir, veh, best.dir === 0 ? lastPos - from.pos : from.pos);
        this.F[best.node * CATS + cat] += veh;
        this.touched[best.node] = 1;
      }
      return;
    }
    if (wD > 0) this.put(cat, 2 * s + dD, (veh * wD) / total, Math.abs(root.pos - from.pos));
    if (wA > 0) {
      const x = (veh * wA) / total;
      this.put(cat, 2 * s + 1, x, from.pos);
      this.enter(a, s, x, cat);
    }
    if (wB > 0) {
      const x = (veh * wB) / total;
      this.put(cat, 2 * s, x, lastPos - from.pos);
      this.enter(b, s, x, cat);
    }
  }

  /** Yükleme: dıştan köke (süre azalan sırada). */
  load(): void {
    const g = this.g;
    const F = this.F;
    const I = this.I;
    const lw = this.lw;
    const root = this.root;
    const rootSec = this.rootSec;
    const order = this.tree.order;
    const touched = this.touched;
    for (let k = order.length - 1; k >= 0; k--) {
      const u = order[k];
      if (!touched[u]) continue;
      touched[u] = 0;
      const fu = u * CATS;
      const e0 = g.adjStart[u];
      const e1 = g.adjStart[u + 1];
      if (root.node !== u && this.W[u] > 0) {
        for (let e = e0; e < e1; e++) lw[e - e0] = this.link(e);
        const r0 = this.rootLink(u, 0);
        const r1 = this.rootLink(u, 1);
        let all = r0 + r1;
        for (let j = 0; j < e1 - e0; j++) all += lw[j];
        // Bölünecek akım: `base` −1 ise düğüme gelen (F), değilse o girişten giren (I).
        const amountAt = (base: number, c: number) => (base < 0 ? F[fu + c] : I[base + c]);
        const send = (base: number, total: number, skipSec: number) => {
          if (!(skipSec >= 0 && skipSec === rootSec)) {
            for (let c = 0; c < CATS; c++) {
              const x = amountAt(base, c);
              if (!(x > 0)) continue;
              if (r0 > 0) this.put(c, 2 * rootSec, (x * r0) / total, root.pos);
              if (r1 > 0) this.put(c, 2 * rootSec + 1, (x * r1) / total, this.rootLast - root.pos);
            }
          }
          for (let e = e0; e < e1; e++) {
            const w = lw[e - e0];
            const s = g.adjSec[e];
            if (!(w > 0) || s === skipSec) continue;
            const dir = g.adjDir[e] as 0 | 1;
            const v = dir === 0 ? g.secB[s] : g.secA[s];
            const i = 2 * s + dir;
            const len = g.secLength[s];
            const fv = v * CATS;
            for (let c = 0; c < CATS; c++) {
              const x = (amountAt(base, c) * w) / total;
              if (!(x > 0)) continue;
              this.vol[c][i] += x;
              this.meters[c][i] += x * len;
              F[fv + c] += x;
              touched[v] = 1;
            }
          }
        };
        send(-1, all, -1);
        for (let e = e0; e < e1; e++) {
          const ie = e * CATS;
          let has = false;
          for (let c = 0; c < CATS; c++) if (I[ie + c] > 0) has = true;
          if (!has) continue;
          const s = g.adjSec[e];
          let total = all;
          for (let j = e0; j < e1; j++) if (g.adjSec[j] === s) total -= lw[j - e0];
          if (s === rootSec) total -= r0 + r1;
          // Geldiği kesimden başka yol yoksa (çıkmaz) geldiği yönde devam eder.
          if (total > 1e-12) send(ie, total, s);
          else send(ie, all, -1);
        }
      }
      for (let c = 0; c < CATS; c++) F[fu + c] = 0;
      for (let e = e0; e < e1; e++) for (let c = 0; c < CATS; c++) I[e * CATS + c] = 0;
    }
  }
}

/**
 * Bir kesimin bir yönünde günde geçen araç (otobüs hariç): o yöndeki gidişler ve ters yöndeki
 * yolculukların dönüşleri.
 */
function dailyVolume(a: Assignment, i: number): number {
  let v = 0;
  for (let c = 0; c < CATS; c++) v += a.vol[c][i] + a.vol[c][i ^ 1];
  return v;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function readDay(v: unknown): TrafficDay | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, x) : 0);
  if (typeof o.t !== "number" || !Number.isFinite(o.t)) return null;
  return {
    t: o.t,
    walk: n(o.walk),
    car: n(o.car),
    taxi: n(o.taxi),
    transit: n(o.transit),
    vehicleTrips: n(o.vehicleTrips),
    busRuns: n(o.busRuns),
    avgMinutes: n(o.avgMinutes),
    vehicleKm: n(o.vehicleKm),
    avgSpeed: n(o.avgSpeed),
    congested: Math.min(1, n(o.congested)),
    busRiders: n(o.busRiders),
    ferryRiders: n(o.ferryRiders),
    unserved: n(o.unserved),
    // Aşama 4 alanları: eski kayıtta yoksa yok kalır (grafikte boşluk; sıfır diye yazılmaz).
    ...Object.fromEntries((["tramRiders", "metroRiders", "railRiders", "hsrRiders", "airPassengers", "transfers"] as const).filter((k) => typeof o[k] === "number").map((k) => [k, n(o[k])])),
  };
}
