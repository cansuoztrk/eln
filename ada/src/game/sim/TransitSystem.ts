import { isAircraftId } from "../catalog/air";
import { ALL_LINE_MODES, isRailMode, LINE_VEHICLES, type LineModeId } from "../catalog/transport";
import { MinHeap } from "../core/heap";
import { sortByKeyThenId } from "../core/sort";
import { reachFrom, stopWalkMinutes, type ReachEntry } from "../transport/accessibility";
import {
  DEFAULT_SCHEDULE,
  forwardLegCount,
  isStopFor,
  lineDailyCost,
  lineEnergyCost,
  lineNightHeadway,
  normalizeHeadway,
  normalizeServiceHours,
  normalizeVehicles,
  planHeadwayAt,
  planLine,
  type LinePlan,
  type ScheduledPlan,
  type TransitLine,
} from "../transport/lines";
import { SeaGrid } from "../transport/sea";
import { entranceLinks, entranceOf, stationCapacityOf, transferMinutesAt } from "../transport/stations";
import type { TransportNetwork } from "../transport/TransportNetwork";
import type { Building } from "../world/world";
import { MODE_CHOICE, PROFILES, TRAFFIC, TRANSIT, TRANSPORT, TRAVELERS } from "./balance";
import type { CityState } from "./CityState";
import { emptyDaily, type TransitDaily } from "./EconomySystem";
import { ENERGY_KEY, FARE_KEY, OPERATING_KEY } from "./state";
import type { TransitAccess } from "./EmploymentSystem";

/**
 * Yolculuk profil grupları. Hat yükleri (ve yol trafiği) günlük toplamlardan bu grupların
 * saatlik dağılımlarıyla saatlere bölünür; dönüş yolculuğu ayrı bir gruptur.
 */
export const GROUPS = ["commuteOut", "commuteBack", "schoolOut", "schoolBack", "otherOut", "otherBack"] as const;
export type GroupName = (typeof GROUPS)[number];
export const GROUP_COUNT = GROUPS.length;

const shareCache = new Map<string, Float64Array>();

/** Bir profilin saatlik payları (toplamı 1). */
export function profileShares(name: keyof typeof PROFILES): Float64Array {
  let hit = shareCache.get(name);
  if (!hit) {
    const raw = PROFILES[name];
    const sum = raw.reduce((a, b) => a + b, 0);
    hit = Float64Array.from(raw, (v) => (sum > 0 ? v / sum : 1 / 24));
    shareCache.set(name, hit);
  }
  return hit;
}

/** Varsayılan sefer saatleri içinde mi (hat başına saatler: `headwayAt`). */
export function inService(hour: number): boolean {
  return hour >= TRANSIT.serviceStartHour && hour < TRANSIT.serviceEndHour;
}

/** Bir hattın günlük yolcu yükü: grup × bacak (`g * L + k`). */
export interface LineLoad {
  /** Bacak k'yi süren yolcu. */
  ride: Float64Array;
  /** Servis sırasındaki k. durakta binen. */
  board: Float64Array;
  /** k. durakta inen. */
  alight: Float64Array;
}

export function emptyLoad(L: number): LineLoad {
  return { ride: new Float64Array(GROUP_COUNT * L), board: new Float64Array(GROUP_COUNT * L), alight: new Float64Array(GROUP_COUNT * L) };
}

/** Bir hattın bir günü (gün sonunda hesaplanır, kayda yazılır). */
export interface LineDay {
  /** Binmek isteyen yolcu (biniş). */
  riders: number;
  /** Taşınan (kapasite ve sefer saatleri içinde). */
  carried: number;
  /** Kapasite ya da sefer saati dışı yüzünden binemeyen. */
  unserved: number;
  revenue: number;
  /** İşletme gideri (raylı hatta çekiş elektriği dahil). */
  cost: number;
  /** En yoğun saatte en yoğun bacakta yük / kapasite. */
  peak: number;
  /** Raylı hat: giderin çekiş elektriği payı (₺; diğer hatlarda yok). */
  energy?: number;
}

/** Bir saatlik hat yükü değerlendirmesi. */
export interface HourLoad {
  boardings: number;
  carried: number;
  unserved: number;
  /** Saatlik kapasite (sefer saati dışında 0). */
  capacity: number;
  /** Bacak başına yük (yolcu/sa). */
  legLoad: Float64Array;
}

/**
 * Öncül kodu (durak → durak yolculuğun son adımı): −1 yol yok; −(w + 2) w durağından yürüyerek
 * aktarma; ≥ 0 bir hattan iniş: `platform × LINK_STEPS + bacak sayısı` (binilen platform, inilen
 * platformdan bacak sayısı kadar geridedir). Bir hatta en çok 2 × `TRANSIT.maxStops` platform vardır.
 */
const LINK_STEPS = 4096;

/** Duraklar ağı: yürüme alanları, durak→durak en iyi yolculuklar (profil başına) ve aktarma merkezleri (önbellek). */
interface StopNet {
  stops: number[];
  index: Map<number, number>;
  /** Yapı → yürüme mesafesindeki duraklar (süreye göre). */
  near: Map<number, { stop: number; time: number }[]>;
  /** Durak → yürüme mesafesindeki yapılar (kimlik sırasıyla). */
  around: ReachEntry[][];
  plans: LinePlan[];
  platBase: number[];
  S: number;
  N: number;
  /**
   * Profil başına (`TRAVELERS.profiles` sırasıyla) genelleştirilmiş maliyet (dk; profilin ağırlıklarıyla
   * bekleme, biniş cezası, bilet, kalabalık, konfor, güvenilirlik ve aktarma dahil), S × S.
   */
  cost: Float32Array[];
  /** Profil başına seçilen yolun gerçek süresi (dk; bekleme + yolculuk + aktarma yürüyüşü). */
  time: Float32Array[];
  /** Profil başına öncül kodu (bkz. `LINK_STEPS`). */
  link: Int32Array[];
  /** Profillerin seçtiği yolların en kısası (dk): iş eşleştirmesi ve erişim bunu kullanır. */
  reach: Float32Array;
  /** Platform → (hat dizini, servis sırası konumu), platformun durağı ve sonraki bacağın sürüş süresi (dk). */
  platPlan: Int32Array;
  platPos: Int32Array;
  platStop: Int32Array;
  rideOf: Float64Array;
  /** Hat başına bekleme (aralığın yarısı, dk), durakta hat değiştirme süresi (dk) ve yürüyerek aktarma komşuları (CSR). */
  waits: number[];
  xfer: number[];
  wStart: Int32Array;
  wNode: Int32Array;
  wTime: Float64Array;
  /** Aktarma merkezleri ve durak → merkez dizini (merkezde değilse −1). */
  hubs: TransferHub[];
  hubOf: Int32Array;
}

export interface Journey {
  /** Genelleştirilmiş maliyet (dk): kapıdan kapıya, profilin ağırlıklarıyla. */
  cost: number;
  /** Gerçek süre (dk): yürüme + bekleme + yolculuk + aktarma. */
  time: number;
  /** Biniş ve iniş durakları (durak ağı dizinleri). */
  from: number;
  to: number;
}

/** Bir yolculuğun bir hat binişi: hat (yük dizisi sırası), biniş ve iniş konumu (servis sırası), bacak sayısı ve süre. */
export interface JourneyRide {
  plan: number;
  board: number;
  alight: number;
  legs: number;
  /** Sürüş süresi (dk; duraklarda bekleme dahil, durakta bekleme hariç). */
  minutes: number;
}

/** Durak → durak yolculuğun aşamaları (ileri sırayla) ve süresinin parçaları (dk). */
export interface JourneyTrace {
  rides: JourneyRide[];
  /** Duraklar arası yürüyerek aktarma sayısı ve süresi. */
  walks: number;
  walkMinutes: number;
  /** Duraklarda bekleme (her binişte aralığın yarısı), istasyonda hat değiştirme ve sürüş süreleri. */
  waitMinutes: number;
  changeMinutes: number;
  rideMinutes: number;
}

/**
 * Aktarma merkezi: yürüyerek aktarma yapılabilen (≤ `TRANSIT.transferWalkMinutes`, yaya ağından)
 * duraklar kümesi. Kümenin çekirdeği otobüs dışı hatların durakları (tramvay, metro, tren, feribot)
 * ve havalimanı terminalleridir; ortak hattı olmayan çekirdekler birleşir (aynı hattın komşu durakları
 * birleşmez), otobüs durakları en yakın çekirdeğe bağlanır. En az iki tür (havalimanı dahil) ya da
 * otobüs dışı en az iki hat buluşuyorsa merkezdir. Aynı yerde olmak yetmez: girişler ve yaya yolu
 * yürüme alanından gelir (girişi olmayan metro istasyonu sokağa bağlı değildir).
 */
export interface TransferHub {
  /** Kimlik: merkezdeki en küçük istasyon ya da terminal kimliği. */
  id: number;
  /** Adı veren yapı: en hızlı türün istasyonu (yoksa terminal). */
  anchor: number;
  /** Merkezdeki duraklar ve istasyonlar (kimlik sırasıyla). */
  stops: number[];
  /** Yürüyerek aktarma mesafesindeki havalimanı terminalleri (kimlik sırasıyla). */
  terminals: number[];
  /** Uğrayan hatlar (kimlik sırasıyla). */
  lines: number[];
  /** Türler (`ALL_LINE_MODES` sırasıyla; terminal varsa "air"). */
  modes: LineModeId[];
}

/** Bir istasyonun bir günü (gün sonunda hesaplanır, kayda yazılır). */
export interface StationDay {
  /** Günlük biniş + iniş (bütün hatlar). */
  flow: number;
  /** En yoğun saatteki biniş + iniş ve o saat. */
  peak: number;
  hour: number;
  /** En yoğun saatin istasyon kapasitesine oranı (1'in üstü kalabalık). */
  ratio: number;
}

export interface TransitSaveState {
  lines: TransitLine[];
  nextLineId: number;
  fares: Record<LineModeId, number>;
  /** Hat kimliği → kalabalık cezası (dk). */
  crowding: [number, number][];
  /** Hat kimliği → son günün değerleri. */
  lastDay: [number, LineDay][];
  /** Aşama 4: istasyon kimliği → kalabalık cezası (dk; biniş). Eski kayıtlarda yok. */
  stationCrowding?: [number, number][];
  /** Aşama 4: istasyon kimliği → son günün değerleri. */
  stationDay?: [number, StationDay][];
}

/**
 * Toplu taşıma: otobüs ve feribot hatları. Oyuncunun tanımladığı hatlar (kayda yazılır)
 * o anki dünyada çözülür (`planLine`); geçerli hatların duraklarından bir yolculuk ağı kurulur:
 * durakta bekleme (sefer aralığının yarısı), biniş, bacak bacak yolculuk, inme ve yürüyerek
 * aktarma. Kapıdan kapıya süre = eve en yakın duraklardan birine yürüme + ağdaki en iyi
 * yolculuk + hedefe yürüme. İş eşleştirmesi (`TransitAccess`) ve ulaşım biçimi seçimi bu
 * süreleri kullanır. Feribot acil hizmet erişimine hiçbir zaman sayılmaz.
 *
 * Gelir ve gider gün sonunda o günün yolcularından hesaplanır: kapasite (araç × sefer) ve
 * sefer saatleri aşılmaz, binemeyen yolcu ayrı sayılır.
 */
export class TransitSystem implements TransitAccess {
  lines: TransitLine[] = [];
  nextLineId = 1;
  fares: Record<LineModeId, number> = { ...TRANSIT.defaultFare };
  /** Hat kimliği → kalabalık cezası (dk), günlük yumuşatılmış. */
  readonly crowding = new Map<number, number>();
  /** Hat kimliği → son tamamlanan günün değerleri. */
  readonly lastDay = new Map<number, LineDay>();
  /** İstasyon kimliği → kalabalık cezası (dk), günlük yumuşatılmış; istasyonda binen herkese eklenir. */
  readonly stationCrowding = new Map<number, number>();
  /** İstasyon kimliği → son tamamlanan günün yükü. */
  readonly stationDay = new Map<number, StationDay>();
  /**
   * Son gün sonunda kapasitesini aşan ve önceki gün aşmamış istasyonlar (kimlik sırasıyla). Uyarı için;
   * kayda girmez (bir sonraki gün sonunda yeniden hesaplanır).
   */
  crowdedToday: number[] = [];
  /** Hatlar ya da sonuçları her değiştiğinde artar (arayüz). */
  version = 0;

  private planCache: Map<number, LinePlan> | null = null;
  /** Yalnızca otobüs çözümleri eskidi (rotalama çarpanları değişti); diğer hatların çözümü geçerli. */
  private busStale = false;
  private seaCache: SeaGrid | null = null;
  private stopCache: StopNet | null = null;
  private readonly homeLists = new Map<number, { ids: Int32Array; times: Float32Array }>();
  /** Durak kimliği → yürüme alanı. Dünya değişene kadar geçerli (tıkanıklık ve kalabalık etkilemez). */
  private readonly walkCache = new Map<number, ReachEntry[]>();
  private readonly heap = new MinHeap(256);
  /** `reachList` çalışma alanı: durağa varış, yapı kimliğine göre en kısa süre (çağrılar arasında hep
   *  Infinity), dokunulan kimlikler ve sıralama tamponları. Yalnızca hız için; sonuç bunlara bağlı değil. */
  private startBuf = new Float64Array(0);
  private bestBuf = new Float64Array(0);
  private seenBuf = new Int32Array(0);
  private keyBuf = new Float64Array(0);
  private idBuf = new Int32Array(0);
  private tmpKeyBuf = new Float64Array(0);
  private tmpIdBuf = new Int32Array(0);

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
  ) {}

  // ───────────── Önbellekler ─────────────

  /** Hatların çözümü değişmiş olabilir (yol, yapı, hat, ücret…). `sea`: deniz ızgarası da. */
  invalidate(sea = false): void {
    this.planCache = null;
    this.busStale = false;
    this.stopCache = null;
    this.homeLists.clear();
    this.walkCache.clear();
    if (sea) this.seaCache = null;
    this.version++;
  }

  /**
   * Yalnızca yolcuların maliyeti değişti (gün sonunda hat ve istasyon kalabalığı): hatların çözümü ve
   * durakların yürüme alanı aynı kalır; durak ağı ve konutların erişim listeleri yeniden kurulur.
   */
  invalidateCosts(): void {
    this.stopCache = null;
    this.homeLists.clear();
    this.version++;
  }

  /**
   * Yalnızca rotalama çarpanları (dünün tıkanıklığı) değişti: otomobil süresine bağlı olan otobüs
   * hatlarının çözümü yeniden kurulur; raylı, feribot ve uçuş hatlarının çözümü (yol süresine bağlı
   * değil) ve yürüme alanları (yürüme süresi tıkanıklıktan bağımsız) aynı kalır.
   */
  invalidateRouting(): void {
    if (this.planCache) this.busStale = true;
    this.invalidateCosts();
  }

  get sea(): SeaGrid {
    if (!this.seaCache) this.seaCache = new SeaGrid(this.city.world, LINE_VEHICLES.ferry.airDraft);
    return this.seaCache;
  }

  private isActive = (id: number): boolean => !!this.city.sims.get(id)?.active;

  /** Hatların o anki çözümleri (kimlik sırasıyla; raylı hatlar depo yerini bu sırayla paylaşır). */
  plans(): Map<number, LinePlan> {
    if (this.planCache && !this.busStale) return this.planCache;
    // Rotalama değişiminden sonra otobüs dışındaki çözümler aynen kullanılır: depo ve park yeri
    // paylaşımı yalnızca raylı ve uçuş hatları arasındadır, otobüs çözümü onları okumaz.
    const keep = this.busStale ? this.planCache : null;
    const out = new Map<number, LinePlan>();
    const ctx = { world: this.city.world, net: this.net, sea: () => this.sea, isActive: this.isActive, depotUse: new Map<string, number>(), standUse: new Map<number, number>() };
    for (const line of [...this.lines].sort((a, b) => a.id - b.id)) {
      const kept = keep && line.mode !== "bus" ? keep.get(line.id) : undefined;
      out.set(line.id, kept ?? planLine(line, ctx));
    }
    this.planCache = out;
    this.busStale = false;
    return out;
  }

  /**
   * Kaydedilmemiş bir hat taslağının çözümü (önizleme). Depo yerinden önce mevcut hatların
   * (düzenlenen hat hariç) kullandığı düşülür.
   */
  planDraft(line: TransitLine): LinePlan {
    const depotUse = new Map<string, number>();
    const ctx = { world: this.city.world, net: this.net, sea: () => this.sea, isActive: this.isActive, depotUse, standUse: new Map<number, number>() };
    for (const l of [...this.lines].sort((a, b) => a.id - b.id)) if (l.id !== line.id) planLine(l, ctx);
    return planLine(line, ctx);
  }

  planOf(id: number): LinePlan | null {
    return this.plans().get(id) ?? null;
  }

  /** İstasyona bağlı çalışan metro girişleri (kimlik sırasıyla; durak ağının kullandığıyla aynı). */
  entrancesOf(stationId: number): Building[] {
    return entranceLinks(this.city.world, this.isActive).get(stationId) ?? [];
  }

  lineOf(id: number): TransitLine | null {
    return this.lines.find((l) => l.id === id) ?? null;
  }

  /** Bir durağın yürüme alanı (dk). */
  walkLimitOf(b: Building): number {
    return stopWalkMinutes(this.city.profileOf(b).stopRadius);
  }

  // ───────────── Durak ağı ─────────────

  private stopNet(): StopNet {
    if (this.stopCache) return this.stopCache;
    const world = this.city.world;
    // Uçuş hatları şehir içi yolculuk ağına girmez: yolcuları ve seferleri `AirSystem` hesaplar.
    const plans = [...this.plans().values()].filter((p) => p.ok && p.line.mode !== "air");
    const stopSet = new Set<number>();
    for (const p of plans) for (const id of p.order.seq) stopSet.add(id);
    const stops = [...stopSet].sort((a, b) => a - b);
    const index = new Map(stops.map((id, i) => [id, i]));
    const S = stops.length;
    // Yürüme alanları (istasyonda bağlı metro girişleri dahil).
    const around: ReachEntry[][] = [];
    const near = new Map<number, { stop: number; time: number }[]>();
    let links: Map<number, Building[]> | null = null;
    stops.forEach((id, i) => {
      const b = world.buildings.get(id)!;
      let entries = this.walkCache.get(id);
      if (!entries) {
        links ??= entranceLinks(world, this.isActive);
        this.walkCache.set(id, (entries = this.walkArea(b, links.get(id) ?? null)));
      }
      around.push(entries);
      for (const e of entries) {
        let list = near.get(e.id);
        if (!list) near.set(e.id, (list = []));
        list.push({ stop: i, time: e.time });
      }
    });
    for (const list of near.values()) list.sort((a, b) => a.time - b.time || a.stop - b.stop);
    // Platformlar.
    const platBase: number[] = [];
    let P = 0;
    for (const p of plans) {
      platBase.push(P);
      P += p.order.seq.length;
    }
    const N = S + P;
    const platPlan = new Int32Array(P);
    const platPos = new Int32Array(P);
    plans.forEach((p, pi) => {
      for (let k = 0; k < p.order.seq.length; k++) {
        platPlan[platBase[pi] + k] = pi;
        platPos[platBase[pi] + k] = k;
      }
    });
    // Duraktaki biniş noktaları ve yürüyerek aktarma komşuları.
    const boardAt: number[][] = Array.from({ length: S }, () => []);
    plans.forEach((p, pi) => p.order.seq.forEach((id, k) => boardAt[index.get(id)!].push(S + platBase[pi] + k)));
    const walkTo: { to: number; time: number }[][] = Array.from({ length: S }, () => []);
    around.forEach((entries, i) => {
      for (const e of entries) {
        const j = index.get(e.id);
        if (j !== undefined && j !== i && e.time <= TRANSIT.transferWalkMinutes) walkTo[i].push({ to: j, time: e.time });
      }
    });
    // İstasyonda hat değiştirme süresi (peronlar arası) ve istasyon kalabalığı; otobüs durağında 0.
    const xfer = stops.map((id) => transferMinutesAt(world.buildings.get(id)));
    const crowdAt = stops.map((id) => this.stationCrowding.get(id) ?? 0);
    const platStop = new Int32Array(P);
    const rideOf = new Float64Array(P);
    plans.forEach((p, pi) => {
      const dwell = LINE_VEHICLES[p.line.mode].dwellMinutes;
      for (let k = 0; k < p.order.seq.length; k++) {
        platStop[platBase[pi] + k] = index.get(p.order.seq[k])!;
        rideOf[platBase[pi] + k] = p.legs[k].minutes + dwell;
      }
    });
    const waits = plans.map((p) => p.headway / 2);
    const fares = plans.map((p) => this.fares[p.line.mode]);
    const lineCrowd = plans.map((p) => this.crowding.get(p.line.id) ?? 0);

    // Komşuluk dizileri (CSR): duraktaki biniş platformları, yürüyerek aktarma komşuları, platformun sonraki platformu.
    const bStart = new Int32Array(S + 1);
    for (let i = 0; i < S; i++) bStart[i + 1] = bStart[i] + boardAt[i].length;
    const bNode = new Int32Array(bStart[S]);
    for (let i = 0; i < S; i++) bNode.set(boardAt[i], bStart[i]);
    const wStart = new Int32Array(S + 1);
    for (let i = 0; i < S; i++) wStart[i + 1] = wStart[i] + walkTo[i].length;
    const wNode = new Int32Array(wStart[S]);
    const wTime = new Float64Array(wStart[S]);
    for (let i = 0; i < S; i++) {
      walkTo[i].forEach((w, k) => {
        wNode[wStart[i] + k] = w.to;
        wTime[wStart[i] + k] = w.time;
      });
    }
    const nextOf = new Int32Array(P);
    for (let p = 0; p < P; p++) {
      const pi = platPlan[p];
      nextOf[p] = S + platBase[pi] + ((platPos[p] + 1) % plans[pi].order.seq.length);
    }
    const bWait = Float64Array.from(bNode, (v) => waits[platPlan[v - S]]);

    // Profil başına durak → durak en iyi yolculuklar: her profil kendi ağırlıklarıyla seçer.
    // Dijkstra yalnızca duraklarda yürür; binişte hat boyunca platform etiketleri iyileştikçe taranır
    // (sürüş maliyeti negatif olmadığından, iyileşmeyen platformdan sonrası da iyileşmez). Platform
    // etiketi, durağın etiketi gibi, en iyi yolun maliyetidir; inilen durak yığına girer.
    const PK = TRAVELERS.profiles.length;
    const cost: Float32Array[] = [];
    const time: Float32Array[] = [];
    const link: Int32Array[] = [];
    const reach = new Float32Array(S * S).fill(Infinity);
    const dist = new Float64Array(S);
    const tim = new Float64Array(S);
    const done = new Uint8Array(S);
    const pr = new Int32Array(S);
    const pdist = new Float64Array(P);
    const pboard = new Int32Array(P);
    const heap = this.heap;
    const limit = MODE_CHOICE.maxTransitMinutes;
    const out = { key: 0 };
    for (let pf = 0; pf < PK; pf++) {
      const tp = TRAVELERS.profiles[pf];
      // Biniş: bekleme (aralığın yarısı) × bekleme ağırlığı + biniş cezası + bilet ÷ zaman değeri + hat kalabalığı.
      const board = plans.map((_, i) => tp.wait * waits[i] + MODE_CHOICE.boardingPenalty + fares[i] / tp.valueOfTime + tp.crowd * lineCrowd[i]);
      const bCost = Float64Array.from(bNode, (v) => board[platPlan[v - S]]);
      // Sürüş: dakika × (konfor + güvenilirlik payı), profilin ağırlıklarıyla.
      const perceive = plans.map((p) => 1 + (MODE_CHOICE.rideComfort[p.line.mode] - 1) * tp.comfort + MODE_CHOICE.rideReliability[p.line.mode] * tp.reliability);
      const rCost = new Float64Array(P);
      for (let p = 0; p < P; p++) rCost[p] = rideOf[p] * perceive[platPlan[p]];
      const transferCost = tp.transfer * MODE_CHOICE.transferPenalty;
      const wCost = Float64Array.from(wTime, (t) => tp.walk * t + transferCost);
      const xferCost = Float64Array.from(xfer, (x) => transferCost + tp.walk * x);
      const crowdCost = Float64Array.from(crowdAt, (c) => tp.crowd * c);
      const cP = new Float32Array(S * S).fill(Infinity);
      const tP = new Float32Array(S * S).fill(Infinity);
      const lP = new Int32Array(S * S).fill(-1);
      for (let s0 = 0; s0 < S; s0++) {
        dist.fill(Infinity);
        done.fill(0);
        pr.fill(-1);
        pdist.fill(Infinity);
        heap.clear();
        dist[s0] = 0;
        tim[s0] = 0;
        heap.push(0, s0, s0);
        while (heap.size) {
          const u = heap.pop(out);
          if (done[u] || out.key > dist[u]) continue;
          done[u] = 1;
          const du = dist[u];
          const tu = tim[u];
          const again = u !== s0;
          const extra = again ? xferCost[u] : 0;
          const walkIn = again ? xfer[u] : 0;
          const crowd = crowdCost[u];
          for (let e = bStart[u], end = bStart[u + 1]; e < end; e++) {
            let pc = du + (bCost[e] + extra + crowd);
            if (!(pc <= limit)) continue;
            let pt = tu + (bWait[e] + walkIn);
            const p0 = bNode[e] - S;
            const b = platPos[p0];
            const L = plans[platPlan[p0]].order.seq.length;
            let q = p0;
            for (let steps = 0; steps < L; steps++) {
              if (!(pc < pdist[q])) break;
              pdist[q] = pc;
              pboard[q] = b;
              // İniş: maliyetsiz.
              const st = platStop[q];
              if (pc < dist[st]) {
                dist[st] = pc;
                tim[st] = pt;
                pr[st] = q;
                heap.push(pc, st, st);
              }
              const nc = pc + rCost[q];
              if (!(nc <= limit)) break;
              pt = pt + rideOf[q];
              pc = nc;
              q = nextOf[q] - S;
            }
          }
          // Yürüyerek aktarma yalnızca bir hattan indikten sonra (ilk durakta yürümek, kapıdan kapıya yürümektir).
          if (again) {
            for (let e = wStart[u], end = wStart[u + 1]; e < end; e++) {
              const v = wNode[e];
              const nc = du + wCost[e];
              if (nc < dist[v] && nc <= limit) {
                dist[v] = nc;
                tim[v] = tu + wTime[e];
                pr[v] = -(u + 2);
                heap.push(nc, v, v);
              }
            }
          }
        }
        for (let v = 0; v < S; v++) {
          if (v === s0 || !(dist[v] < Infinity)) continue;
          const k = s0 * S + v;
          cP[k] = dist[v];
          tP[k] = tim[v];
          if (tim[v] < reach[k]) reach[k] = tim[v];
          const u = pr[v];
          if (u < 0) lP[k] = u;
          else {
            // İnilen platform ve binilen platforma bacak sayısı.
            const L = plans[platPlan[u]].order.seq.length;
            lP[k] = u * LINK_STEPS + ((platPos[u] - pboard[u] + L) % L);
          }
        }
      }
      cost.push(cP);
      time.push(tP);
      link.push(lP);
    }
    const { hubs, hubOf } = this.findHubs(stops, plans, around, walkTo);
    this.stopCache = { stops, index, near, around, plans, platBase, S, N, cost, time, link, reach, platPlan, platPos, platStop, rideOf, waits, xfer, wStart, wNode, wTime, hubs, hubOf };
    return this.stopCache;
  }

  /**
   * Aktarma merkezleri (bkz. `TransferHub`): çekirdekler (otobüs dışı hatların durakları ve
   * havalimanı terminalleri) yürüyerek aktarma mesafesinde ve ortak hatları yoksa birleşir; otobüs
   * durakları en yakın çekirdeğe (eşitlikte küçük dizin) bağlanır. Sıra ve seçimler kimliğe göredir.
   */
  private findHubs(stops: readonly number[], plans: readonly LinePlan[], around: readonly ReachEntry[][], walkTo: readonly { to: number; time: number }[][]): { hubs: TransferHub[]; hubOf: Int32Array } {
    const S = stops.length;
    const limit = TRANSIT.transferWalkMinutes;
    const linesAt: number[][] = Array.from({ length: S }, () => []);
    const index = new Map(stops.map((id, i) => [id, i]));
    plans.forEach((p, pi) => {
      for (const id of new Set(p.order.seq)) linesAt[index.get(id)!].push(pi);
    });
    const core = linesAt.map((ls) => ls.some((pi) => plans[pi].line.mode !== "bus"));
    const terminals: number[] = [];
    for (const cx of this.net.airports()) for (const t of cx.terminals) if (this.isActive(t)) terminals.push(t);
    terminals.sort((a, b) => a - b);
    const tNode = new Map(terminals.map((t, i) => [t, S + i]));
    // Yaya bağlantısı iki yönlü sayılır (yürüme alanları durağın yarıçapına göre farklıdır): en kısa süre.
    const links: Map<number, number>[] = Array.from({ length: S }, () => new Map());
    walkTo.forEach((list, i) => {
      for (const w of list) {
        if (w.time > limit) continue;
        const a = links[i].get(w.to);
        if (a === undefined || w.time < a) links[i].set(w.to, w.time);
        const b = links[w.to].get(i);
        if (b === undefined || w.time < b) links[w.to].set(i, w.time);
      }
    });
    const parent = Int32Array.from({ length: S + terminals.length }, (_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    };
    const share = (a: number, b: number) => linesAt[a].some((pi) => linesAt[b].includes(pi));
    for (let i = 0; i < S; i++) {
      if (!core[i]) continue;
      for (const [j] of links[i]) if (core[j] && j > i && !share(i, j)) union(i, j);
      for (const e of around[i]) {
        const t = tNode.get(e.id);
        if (t !== undefined && e.time <= limit) union(i, t);
      }
    }
    // Otobüs durakları: en yakın çekirdek durak ya da terminal.
    const attach = new Int32Array(S).fill(-1);
    for (let i = 0; i < S; i++) {
      if (core[i]) {
        attach[i] = i;
        continue;
      }
      let best = -1;
      let bestT = Infinity;
      for (const [j, t] of links[i]) if (core[j] && (t < bestT || (t === bestT && j < best))) [best, bestT] = [j, t];
      for (const e of around[i]) {
        const t = tNode.get(e.id);
        if (t !== undefined && e.time <= limit && (e.time < bestT || (e.time === bestT && t < best))) [best, bestT] = [t, e.time];
      }
      attach[i] = best;
    }
    const groups = new Map<number, { stops: number[]; terminals: number[] }>();
    const groupOf = (root: number) => {
      let g = groups.get(root);
      if (!g) groups.set(root, (g = { stops: [], terminals: [] }));
      return g;
    };
    for (let i = 0; i < S; i++) if (attach[i] >= 0) groupOf(find(attach[i])).stops.push(i);
    terminals.forEach((t, k) => groupOf(find(S + k)).terminals.push(t));
    const rank = (m: LineModeId) => ALL_LINE_MODES.indexOf(m);
    const hubs: TransferHub[] = [];
    const hubOf = new Int32Array(S).fill(-1);
    const found: { hub: TransferHub; members: number[] }[] = [];
    for (const g of groups.values()) {
      const lineSet = new Set<number>();
      for (const i of g.stops) for (const pi of linesAt[i]) lineSet.add(pi);
      const modeSet = new Set<LineModeId>();
      let heavy = 0;
      for (const pi of lineSet) {
        const m = plans[pi].line.mode;
        modeSet.add(m);
        if (m !== "bus") heavy++;
      }
      if (g.terminals.length) modeSet.add("air");
      if (!lineSet.size || (modeSet.size < 2 && heavy < 2)) continue;
      // Adı veren yapı: en hızlı türün en küçük kimlikli istasyonu; yalnızca otobüs varsa terminal.
      let anchor = -1;
      let anchorRank = -1;
      for (const i of g.stops) {
        if (!core[i]) continue;
        const r = Math.max(...linesAt[i].map((pi) => rank(plans[pi].line.mode)));
        if (r > anchorRank || (r === anchorRank && stops[i] < anchor)) [anchor, anchorRank] = [stops[i], r];
      }
      if (anchor < 0) anchor = g.terminals[0];
      const ids = g.stops.map((i) => stops[i]);
      const coreIds = [...g.stops.filter((i) => core[i]).map((i) => stops[i]), ...g.terminals];
      found.push({
        hub: {
          id: Math.min(...coreIds),
          anchor,
          stops: [...ids].sort((a, b) => a - b),
          terminals: g.terminals,
          lines: [...lineSet].map((pi) => plans[pi].line.id).sort((a, b) => a - b),
          modes: ALL_LINE_MODES.filter((m) => modeSet.has(m)),
        },
        members: g.stops,
      });
    }
    found.sort((a, b) => a.hub.id - b.hub.id);
    found.forEach((f, h) => {
      hubs.push(f.hub);
      for (const i of f.members) hubOf[i] = h;
    });
    return { hubs, hubOf };
  }

  /**
   * Durağın yürüme alanı (kimlik sırasıyla): kendi kapısından ve, istasyonsa, bağlı metro
   * girişlerinden (girişten perona yürüme süresi eklenir). Durağın kendisi 0 dk'dadır.
   */
  private walkArea(b: Building, entrances: readonly Building[] | null): ReachEntry[] {
    const net = this.net;
    const root = net.access(b);
    let entries = root ? reachFrom(net, root, net.walk, this.walkLimitOf(b), () => true).entries : [];
    if (entrances?.length) {
      const best = new Map<number, ReachEntry>();
      for (const e of entries) best.set(e.id, e);
      for (const en of entrances) {
        const r = net.access(en);
        if (!r) continue;
        const extra = entranceOf(en)!.walkMinutes;
        for (const e of reachFrom(net, r, net.walk, this.walkLimitOf(en), () => true).entries) {
          const t = e.time + extra;
          const prev = best.get(e.id);
          if (!prev || t < prev.time) best.set(e.id, { id: e.id, time: t, meters: e.meters });
        }
      }
      entries = [...best.values()];
    }
    // Durağın kendisi de alanındadır (0 dk).
    if (!entries.some((e) => e.id === b.id)) entries.unshift({ id: b.id, time: 0, meters: 0 });
    entries.sort((a, c) => a.id - c.id);
    return entries;
  }

  /** Bir yapıya yürüme mesafesindeki duraklar (dizin, süre). */
  stopsNear(id: number): readonly { stop: number; time: number }[] {
    return this.stopNet().near.get(id) ?? [];
  }

  /**
   * Toplu taşımayla en iyi kapıdan kapıya yolculuk (yoksa null), bir tercih profiliyle
   * (`TRAVELERS.profiles` dizini): durağa ve duraktan yürüme profilin yürüme ağırlığıyla sayılır.
   * Duraklar süreye göre sıralı olduğundan, yürümesi bulunandan pahalı çiftler taranmaz.
   */
  journey(from: number, to: number, profile = 0): Journey | null {
    const sn = this.stopNet();
    const a = sn.near.get(from);
    const b = sn.near.get(to);
    if (!a || !b) return null;
    const w = TRAVELERS.profiles[profile].walk;
    const cost = sn.cost[profile];
    const time = sn.time[profile];
    const S = sn.S;
    const minB = b[0].time;
    let best: Journey | null = null;
    for (const x of a) {
      if (best && w * (x.time + minB) >= best.cost) break;
      for (const y of b) {
        const walk = w * (x.time + y.time);
        if (best && walk >= best.cost) break;
        if (x.stop === y.stop) continue;
        const k = x.stop * S + y.stop;
        const c = cost[k];
        if (!(c < Infinity)) continue;
        const total = walk + c;
        if (!best || total < best.cost) best = { cost: total, time: x.time + time[k] + y.time, from: x.stop, to: y.stop };
      }
    }
    return best;
  }

  /** İki durak arasında (dizinler) profilin seçebileceği bir yolculuk var mı. */
  journeyExists(from: number, to: number, profile = 0): boolean {
    const sn = this.stopNet();
    return from !== to && sn.cost[profile][from * sn.S + to] < Infinity;
  }

  /** Durak ağındaki durak sayısı. */
  stopCount(): number {
    return this.stopNet().S;
  }

  /** Durak ağı dizininin yapı kimliği. */
  stopIdAt(index: number): number {
    return this.stopNet().stops[index];
  }

  /**
   * Bir durak çiftinin profildeki yolculuğu: binilen hatlar ileri sırayla (yoksa null). Öncül
   * kodlarından geriye doğru kurulur; her biniş tek kodla çözülür.
   */
  trace(from: number, to: number, profile = 0): JourneyTrace | null {
    const sn = this.stopNet();
    if (from === to) return null;
    const lk = sn.link[profile];
    const S = sn.S;
    const rides: JourneyRide[] = [];
    let walks = 0;
    let walkMinutes = 0;
    let waitMinutes = 0;
    let changeMinutes = 0;
    let rideMinutes = 0;
    let v = to;
    let guard = sn.N + 2;
    while (v !== from) {
      if (guard-- <= 0) return null;
      const code = lk[from * S + v];
      if (code === -1) return null;
      if (code <= -2) {
        const w = -code - 2;
        let t = Infinity;
        for (let e = sn.wStart[w]; e < sn.wStart[w + 1]; e++) if (sn.wNode[e] === v) t = Math.min(t, sn.wTime[e]);
        if (!(t < Infinity)) return null;
        walks++;
        walkMinutes += t;
        v = w;
        continue;
      }
      const p = Math.floor(code / LINK_STEPS);
      const legs = code % LINK_STEPS;
      const pi = sn.platPlan[p];
      const k = sn.platPos[p];
      const base = sn.platBase[pi];
      const L = sn.plans[pi].order.seq.length;
      const board = (((k - legs) % L) + L) % L;
      let minutes = 0;
      for (let s = 0, q = board; s < legs; s++, q = (q + 1) % L) minutes += sn.rideOf[base + q];
      rides.push({ plan: pi, board, alight: k, legs, minutes });
      v = sn.platStop[base + board];
      waitMinutes += sn.waits[pi];
      rideMinutes += minutes;
      if (v !== from) changeMinutes += sn.xfer[v];
    }
    rides.reverse();
    return { rides, walks, walkMinutes, waitMinutes, changeMinutes, rideMinutes };
  }

  /** Bir binişin ve inişin durak ağı dizini. */
  boardStop(r: JourneyRide): number {
    const sn = this.stopNet();
    return sn.platStop[sn.platBase[r.plan] + r.board];
  }

  alightStop(r: JourneyRide): number {
    const sn = this.stopNet();
    return sn.platStop[sn.platBase[r.plan] + r.alight];
  }

  /** Yolculuğun her binişi, bacağı ve inişi hat yüklerine `persons` kadar eklenir (`loads`: geçerli hat dizini → yük). */
  applyTrace(loads: LineLoad[], tr: JourneyTrace, persons: number, group: number): void {
    const sn = this.stopNet();
    for (const r of tr.rides) {
      const L = sn.plans[r.plan].order.seq.length;
      const ld = loads[r.plan];
      const base = group * L;
      ld.board[base + r.board] += persons;
      for (let s = 0, q = r.board; s < r.legs; s++, q = (q + 1) % L) ld.ride[base + q] += persons;
      ld.alight[base + r.alight] += persons;
    }
  }

  /** Bir durak çiftinin yolculuğunu hat yüklerine işler; yolculuğu döndürür (yoksa null). */
  loadJourney(loads: LineLoad[], from: number, to: number, persons: number, group: number, profile = 0): JourneyTrace | null {
    const tr = this.trace(from, to, profile);
    if (tr) this.applyTrace(loads, tr, persons, group);
    return tr;
  }

  /** Aktarma merkezleri (kimlik sırasıyla; durak ağıyla birlikte yenilenir). */
  hubs(): readonly TransferHub[] {
    return this.stopNet().hubs;
  }

  /** Durak ağı dizininin aktarma merkezi (dizin; merkezde değilse −1). */
  hubIndexAt(stop: number): number {
    return this.stopNet().hubOf[stop] ?? -1;
  }

  /** Bir yapının (durak, istasyon ya da terminal) içinde bulunduğu aktarma merkezi. */
  hubOfBuilding(id: number): { hub: TransferHub; index: number } | null {
    const sn = this.stopNet();
    const i = sn.index.get(id);
    if (i !== undefined) {
      const h = sn.hubOf[i];
      return h >= 0 ? { hub: sn.hubs[h], index: h } : null;
    }
    const h = sn.hubs.findIndex((x) => x.terminals.includes(id));
    return h >= 0 ? { hub: sn.hubs[h], index: h } : null;
  }

  /**
   * Yürüyerek aktarma komşuları: bir duraktan yaya ağıyla en çok `TRANSIT.transferWalkMinutes` dakikada
   * varılan duraklar (yolcunun inip yürüyerek bindiği yerler) ve aynı merkezdeki havalimanı terminalleri;
   * bir terminal için ona bu sürede yürünen duraklar. Süreye, eşitlikte kimliğe göre sıralı.
   */
  transferWalks(id: number): { id: number; minutes: number }[] {
    const sn = this.stopNet();
    const limit = TRANSIT.transferWalkMinutes;
    const best = new Map<number, number>();
    const add = (to: number, t: number) => {
      const a = best.get(to);
      if (a === undefined || t < a) best.set(to, t);
    };
    const i = sn.index.get(id);
    if (i !== undefined) {
      for (let e = sn.wStart[i]; e < sn.wStart[i + 1]; e++) add(sn.stops[sn.wNode[e]], sn.wTime[e]);
      const h = sn.hubOf[i];
      const terminals = h >= 0 ? sn.hubs[h].terminals : [];
      for (const e of sn.around[i]) if (e.time <= limit && terminals.includes(e.id)) add(e.id, e.time);
    } else if (sn.hubs.some((h) => h.terminals.includes(id))) {
      for (let s = 0; s < sn.S; s++) for (const e of sn.around[s]) if (e.id === id && e.time <= limit) add(sn.stops[s], e.time);
    }
    return [...best].map(([to, minutes]) => ({ id: to, minutes })).sort((a, b) => a.minutes - b.minutes || a.id - b.id);
  }

  /** Yük dizisi için boş yükler (geçerli hatlar sırasıyla). */
  newLoads(): LineLoad[] {
    return this.stopNet().plans.map((p) => emptyLoad(p.order.seq.length));
  }

  /** Yük dizisinin hatları (aynı sırayla). */
  loadedPlans(): readonly LinePlan[] {
    return this.stopNet().plans;
  }

  // ───────────── TransitAccess (iş eşleştirmesi) ─────────────

  candidates(home: Building, limit: number, isTarget: (id: number) => boolean): { id: number; time: number }[] {
    const cacheable = limit === TRANSPORT.maxCommuteMinutes;
    let list = cacheable ? this.homeLists.get(home.id) : undefined;
    if (!list) {
      list = this.reachList(home.id, limit);
      if (cacheable) this.homeLists.set(home.id, list);
    }
    const out: { id: number; time: number }[] = [];
    for (let i = 0; i < list.ids.length; i++) if (isTarget(list.ids[i])) out.push({ id: list.ids[i], time: list.times[i] });
    return out;
  }

  private reachList(homeId: number, limit: number): { ids: Int32Array; times: Float32Array } {
    const sn = this.stopNet();
    // Önce her iniş durağına en kısa varış (yakın duraklar arasında en iyisi), sonra durağın yürüme
    // alanı bir kez taranır. Sonuç her (biniş, iniş) çifti için ayrı taramayla birebir aynıdır:
    // t = varış + yürüme ve toplama varışta tekdüze, en küçük varış en küçük t'yi verir.
    const S = sn.S;
    const start = this.startBuf.length >= S ? this.startBuf : (this.startBuf = new Float64Array(S));
    start.fill(Infinity, 0, S);
    for (const x of sn.near.get(homeId) ?? []) {
      const row = x.stop * S;
      for (let y = 0; y < S; y++) {
        if (y === x.stop) continue;
        const t0 = x.time + sn.reach[row + y];
        if (t0 < start[y]) start[y] = t0;
      }
    }
    // Yapı başına en kısa süre, kimliğe göre sıkı tabloda; ilk kez dokunulan kimlikler `seen`e yazılır.
    let best = this.bestBuf;
    let seen = this.seenBuf;
    let n = 0;
    for (let y = 0; y < S; y++) {
      const t0 = start[y];
      if (!(t0 <= limit)) continue;
      for (const e of sn.around[y]) {
        const t = t0 + e.time;
        if (!(t <= limit)) continue;
        const id = e.id;
        if (id >= best.length) {
          this.growBest(id);
          best = this.bestBuf;
          seen = this.seenBuf;
        }
        const cur = best[id];
        if (t < cur) {
          if (cur === Infinity) seen[n++] = id;
          best[id] = t;
        }
      }
    }
    if (this.keyBuf.length < n) {
      const len = Math.max(n, this.keyBuf.length * 2);
      this.keyBuf = new Float64Array(len);
      this.idBuf = new Int32Array(len);
      this.tmpKeyBuf = new Float64Array(len);
      this.tmpIdBuf = new Int32Array(len);
    }
    const keys = this.keyBuf;
    const idsBuf = this.idBuf;
    let m = 0;
    for (let k = 0; k < n; k++) {
      const id = seen[k];
      if (id !== homeId) {
        keys[m] = best[id];
        idsBuf[m++] = id;
      }
      best[id] = Infinity;
    }
    // Süreye, eşitlikte kimliğe göre (önceki `(a, b) => a.t - b.t || a.id - b.id` sıralamasıyla aynı sıra).
    sortByKeyThenId(keys, idsBuf, m, this.tmpKeyBuf, this.tmpIdBuf);
    const times = new Float32Array(m);
    for (let k = 0; k < m; k++) times[k] = keys[k];
    return { ids: idsBuf.slice(0, m), times };
  }

  /** `reachList` tablosunu `id`yi alacak kadar büyütür (dolu girdiler korunur, yeniler Infinity). */
  private growBest(id: number): void {
    const len = Math.max(id + 1, this.bestBuf.length * 2, 1024);
    const best = new Float64Array(len).fill(Infinity);
    best.set(this.bestBuf);
    const seen = new Int32Array(len);
    seen.set(this.seenBuf);
    this.bestBuf = best;
    this.seenBuf = seen;
  }

  connects(a: Building, b: Building): boolean {
    const sn = this.stopNet();
    const na = sn.near.get(a.id);
    const nb = sn.near.get(b.id);
    if (!na || !nb) return false;
    for (const x of na) for (const y of nb) if (x.stop !== y.stop && sn.reach[x.stop * sn.S + y.stop] < Infinity) return true;
    return false;
  }

  // ───────────── Yük, kapasite, gelir ─────────────

  /**
   * Hattın saatlik kapasitesi (yolcu/sa): (60 / o saatin etkin sefer aralığı) × araç kapasitesi;
   * sefer olmayan saatte 0 (gündüz saatleri ve gece seferi hat başınadır; raylı hatta araç sayısı
   * aralığı uzatabilir).
   */
  hourlyCapacity(plan: ScheduledPlan, hour: number): number {
    const hw = planHeadwayAt(plan, hour);
    return hw > 0 ? (60 / hw) * LINE_VEHICLES[plan.line.mode].capacity : 0;
  }

  /** Bir saatlik yük: binen, taşınan, binemeyen ve bacak yükleri. */
  hourLoad(plan: LinePlan, load: LineLoad, hour: number): HourLoad {
    const L = plan.order.seq.length;
    const legLoad = new Float64Array(L);
    let boardings = 0;
    for (let g = 0; g < GROUP_COUNT; g++) {
      const share = profileShares(GROUPS[g])[hour];
      if (!share) continue;
      for (let k = 0; k < L; k++) {
        legLoad[k] += load.ride[g * L + k] * share;
        boardings += load.board[g * L + k] * share;
      }
    }
    const capacity = this.hourlyCapacity(plan, hour);
    if (capacity <= 0) return { boardings, carried: 0, unserved: boardings, capacity, legLoad };
    let over = 0;
    for (let k = 0; k < L; k++) over = Math.max(over, legLoad[k] - capacity);
    const unserved = Math.min(boardings, over);
    return { boardings, carried: boardings - unserved, unserved, capacity, legLoad };
  }

  /** Bir günün hat değerleri (yük ve çözümden). */
  dayOf(plan: LinePlan, load: LineLoad): LineDay {
    let riders = 0;
    let carried = 0;
    let unserved = 0;
    let peak = 0;
    for (let h = 0; h < 24; h++) {
      const r = this.hourLoad(plan, load, h);
      riders += r.boardings;
      carried += r.carried;
      unserved += r.unserved;
      if (r.capacity > 0) for (let k = 0; k < r.legLoad.length; k++) peak = Math.max(peak, r.legLoad[k] / r.capacity);
    }
    const revenue = carried * this.fares[plan.line.mode];
    const cost = lineDailyCost(plan);
    const energy = lineEnergyCost(plan);
    return energy > 0 ? { riders, carried, unserved, revenue, cost, peak, energy } : { riders, carried, unserved, revenue, cost, peak };
  }

  /**
   * Gün sonu: günün yüklerinden her hattın yolcusu, geliri ve gideri hesaplanır; kalabalık
   * cezası güncellenir. Dönüş: kasaya işlenecek günlük tutarlar.
   */
  settleDay(plans: readonly LinePlan[], loads: readonly LineLoad[]): TransitDaily {
    const out = emptyDaily();
    this.lastDay.clear();
    const crowdingBefore = new Map(this.crowding);
    this.crowding.clear();
    plans.forEach((plan, i) => {
      const day = this.dayOf(plan, loads[i] ?? emptyLoad(plan.order.seq.length));
      const id = plan.line.id;
      this.lastDay.set(id, day);
      const mode = plan.line.mode;
      out[FARE_KEY[mode]] += day.revenue;
      if (day.energy && isRailMode(mode)) {
        out[OPERATING_KEY[mode]] += day.cost - day.energy;
        out[ENERGY_KEY[mode]] += day.energy;
      } else out[OPERATING_KEY[mode]] += day.cost;
      const target = MODE_CHOICE.crowdingMinutes * Math.max(0, day.peak - 1);
      const prev = crowdingBefore.get(id) ?? 0;
      const next = prev + TRAFFIC.smoothing * (target - prev);
      if (next > 0.01) this.crowding.set(id, Math.round(next * 100) / 100);
    });
    this.settleStations(plans, loads);
    // Kalabalık değişti: hatların çözümü aynı, yolcu maliyetleri yeniden.
    this.invalidateCosts();
    return out;
  }

  /**
   * İstasyonların günü: bütün hatların o istasyondaki binişi ve inişi saatlere bölünür; en yoğun
   * saat istasyonun saatlik kapasitesiyle karşılaştırılır. Kapasite aşılırsa istasyonda binenlerin
   * algıladığı süre artar (hat kalabalığı gibi, günlük yumuşatılmış). Otobüs durağının sınırı yoktur.
   */
  private settleStations(plans: readonly LinePlan[], loads: readonly LineLoad[]): void {
    const world = this.city.world;
    const flows = new Map<number, Float64Array>();
    plans.forEach((plan, i) => {
      const load = loads[i];
      if (!load) return;
      const L = plan.order.seq.length;
      for (let k = 0; k < L; k++) {
        const id = plan.order.seq[k];
        if (stationCapacityOf(world.buildings.get(id)) <= 0) continue;
        let arr = flows.get(id);
        if (!arr) flows.set(id, (arr = new Float64Array(24)));
        for (let g = 0; g < GROUP_COUNT; g++) {
          const v = load.board[g * L + k] + load.alight[g * L + k];
          if (!v) continue;
          const share = profileShares(GROUPS[g]);
          for (let h = 0; h < 24; h++) arr[h] += v * share[h];
        }
      }
    });
    const before = new Map(this.stationCrowding);
    const wasCrowded = new Set([...this.stationDay].filter(([, d]) => d.ratio > 1).map(([id]) => id));
    this.stationCrowding.clear();
    this.stationDay.clear();
    this.crowdedToday = [];
    const ids = [...new Set([...flows.keys(), ...before.keys()])].sort((a, b) => a - b);
    for (const id of ids) {
      const cap = stationCapacityOf(world.buildings.get(id));
      if (cap <= 0) continue;
      const arr = flows.get(id);
      let peak = 0;
      let hour = 0;
      let flow = 0;
      if (arr) {
        for (let h = 0; h < 24; h++) {
          flow += arr[h];
          if (arr[h] > peak) {
            peak = arr[h];
            hour = h;
          }
        }
        this.stationDay.set(id, { flow, peak, hour, ratio: peak / cap });
        if (peak / cap > 1 && !wasCrowded.has(id)) this.crowdedToday.push(id);
      }
      const target = MODE_CHOICE.crowdingMinutes * Math.max(0, peak / cap - 1);
      const prev = before.get(id) ?? 0;
      const next = prev + TRAFFIC.smoothing * (target - prev);
      if (next > 0.01) this.stationCrowding.set(id, Math.round(next * 100) / 100);
    }
  }

  /**
   * Ay tahmini için günlük tutarlar: gelir dünkü gerçekleşen, gider bugünkü araç sayısı.
   * Yalnızca kaydedilmiş ve kayıttan türetilen değerler kullanılır (belirlenimci).
   */
  daily(): TransitDaily {
    const out = emptyDaily();
    for (const plan of this.plans().values()) {
      const mode = plan.line.mode;
      const day = this.lastDay.get(plan.line.id);
      out[FARE_KEY[mode]] += day?.revenue ?? 0;
      if (!plan.ok) continue;
      const cost = lineDailyCost(plan);
      const energy = lineEnergyCost(plan);
      if (energy > 0 && isRailMode(mode)) {
        out[OPERATING_KEY[mode]] += cost - energy;
        out[ENERGY_KEY[mode]] += energy;
      } else out[OPERATING_KEY[mode]] += cost;
    }
    return out;
  }

  // ───────────── Hat yönetimi (doğrulama Game'de) ─────────────

  addLine(line: Omit<TransitLine, "id">): TransitLine {
    const l: TransitLine = {
      ...line,
      id: this.nextLineId++,
      stops: [...line.stops],
      waypoints: line.waypoints.map((w) => [...w]),
      vehicles: normalizeVehicles(line.vehicles, line.mode),
      nightHeadway: lineNightHeadway(line.mode, line.nightHeadway),
    };
    airFields(l);
    this.lines.push(l);
    this.invalidate();
    return l;
  }

  updateLine(id: number, patch: Partial<Omit<TransitLine, "id" | "mode">>): TransitLine | null {
    const l = this.lineOf(id);
    if (!l) return null;
    if (patch.name !== undefined) l.name = patch.name;
    if (patch.stops !== undefined) l.stops = [...patch.stops];
    if (patch.loop !== undefined) l.loop = patch.loop;
    if (patch.headway !== undefined) l.headway = normalizeHeadway(patch.headway, l.mode);
    if (patch.waypoints !== undefined) l.waypoints = patch.waypoints.map((w) => [...w]);
    if (patch.color !== undefined) l.color = patch.color;
    if (patch.firstHour !== undefined || patch.lastHour !== undefined) {
      const h = normalizeServiceHours(patch.firstHour ?? l.firstHour, patch.lastHour ?? l.lastHour);
      l.firstHour = h.firstHour;
      l.lastHour = h.lastHour;
    }
    if (patch.nightHeadway !== undefined) l.nightHeadway = lineNightHeadway(l.mode, patch.nightHeadway);
    if (patch.vehicles !== undefined) l.vehicles = normalizeVehicles(patch.vehicles, l.mode);
    if ("aircraft" in patch) l.aircraft = patch.aircraft;
    if ("virtual" in patch) l.virtual = patch.virtual;
    airFields(l);
    fitWaypoints(l);
    this.invalidate();
    return l;
  }

  removeLine(id: number): boolean {
    const i = this.lines.findIndex((l) => l.id === id);
    if (i < 0) return false;
    this.lines.splice(i, 1);
    this.crowding.delete(id);
    this.lastDay.delete(id);
    this.invalidate();
    return true;
  }

  /**
   * Yıkılan bir yapı hatlardan çıkarılır (art arda gelen aynı duraklar birleşir). Dönüş:
   * değişen hatların kimlikleri.
   */
  onBuildingRemoved(id: number): number[] {
    const changed: number[] = [];
    for (const l of this.lines) if (removeStop(l, id)) changed.push(l.id);
    if (changed.length) this.invalidate();
    return changed;
  }

  setFare(mode: LineModeId, fare: number): void {
    if (!Number.isFinite(fare)) return;
    const step = TRANSIT.fareStep;
    this.fares[mode] = Math.max(0, Math.min(TRANSIT.maxFare[mode], Math.round(fare / step) * step));
    this.invalidate();
  }

  // ───────────── Kayıt ─────────────

  saveState(): TransitSaveState {
    return {
      lines: this.lines.map((l) => ({ ...l, stops: [...l.stops], waypoints: l.waypoints.map((w) => [...w]) })),
      nextLineId: this.nextLineId,
      fares: { ...this.fares },
      crowding: [...this.crowding.entries()].sort((a, b) => a[0] - b[0]),
      lastDay: [...this.lastDay.entries()].sort((a, b) => a[0] - b[0]).map(([id, d]) => [id, { ...d }]),
      stationCrowding: [...this.stationCrowding.entries()].sort((a, b) => a[0] - b[0]),
      stationDay: [...this.stationDay.entries()].sort((a, b) => a[0] - b[0]).map(([id, d]) => [id, { ...d }]),
    };
  }

  /** `version`: kaydın sürümü; raylı hat türleri ve uçuş hatları sürüm 4'ten önce yoktur (eski kayıtta bozuk veri sayılır). */
  loadState(raw: Partial<TransitSaveState> | undefined, version = Infinity): void {
    this.lines = [];
    this.crowding.clear();
    this.lastDay.clear();
    this.stationCrowding.clear();
    this.stationDay.clear();
    this.crowdedToday = [];
    this.fares = { ...TRANSIT.defaultFare };
    this.nextLineId = 1;
    if (raw) {
      const ids = new Set<number>();
      for (const l of Array.isArray(raw.lines) ? raw.lines : []) {
        const line = readLine(l, version);
        if (!line || ids.has(line.id) || this.lines.length >= TRANSIT.maxLines) continue;
        ids.add(line.id);
        this.lines.push(line);
      }
      const maxId = this.lines.reduce((m, l) => Math.max(m, l.id), 0);
      this.nextLineId = Math.max(maxId + 1, Number.isInteger(raw.nextLineId) ? raw.nextLineId! : 1);
      for (const mode of ALL_LINE_MODES) {
        const f = raw.fares?.[mode];
        if (typeof f === "number" && Number.isFinite(f)) this.fares[mode] = Math.max(0, Math.min(TRANSIT.maxFare[mode], f));
      }
      for (const row of Array.isArray(raw.crowding) ? raw.crowding : []) {
        if (Array.isArray(row) && ids.has(row[0]) && typeof row[1] === "number" && row[1] > 0 && Number.isFinite(row[1])) this.crowding.set(row[0], row[1]);
      }
      for (const row of Array.isArray(raw.lastDay) ? raw.lastDay : []) {
        if (!Array.isArray(row) || !ids.has(row[0]) || typeof row[1] !== "object" || !row[1]) continue;
        const d = row[1] as Partial<LineDay>;
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
        const day: LineDay = { riders: n(d.riders), carried: n(d.carried), unserved: n(d.unserved), revenue: n(d.revenue), cost: n(d.cost), peak: n(d.peak) };
        if (n(d.energy) > 0) day.energy = n(d.energy);
        this.lastDay.set(row[0], day);
      }
      // İstasyon kayıtları (sürüm 4): yapı kimliği; geçersiz satırlar atlanır (yapı yüklemeden sonra
      // `sanitize` ile denetlenir).
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
      for (const row of Array.isArray(raw.stationCrowding) ? raw.stationCrowding : []) {
        if (Array.isArray(row) && Number.isInteger(row[0]) && num(row[1]) > 0) this.stationCrowding.set(row[0], num(row[1]));
      }
      for (const row of Array.isArray(raw.stationDay) ? raw.stationDay : []) {
        if (!Array.isArray(row) || !Number.isInteger(row[0]) || typeof row[1] !== "object" || !row[1]) continue;
        const d = row[1] as Partial<StationDay>;
        const hour = Number.isInteger(d.hour) && (d.hour as number) >= 0 && (d.hour as number) < 24 ? (d.hour as number) : 0;
        this.stationDay.set(row[0], { flow: num(d.flow), peak: num(d.peak), hour, ratio: num(d.ratio) });
      }
    }
    this.invalidate(true);
  }

  /**
   * Kayıttan sonra: artık durak olamayan yapılar (yıkılmış ya da bu hat türüne uymayan) yalnızca o
   * hattan çıkarılır (aynı yapı başka türde bir hatta geçerli bir durak olabilir).
   */
  sanitize(): void {
    const world = this.city.world;
    for (const l of this.lines) {
      for (const id of [...new Set(l.stops)]) {
        const b = world.buildings.get(id);
        if (!b || !isStopFor(l.mode, b.defId)) removeStop(l, id);
      }
    }
    // İstasyon kayıtları yalnızca var olan istasyonlar için tutulur.
    for (const map of [this.stationCrowding, this.stationDay]) {
      for (const id of [...map.keys()]) if (stationCapacityOf(world.buildings.get(id)) <= 0) map.delete(id);
    }
    this.invalidate(true);
  }
}

/** Bir durağı hattan çıkarır (gelen ve çıkan bacak birleşir; art arda aynı duraklar teklenir). */
function removeStop(l: TransitLine, id: number): boolean {
  if (!l.stops.includes(id)) return false;
  const fwd = forwardLegCount(l);
  const stops: number[] = [];
  const waypoints: number[][] = [];
  for (let k = 0; k < l.stops.length; k++) {
    if (l.stops[k] === id) {
      // Bu durağa gelen bacakla çıkan bacak birleşir.
      if (waypoints.length) waypoints[waypoints.length - 1].push(...(k < fwd ? (l.waypoints[k] ?? []) : []));
      continue;
    }
    if (stops.length && stops[stops.length - 1] === l.stops[k]) continue;
    stops.push(l.stops[k]);
    waypoints.push(k < fwd ? [...(l.waypoints[k] ?? [])] : []);
  }
  l.stops = stops;
  l.waypoints = waypoints;
  fitWaypoints(l);
  return true;
}

/** Uçuş alanları yalnızca uçuş hatlarında durur (uçak türü geçerli olmalı; varış kimliği metin). */
function airFields(l: TransitLine): void {
  if (l.mode !== "air") {
    delete l.aircraft;
    delete l.virtual;
    return;
  }
  if (!isAircraftId(l.aircraft)) delete l.aircraft;
  if (typeof l.virtual !== "string" || !l.virtual) delete l.virtual;
  else l.virtual = l.virtual.slice(0, 40);
}

/** Ara nokta dizisini ileri bacak sayısına uydurur. */
export function fitWaypoints(l: TransitLine): void {
  const n = forwardLegCount(l);
  const w = l.waypoints.slice(0, n);
  while (w.length < n) w.push([]);
  l.waypoints = l.mode === "ferry" ? w : w.map(() => []);
}

function readLine(v: unknown, version: number): TransitLine | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<TransitLine>;
  if (!Number.isInteger(o.id) || (o.id as number) <= 0) return null;
  if (typeof o.mode !== "string" || !(ALL_LINE_MODES as readonly string[]).includes(o.mode)) return null;
  // Sürüm 4 öncesinde yalnızca otobüs ve feribot hattı vardı.
  if (version < 4 && (isRailMode(o.mode) || o.mode === "air")) return null;
  // Uçuş hattının uçak türü geçerli olmalı (uçakların değeri ve satışı ona bağlı).
  if (o.mode === "air" && !isAircraftId(o.aircraft)) return null;
  const ints = (a: unknown) => (Array.isArray(a) ? a.filter((x) => Number.isInteger(x) && x >= 0) : []);
  const stops = ints(o.stops).slice(0, TRANSIT.maxStops);
  const line: TransitLine = {
    id: o.id as number,
    mode: o.mode,
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 40) : `Hat ${o.id}`,
    stops,
    loop: o.loop === true,
    headway: normalizeHeadway(typeof o.headway === "number" ? o.headway : NaN, o.mode),
    waypoints: Array.isArray(o.waypoints) ? o.waypoints.map(ints) : [],
    color: Number.isInteger(o.color) ? Math.abs(o.color as number) % 64 : 0,
    // Sürüm 3 ve öncesi kayıtlarda sefer saatleri yok: Aşama 3 düzeni (06.00–23.00, gece yok).
    ...(o.firstHour === undefined && o.lastHour === undefined ? { firstHour: DEFAULT_SCHEDULE.firstHour, lastHour: DEFAULT_SCHEDULE.lastHour } : normalizeServiceHours(o.firstHour, o.lastHour)),
    nightHeadway: lineNightHeadway(o.mode, o.nightHeadway),
    // Sürüm 4 öncesinde araç alanı yok (otobüs ve feribot araç satın almaz).
    vehicles: normalizeVehicles(o.vehicles, o.mode),
  };
  if (o.mode === "air") {
    line.aircraft = o.aircraft;
    if (typeof o.virtual === "string") line.virtual = o.virtual;
  }
  airFields(line);
  fitWaypoints(line);
  return line;
}
