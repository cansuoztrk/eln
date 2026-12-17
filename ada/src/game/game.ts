import { getBuildingDef, maxLevel, type BuildingDef } from "./catalog/buildings";
import { isBuildingAvailable, isTrackAvailable } from "./catalog/availability";
import { Emitter } from "./core/emitter";
import { rectExpand, type Rect, type Rotation } from "./core/math";
import { DIFFICULTIES, type DifficultyId } from "./economy/balance";
import { Economy, formatMoney, formatNumber } from "./economy/economy";
import { applyNetwork, applyNetworkRemoval, planNetwork, planNetworkRemoval, type NetworkPlan, type NetworkRemovalPlan } from "./rules/networks";
import { applyPlacement, checkPlacement, removeBuilding, type PlacementCheck } from "./rules/placement";
import { applyRoad, applyRoadRemoval, planRoad, planRoadRemoval, roadPath, type RoadPlan, type RoadRemovalPlan } from "./rules/roads";
import { applyBridge, planBridge, type BridgePlan } from "./rules/bridges";
import { BRIDGE_TYPES, DEFAULT_BRIDGE_TYPE, DEFAULT_ROAD_TYPE, hasOwnedFleet, isRailMode, LINE_VEHICLES, MODES, roadTypeDef, type BridgeTypeId, type LineModeId, type RoadTypeId } from "./catalog/transport";
import { AIRCRAFT, isAircraftId, type AircraftId } from "./catalog/air";
import { trackTypeDef, type TrackLevel, type TrackTypeId } from "./catalog/rail";
import { applyTrack, applyTrackRemoval, planTrack, planTrackRemoval, preferredTrackPath, trackPath, type TrackPlan, type TrackRemovalPlan } from "./rules/rail";
import { removalCuts } from "./transport/connectivity";
import {
  DEFAULT_SCHEDULE,
  fleetChangeCost,
  isStopFor,
  lineColorIndex,
  lineFleetCost,
  normalizeHeadway,
  lineNightHeadway,
  normalizeServiceHours,
  normalizeVehicles,
  nextLineColor,
  type LinePlan,
  type TransitLine,
} from "./transport/lines";
import { TRANSIT } from "./sim/balance";
import { fitWaypoints } from "./sim/TransitSystem";
import { runBrush, type BrushInput, type BrushResult } from "./rules/terrainTools";
import type { SimEvents } from "./sim/events";
import { NETWORK_NAMES, type NetworkKind } from "./sim/networks";
import { Simulation } from "./sim/Simulation";
import { generateWorld, type MapSizeId } from "./world/generator";
import { regionStats, type RegionStats } from "./world/regions";
import type { Building, Region, World } from "./world/world";
import { BALANCE } from "./economy/balance";

export interface GameMeta {
  id: string;
  name: string;
  seed: number;
  size: MapSizeId;
  difficulty: DifficultyId;
  createdAt: number;
  /** Toplam oynama süresi (gerçek saniye). */
  playTimeSec: number;
}

/** Kamera durumu: kayıtla birlikte saklanır, çizim motorundan bağımsız sade veri. */
export interface CameraState {
  x: number;
  z: number;
  viewSize: number;
  azimuth: number;
}

export type GameEvents = {
  /** Köşe yükseklikleri değişti (köşe koordinatı). */
  terrain: Rect;
  /** Zemin türü ya da ağaçlar değişti (kare koordinatı). */
  tiles: Rect;
  /** Yollar değişti (kare koordinatı). */
  roads: Rect;
  /** Elektrik hattı ya da su borusu değişti (kare koordinatı). */
  network: { kind: NetworkKind; rect: Rect };
  /** Ray (düzey 0) ya da metro tüneli (düzey 1) değişti (kare koordinatı). */
  tracks: { level: TrackLevel; rect: Rect };
  buildingAdded: Building;
  buildingRemoved: Building;
  buildingChanged: Building;
  money: { money: number; delta: number };
  region: Region;
  /** Toplu taşıma hatları ya da ücretleri değişti. */
  lines: number;
  /** Kaydedilmemiş bir değişiklik oldu. */
  changed: number;
} & SimEvents;

/** Oyuncunun kurduğu ya da düzenlediği hat taslağı. */
export interface LineDraft {
  mode: LineModeId;
  name?: string;
  stops: number[];
  loop: boolean;
  headway?: number;
  waypoints?: number[][];
  /** Sefer saatleri (verilmezse var olan ya da varsayılan 06.00–23.00). */
  firstHour?: number;
  lastHour?: number;
  /** Gece seferi aralığı (dk); 0: gece seferi yok. */
  nightHeadway?: number;
  /** Raylı hat: satın alınmış araç sayısı; uçuş hattında uçak (otobüs ve feribotta araç sayısı kendiliğindendir). */
  vehicles?: number;
  /** Uçuş hattı: uçak türü. */
  aircraft?: AircraftId;
  /** Uçuş hattı: harita dışındaki varış (null: iki havalimanı arasında). */
  virtual?: string | null;
  /** Hat rengi (`LINE_COLORS` dizini); verilmezse var olan ya da hat numarasına göre sıradaki renk. */
  color?: number;
}

/** Hattın araçlarının okunur adı (iletiler): uçuş hattında uçak türü. */
function fleetName(mode: LineModeId, aircraft?: AircraftId): string {
  return (mode === "air" && isAircraftId(aircraft) ? AIRCRAFT[aircraft].name : LINE_VEHICLES[mode].name).toLocaleLowerCase("tr");
}

export interface ActionResult {
  ok: boolean;
  message: string;
  cost?: number;
  /** İşlem yapıldı ama oyuncunun bilmesi gereken bir sonucu var (ör. ağ bölündü). */
  warning?: string;
}

/** Bir yol kaldırmanın ağın şeklinden çıkan etkisi (bkz. `removalCuts`). */
export interface CutSummary {
  /** Kalan yol ağından kopacak yapılar. */
  buildings: number;
  /** Bu yapılardaki şu anki sakinler ve çalışanlar. */
  residents: number;
  employees: number;
}

export interface RoadRemovalPreview extends RoadRemovalPlan {
  cut: CutSummary;
}

export interface NewGameOptions {
  name: string;
  seed: number;
  size: MapSizeId;
  difficulty: DifficultyId;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `g-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/**
 * Bir oyun oturumu: dünya + bütçe + komutlar. Bütün değişiklikler buradan geçer;
 * her komut önce kuralları denetler, sonra uygular ve olay yayar. Çizim motoru ve
 * arayüz bu olayları dinler; oyun mantığı onlardan habersizdir.
 */
export class Game {
  readonly world: World;
  readonly economy: Economy;
  readonly meta: GameMeta;
  readonly events = new Emitter<GameEvents>();
  /** Şehir simülasyonu: zaman, nüfus, ekonomi, şebekeler, hizmetler. */
  readonly sim: Simulation;
  /** Her değişiklikte artar; otomatik kayıt "değişti mi?" sorusunu buna bakarak yanıtlar. */
  revision = 0;

  constructor(world: World, economy: Economy, meta: GameMeta) {
    this.world = world;
    this.economy = economy;
    this.meta = meta;
    this.sim = new Simulation(world, economy, meta.seed, (type, payload) => this.onSimEvent(type, payload));
  }

  private onSimEvent<K extends keyof SimEvents>(type: K, payload: SimEvents[K]): void {
    this.events.emit(type, payload as GameEvents[K]);
    if (type === "budgetChanged") {
      const p = payload as SimEvents["budgetChanged"];
      this.events.emit("money", { money: p.money, delta: p.delta });
    }
    if (type === "linesChanged") this.events.emit("lines", this.sim.transit.version);
    // Zaman ilerledikçe kayıt da değişir: her oyun saatinde bir kez "değişti" sayılır.
    if (type === "hour") this.touch();
  }

  static create(opts: NewGameOptions): Game {
    const { world } = generateWorld(opts.seed, opts.size);
    const diff = DIFFICULTIES[opts.difficulty];
    const economy = new Economy(diff.money, diff.unlimited);
    return new Game(world, economy, {
      id: newId(),
      name: opts.name.trim() || "Takımadam",
      seed: opts.seed,
      size: opts.size,
      difficulty: opts.difficulty,
      createdAt: Date.now(),
      playTimeSec: 0,
    });
  }

  private touch(): void {
    this.revision++;
    this.events.emit("changed", this.revision);
  }

  private spend(cost: number, label: string, kind: Parameters<Economy["spend"]>[2]): boolean {
    if (!this.economy.spend(cost, label, kind)) return false;
    this.events.emit("money", { money: this.economy.money, delta: -cost });
    return true;
  }

  private refund(amount: number, label: string, kind: Parameters<Economy["refund"]>[2]): void {
    this.economy.refund(amount, label, kind);
    this.events.emit("money", { money: this.economy.money, delta: amount });
  }

  // ───────────── Yapılar ─────────────

  checkBuilding(defId: string, x: number, z: number, rot: Rotation): PlacementCheck {
    const def = getBuildingDef(defId);
    const check = checkPlacement(this.world, def, x, z, rot, this.economy.money, this.economy.unlimited);
    // Ulaşım biçimi henüz açılmamış yapı (ör. kapalı bir raylı sistemin durağı) kurulamaz.
    if (!isBuildingAvailable(def)) return { ...check, ok: false, unaffordable: false, reason: `${def.name} bu sürümde henüz kurulamaz.` };
    return check;
  }

  placeBuilding(defId: string, x: number, z: number, rot: Rotation): ActionResult & { building?: Building } {
    const def = getBuildingDef(defId);
    const check = this.checkBuilding(defId, x, z, rot);
    if (!check.ok) return { ok: false, message: check.reason ?? "Buraya kurulamaz." };
    if (!this.spend(check.total, def.name, "build")) return { ok: false, message: "Bütçe yetersiz." };
    const { building, changed, absorbed } = applyPlacement(this.world, def, check);
    this.sim.onBuildingAdded();
    if (absorbed.power) this.sim.onNetworkChanged("power");
    if (absorbed.water) this.sim.onNetworkChanged("water");
    this.events.emit("terrain", rectExpand(changed, 1));
    this.events.emit("tiles", rectExpand({ x0: changed.x0, z0: changed.z0, x1: changed.x1 - 1, z1: changed.z1 - 1 }, 1));
    const area = { x0: changed.x0, z0: changed.z0, x1: changed.x1 - 1, z1: changed.z1 - 1 };
    if (absorbed.power) this.events.emit("network", { kind: "power", rect: rectExpand(area, 1) });
    if (absorbed.water) this.events.emit("network", { kind: "water", rect: rectExpand(area, 1) });
    this.events.emit("buildingAdded", building);
    this.touch();
    return { ok: true, message: `${def.name} kuruldu.`, cost: check.total, building };
  }

  upgradeCost(b: Building): number | null {
    const def = getBuildingDef(b.defId);
    if (b.level >= maxLevel(def)) return null;
    return def.upgrades[b.level - 1].cost;
  }

  upgradeBuilding(id: number): ActionResult {
    const b = this.world.buildings.get(id);
    if (!b) return { ok: false, message: "Yapı bulunamadı." };
    const def = getBuildingDef(b.defId);
    const cost = this.upgradeCost(b);
    if (cost === null) return { ok: false, message: "Bu yapı en üst seviyede." };
    const up = def.upgrades[b.level - 1];
    if (!this.spend(cost, `${def.name}: ${up.name}`, "upgrade")) return { ok: false, message: "Bütçe yetersiz." };
    b.level++;
    b.spent += cost;
    this.sim.onBuildingChanged(b);
    this.events.emit("buildingChanged", b);
    this.touch();
    return { ok: true, message: `${def.name} yükseltildi: ${up.name}.`, cost };
  }

  demolishRefund(b: Building): number {
    return Math.round(b.spent * BALANCE.demolishRefund);
  }

  demolishBuilding(id: number): ActionResult {
    const b = this.world.buildings.get(id);
    if (!b) return { ok: false, message: "Yapı bulunamadı." };
    if (!this.world.regions[this.world.region[this.world.idx(b.x, b.z)]]?.unlocked) {
      return { ok: false, message: "Bu ada henüz keşfedilmedi." };
    }
    const def = getBuildingDef(b.defId);
    const refund = this.demolishRefund(b);
    removeBuilding(this.world, b);
    const people = this.sim.onBuildingRemoved(b);
    this.refund(refund, `${def.name} yıkıldı`, "demolish");
    this.events.emit("buildingRemoved", b);
    this.events.emit("tiles", { x0: b.x - 1, z0: b.z - 1, x1: b.x + b.w, z1: b.z + b.d });
    this.touch();
    let note = "";
    if (people.moved > 0) note += ` ${people.moved} sakin adadaki başka konutlara taşındı.`;
    if (people.departed > 0) note += ` ${people.departed} sakin yer bulamayıp şehirden ayrıldı.`;
    return { ok: true, message: `${def.name} yıkıldı, ${formatMoney(refund)} iade edildi.${note}`, cost: -refund };
  }

  // ───────────── Yollar ─────────────

  planRoad(ax: number, az: number, bx: number, bz: number, type: RoadTypeId = DEFAULT_ROAD_TYPE): RoadPlan {
    return planRoad(this.world, roadPath(ax, az, bx, bz), this.economy.money, this.economy.unlimited, type);
  }

  buildRoad(ax: number, az: number, bx: number, bz: number, type: RoadTypeId = DEFAULT_ROAD_TYPE): ActionResult {
    const plan = this.planRoad(ax, az, bx, bz, type);
    if (!plan.ok) return { ok: false, message: plan.reason ?? "Yol kurulamaz." };
    const def = roadTypeDef(type);
    const parts: string[] = [];
    if (plan.newTiles) parts.push(`${plan.newTiles} kare`);
    if (plan.changedTiles) parts.push(`${plan.changedTiles} kare dönüşüm`);
    if (plan.cost > 0 && !this.spend(plan.cost, `${def.name} (${parts.join(", ")})`, "road")) return { ok: false, message: "Bütçe yetersiz." };
    const rect = applyRoad(this.world, plan);
    this.sim.onRoadsChanged();
    if (rect) {
      this.events.emit("roads", rectExpand(rect, 1));
      this.events.emit("tiles", rect);
    }
    this.touch();
    const name = def.name.toLocaleLowerCase("tr");
    const message =
      plan.newTiles && plan.changedTiles
        ? `${plan.newTiles} kare ${name} yapıldı, ${plan.changedTiles} kare yol ${name} oldu.`
        : plan.newTiles
          ? `${plan.newTiles} kare ${name} yapıldı.`
          : `${plan.changedTiles} kare yol ${name} oldu.`;
    const lost = plan.entranceLost.length;
    const warning = lost ? `${def.name} yapılara giriş vermez: ${lost} yapının yol bağlantısı koptu.` : undefined;
    return { ok: true, message, cost: plan.cost, warning };
  }

  planBridge(ax: number, az: number, bx: number, bz: number, bridgeType: BridgeTypeId = DEFAULT_BRIDGE_TYPE, roadType: RoadTypeId = DEFAULT_ROAD_TYPE): BridgePlan {
    return planBridge(this.world, ax, az, bx, bz, bridgeType, roadType, this.economy.money, this.economy.unlimited);
  }

  buildBridge(ax: number, az: number, bx: number, bz: number, bridgeType: BridgeTypeId = DEFAULT_BRIDGE_TYPE, roadType: RoadTypeId = DEFAULT_ROAD_TYPE): ActionResult {
    const plan = this.planBridge(ax, az, bx, bz, bridgeType, roadType);
    if (!plan.ok) return { ok: false, message: plan.reason ?? "Köprü kurulamaz." };
    const def = BRIDGE_TYPES[bridgeType];
    if (!this.spend(plan.cost, `${def.name} (${plan.span} kare)`, "bridge")) return { ok: false, message: "Bütçe yetersiz." };
    const rect = applyBridge(this.world, plan);
    this.sim.onRoadsChanged();
    if (rect) {
      this.events.emit("roads", rectExpand(rect, 1));
      this.events.emit("tiles", rect);
    }
    this.touch();
    return { ok: true, message: `${def.name} kuruldu: ${plan.span} karelik açıklık.`, cost: plan.cost };
  }

  planRoadRemoval(ax: number, az: number, bx: number, bz: number): RoadRemovalPreview {
    const plan = planRoadRemoval(this.world, roadPath(ax, az, bx, bz));
    return { ...plan, cut: this.cutSummary(plan.tiles) };
  }

  /** Kaldırılacak kareler yol ağını bölerse kalan ağdan kopacak yapılar (ağın şeklinden). */
  private cutSummary(tiles: readonly { x: number; z: number }[]): CutSummary {
    const out: CutSummary = { buildings: 0, residents: 0, employees: 0 };
    if (!tiles.length) return out;
    const net = this.sim.transport;
    const ids = removalCuts(
      this.world,
      net.graph,
      tiles.map((t) => this.world.idx(t.x, t.z)),
      (id) => net.accessOf(id),
    );
    for (const id of ids) {
      const s = this.sim.city.sims.get(id);
      out.buildings++;
      if (s) {
        out.residents += s.occupants;
        out.employees += s.employees;
      }
    }
    return out;
  }

  removeRoads(ax: number, az: number, bx: number, bz: number): ActionResult {
    const plan = this.planRoadRemoval(ax, az, bx, bz);
    if (!plan.tiles.length) return { ok: false, message: "Bu güzergâhta kaldırılacak yol yok." };
    const servedBefore = this.servedLines();
    const rect = applyRoadRemoval(this.world, plan);
    this.sim.onRoadsChanged();
    const label = plan.bridgeTiles ? `Yol ve köprü kaldırıldı (${plan.tiles.length} kare)` : `Yol kaldırıldı (${plan.tiles.length} kare)`;
    this.refund(plan.refund, label, plan.bridgeTiles ? "bridge" : "road");
    if (rect) {
      this.events.emit("roads", rectExpand(rect, 1));
      this.events.emit("tiles", rect);
    }
    this.touch();
    const bridge = plan.bridgeTiles ? ` (${plan.bridgeTiles} karesi köprü)` : "";
    // Hatlar ve rotalar yeni ağda hemen yeniden çözülür; güzergâhı kalmayan hatlar bildirilir.
    const served = this.servedLines();
    const lost = [...servedBefore].filter((id) => !served.has(id));
    const warnings: string[] = [];
    if (plan.cut.buildings) {
      const people = plan.cut.residents ? `, ${plan.cut.residents} sakin` : "";
      warnings.push(`Yol ağı bölündü: ${plan.cut.buildings} yapı${people} kalan ağdan koptu.`);
    }
    if (lost.length) {
      const names = lost.map((id) => this.sim.transit.lineOf(id)?.name ?? `#${id}`).join(", ");
      warnings.push(`${lost.length === 1 ? "Bir hat" : `${lost.length} hat`} güzergâhını yitirdi ve çalışmıyor: ${names}.`);
    }
    return { ok: true, message: `${plan.tiles.length} kare yol kaldırıldı${bridge}.`, cost: -plan.refund, warning: warnings.join(" ") || undefined };
  }

  // ───────────── Raylar ve metro tünelleri ─────────────

  /** Ray güzergâhı önizlemesi: kare kare denetim, köprü ve geçitler, maliyet. */
  planTrack(ax: number, az: number, bx: number, bz: number, type: TrackTypeId): TrackPlan {
    const plan = planTrack(this.world, preferredTrackPath(this.world, type, ax, az, bx, bz), type, this.economy.money, this.economy.unlimited);
    // Ulaşım biçimi henüz açılmamış ray türü döşenemez.
    if (!isTrackAvailable(type)) return { ...plan, ok: false, unaffordable: false, reason: `${trackTypeDef(type)?.name ?? "Bu ray"} bu sürümde henüz döşenemez.` };
    return plan;
  }

  buildTrack(ax: number, az: number, bx: number, bz: number, type: TrackTypeId): ActionResult {
    const plan = this.planTrack(ax, az, bx, bz, type);
    if (!plan.ok) return { ok: false, message: plan.reason ?? "Ray döşenemez." };
    const def = trackTypeDef(type)!;
    const parts: string[] = [];
    if (plan.newTiles) parts.push(`${plan.newTiles} kare`);
    if (plan.changedTiles) parts.push(`${plan.changedTiles} kare dönüşüm`);
    if (plan.bridgeTiles) parts.push(`${plan.bridgeTiles} karesi köprü`);
    if (plan.viaductTiles) parts.push(`${plan.viaductTiles} karesi yol üstü geçit`);
    const what = parts.join(", ") || "bağlantı";
    if (plan.cost > 0 && !this.spend(plan.cost, `${def.name} (${what})`, "rail")) return { ok: false, message: "Bütçe yetersiz." };
    const rect = applyTrack(this.world, plan);
    this.sim.onTracksChanged(plan.treesCleared > 0);
    if (rect) {
      this.events.emit("tracks", { level: plan.level, rect: rectExpand(rect, 1) });
      if (plan.level === 0) this.events.emit("tiles", rect);
    }
    this.touch();
    const message = plan.newTiles || plan.changedTiles ? `${def.name} döşendi: ${what}.` : `${def.name} bağlandı.`;
    return { ok: true, message, cost: plan.cost };
  }

  /** Kaldırma önizlemesi: yalnızca seçilen düzey (0: yüzey rayı, 1: metro tüneli). */
  planTrackRemoval(ax: number, az: number, bx: number, bz: number, level: TrackLevel): TrackRemovalPlan {
    return planTrackRemoval(this.world, trackPath(ax, az, bx, bz), level);
  }

  removeTrack(ax: number, az: number, bx: number, bz: number, level: TrackLevel): ActionResult {
    const plan = this.planTrackRemoval(ax, az, bx, bz, level);
    const what = level === 1 ? "tünel" : "ray";
    if (!plan.tiles.length) return { ok: false, message: `Bu güzergâhta kaldırılacak ${what} yok.` };
    const servedBefore = this.servedLines();
    const rect = applyTrackRemoval(this.world, plan);
    this.sim.onTracksChanged();
    const bridge = plan.bridgeTiles ? ` (${plan.bridgeTiles} karesi köprü)` : "";
    this.refund(plan.refund, `${level === 1 ? "Metro tüneli" : "Ray"} kaldırıldı (${plan.tiles.length} kare)`, "rail");
    if (rect) {
      this.events.emit("tracks", { level, rect });
      if (level === 0) this.events.emit("tiles", rect);
    }
    this.touch();
    const served = this.servedLines();
    const lost = [...servedBefore].filter((id) => !served.has(id));
    const warning = lost.length
      ? `${lost.length === 1 ? "Bir hat" : `${lost.length} hat`} güzergâhını yitirdi ve çalışmıyor: ${lost.map((id) => this.sim.transit.lineOf(id)?.name ?? `#${id}`).join(", ")}.`
      : undefined;
    return { ok: true, message: `${plan.tiles.length} kare ${what} kaldırıldı${bridge}.`, cost: -plan.refund, warning };
  }

  /** Şu an güzergâhı çözülebilen (çalışan) hatlar. */
  private servedLines(): Set<number> {
    const out = new Set<number>();
    for (const [id, plan] of this.sim.transit.plans()) if (plan.ok) out.add(id);
    return out;
  }

  // ───────────── Elektrik hattı ve su borusu ─────────────

  planNetwork(kind: NetworkKind, ax: number, az: number, bx: number, bz: number): NetworkPlan {
    return planNetwork(this.world, kind, roadPath(ax, az, bx, bz), this.economy.money, this.economy.unlimited);
  }

  buildNetwork(kind: NetworkKind, ax: number, az: number, bx: number, bz: number): ActionResult {
    const plan = this.planNetwork(kind, ax, az, bx, bz);
    if (!plan.ok) return { ok: false, message: plan.reason ?? "Buraya döşenemez." };
    const name = NETWORK_NAMES[kind];
    if (!this.spend(plan.cost, `${name} (${plan.newTiles} kare)`, "network")) return { ok: false, message: "Bütçe yetersiz." };
    const rect = applyNetwork(this.world, plan);
    this.sim.onNetworkChanged(kind);
    if (rect) this.events.emit("network", { kind, rect: rectExpand(rect, 1) });
    this.touch();
    return { ok: true, message: `${plan.newTiles} kare ${name.toLocaleLowerCase("tr")} döşendi.`, cost: plan.cost };
  }

  planNetworkRemoval(kind: NetworkKind, ax: number, az: number, bx: number, bz: number): NetworkRemovalPlan {
    return planNetworkRemoval(this.world, kind, roadPath(ax, az, bx, bz));
  }

  removeNetwork(kind: NetworkKind, ax: number, az: number, bx: number, bz: number): ActionResult {
    const plan = this.planNetworkRemoval(kind, ax, az, bx, bz);
    const name = NETWORK_NAMES[kind];
    if (!plan.tiles.length) return { ok: false, message: `Bu güzergâhta kaldırılacak ${name.toLocaleLowerCase("tr")} yok.` };
    const rect = applyNetworkRemoval(this.world, plan);
    this.sim.onNetworkChanged(kind);
    this.refund(plan.refund, `${name} kaldırıldı (${plan.tiles.length} kare)`, "network");
    if (rect) this.events.emit("network", { kind, rect: rectExpand(rect, 1) });
    this.touch();
    return { ok: true, message: `${plan.tiles.length} kare ${name.toLocaleLowerCase("tr")} kaldırıldı.`, cost: -plan.refund };
  }

  // ───────────── Toplu taşıma hatları ─────────────

  private draftLine(d: LineDraft, base?: TransitLine): TransitLine {
    const hours = normalizeServiceHours(d.firstHour ?? base?.firstHour ?? DEFAULT_SCHEDULE.firstHour, d.lastHour ?? base?.lastHour ?? DEFAULT_SCHEDULE.lastHour);
    const line: TransitLine = {
      id: base?.id ?? 0,
      mode: d.mode,
      name: (d.name ?? base?.name ?? "").trim().slice(0, 40) || `${MODES[d.mode].name} hattı ${this.sim.transit.nextLineId}`,
      stops: [...d.stops],
      loop: d.loop,
      headway: normalizeHeadway(d.headway ?? base?.headway ?? TRANSIT.defaultHeadway[d.mode], d.mode),
      waypoints: (d.waypoints ?? base?.waypoints ?? []).map((w) => [...w]),
      color: lineColorIndex(d.color ?? base?.color ?? nextLineColor(this.sim.transit.nextLineId)),
      firstHour: hours.firstHour,
      lastHour: hours.lastHour,
      nightHeadway: lineNightHeadway(d.mode, d.nightHeadway ?? base?.nightHeadway ?? 0),
      vehicles: normalizeVehicles(d.vehicles ?? base?.vehicles ?? 0, d.mode),
    };
    if (d.mode === "air") {
      const aircraft = d.aircraft ?? base?.aircraft;
      if (isAircraftId(aircraft)) line.aircraft = aircraft;
      const virtual = d.virtual === null ? undefined : (d.virtual ?? base?.virtual);
      if (virtual) line.virtual = virtual;
    }
    fitWaypoints(line);
    return line;
  }

  /** Hat taslağının o anki dünyadaki çözümü (güzergâh, süre, araç; sorunlar). */
  previewLine(d: LineDraft, editing?: number): LinePlan {
    this.sim.ensureFresh();
    const base = editing !== undefined ? (this.sim.transit.lineOf(editing) ?? undefined) : undefined;
    return this.sim.transit.planDraft(this.draftLine(d, base));
  }

  /** Feribot ara noktası olabilir mi: feribotun geçebildiği deniz karesi. */
  seaNavigable(x: number, z: number): boolean {
    if (!this.world.inBounds(x, z)) return false;
    return this.sim.transit.sea.isNavigable(this.world.idx(x, z));
  }

  /** Durak seçimi için: yapı bu hat türüne durak olabilir mi (değilse neden). */
  stopProblem(mode: LineModeId, id: number): string | null {
    const b = this.world.buildings.get(id);
    if (!b) return "Yapı bulunamadı.";
    if (isStopFor(mode, b.defId)) return null;
    if (mode === "bus") return "Otobüs hattına yalnızca otobüs durakları eklenebilir.";
    if (mode === "ferry") return "Feribot hattına yalnızca feribot terminalleri eklenebilir.";
    if (mode === "air") return "Uçuş hattına yalnızca bölgesel havalimanı ya da yolcu terminali eklenebilir.";
    const names = MODES[mode].stopBuildings.map((s) => getBuildingDef(s).name.toLocaleLowerCase("tr"));
    return `${MODES[mode].name} hattına yalnızca şu yapılar durak olabilir: ${names.join(", ")}.`;
  }

  /** Araç satın alınacaksa depoda (uçakta ana üsteki apronda) yeri olmalı (yer yoksa araç çalışamaz; para boşa gider). */
  fleetProblem(plan: LinePlan, vehicles: number): string | null {
    if (plan.line.mode === "air") {
      if (!plan.air) return null;
      const room = plan.air.room;
      return vehicles > room ? `Ana üsteki apronda bu hat için yalnızca ${room} uçaklık park yeri var: önce park yeri kur ya da uçak sayısını azalt.` : null;
    }
    if (!isRailMode(plan.line.mode) || !plan.rail) return null;
    const room = plan.rail.room;
    return vehicles > room ? `Depolarda bu hat için yalnızca ${room} araçlık yer var: önce depo kur ya da araç sayısını azalt.` : null;
  }

  createLine(d: LineDraft): ActionResult & { line?: TransitLine } {
    const transit = this.sim.transit;
    if (!MODES[d.mode].available) return { ok: false, message: `${MODES[d.mode].name} hattı bu sürümde henüz kurulamaz.` };
    if (transit.lines.length >= TRANSIT.maxLines) return { ok: false, message: `En fazla ${TRANSIT.maxLines} hat kurulabilir.` };
    for (const id of d.stops) {
      const p = this.stopProblem(d.mode, id);
      if (p) return { ok: false, message: p };
    }
    if (d.mode === "air" && !isAircraftId(d.aircraft)) return { ok: false, message: "Uçak türünü seç." };
    const plan = this.previewLine(d);
    if (!plan.ok) return { ok: false, message: plan.problems[0] ?? "Hat kurulamaz." };
    const draft = this.draftLine(d);
    const fleet = this.fleetProblem(plan, draft.vehicles);
    if (fleet) return { ok: false, message: fleet };
    const vname = fleetName(draft.mode, draft.aircraft);
    const price = fleetChangeCost(draft.mode, 0, draft.vehicles, draft.aircraft);
    if (price > 0 && !this.spend(price, `${draft.name}: ${draft.vehicles} ${vname}`, "vehicles")) return { ok: false, message: "Bütçe yetersiz." };
    const { id: _id, ...fields } = draft;
    const line = transit.addLine(fields);
    this.sim.onLinesChanged();
    this.events.emit("lines", transit.version);
    this.touch();
    if (hasOwnedFleet(line.mode)) {
      const hw = Math.round(plan.headway * 10) / 10;
      const working = line.mode === "air" ? `${plan.vehicles} uçak uçuyor` : `${plan.vehicles} araç çalışıyor`;
      return {
        ok: true,
        message: `${line.name} kuruldu: ${line.vehicles} ${vname} alındı (${formatMoney(price)}), ${working}, ${formatNumber(hw, 1)} dakikada bir sefer.`,
        line,
        cost: price,
        warning: plan.warnings.join(" ") || undefined,
      };
    }
    return { ok: true, message: `${line.name} kuruldu: ${plan.vehicles} ${vname}, ${line.headway} dakikada bir sefer.`, line };
  }

  updateLine(id: number, d: Partial<LineDraft>): ActionResult {
    const transit = this.sim.transit;
    const cur = transit.lineOf(id);
    if (!cur) return { ok: false, message: "Hat bulunamadı." };
    const merged: LineDraft = {
      mode: cur.mode,
      name: d.name ?? cur.name,
      stops: d.stops ?? cur.stops,
      loop: d.loop ?? cur.loop,
      headway: d.headway ?? cur.headway,
      waypoints: d.waypoints ?? cur.waypoints,
      firstHour: d.firstHour ?? cur.firstHour,
      lastHour: d.lastHour ?? cur.lastHour,
      nightHeadway: d.nightHeadway ?? cur.nightHeadway,
      vehicles: d.vehicles ?? cur.vehicles,
      aircraft: d.aircraft ?? cur.aircraft,
      virtual: d.virtual === undefined ? (cur.virtual ?? null) : d.virtual,
      color: d.color ?? cur.color,
    };
    const owned = hasOwnedFleet(cur.mode);
    const wantVehicles = normalizeVehicles(merged.vehicles, cur.mode);
    if (owned && d.vehicles !== undefined && wantVehicles < 1) {
      return { ok: false, message: cur.mode === "air" ? "Hatta en az bir uçak kalmalı (hattı kaldırmak için Hattı kaldır)." : "Hatta en az bir araç kalmalı (hattı kaldırmak için Hattı kaldır)." };
    }
    if (cur.mode === "air" && d.aircraft !== undefined && !isAircraftId(d.aircraft)) return { ok: false, message: "Uçak türü bulunamadı." };
    // Uçak türü değişirse eski uçaklar satılır, yenileri alınır.
    const typeChange = cur.mode === "air" && d.aircraft !== undefined && d.aircraft !== cur.aircraft;
    const buying = owned && (wantVehicles > cur.vehicles || typeChange);
    if (d.stops || d.loop !== undefined || d.waypoints || buying || d.virtual !== undefined) {
      for (const sid of merged.stops) {
        const p = this.stopProblem(cur.mode, sid);
        if (p) return { ok: false, message: p };
      }
      const plan = this.previewLine(merged, id);
      if (!plan.ok) return { ok: false, message: plan.problems[0] ?? "Hat bu duraklarla çalışamaz." };
      if (buying) {
        const fleet = this.fleetProblem(plan, wantVehicles);
        if (fleet) return { ok: false, message: fleet };
      }
    }
    const draft = this.draftLine(merged, cur);
    // Araç alımı ya da satışı (raylı ve uçuş hattı): fark kadar ödenir ya da kısmen iade edilir.
    const delta = draft.vehicles - cur.vehicles;
    const vname = fleetName(cur.mode, cur.aircraft);
    if (typeChange) {
      const newName = fleetName("air", draft.aircraft);
      const cost = lineFleetCost("air", cur, draft);
      const label = `${draft.name}: ${cur.vehicles} ${vname} satıldı, ${draft.vehicles} ${newName} alındı`;
      if (cost > 0 && !this.spend(cost, label, "vehicles")) return { ok: false, message: "Bütçe yetersiz." };
      transit.updateLine(id, { name: draft.name, stops: draft.stops, headway: draft.headway, firstHour: draft.firstHour, lastHour: draft.lastHour, vehicles: draft.vehicles, aircraft: draft.aircraft, virtual: draft.virtual, color: draft.color });
      if (cost < 0) this.refund(-cost, label, "vehicles");
      this.sim.onLinesChanged();
      this.events.emit("lines", transit.version);
      this.touch();
      return { ok: true, message: `${label} (${cost >= 0 ? `${formatMoney(cost)} ödendi` : `${formatMoney(-cost)} iade edildi`}).`, cost };
    }
    let cost = fleetChangeCost(cur.mode, cur.vehicles, draft.vehicles, cur.aircraft);
    if (delta > 0 && !this.spend(cost, `${draft.name}: ${delta} ${vname} alındı`, "vehicles")) return { ok: false, message: "Bütçe yetersiz." };
    transit.updateLine(id, {
      name: draft.name,
      stops: draft.stops,
      loop: draft.loop,
      headway: draft.headway,
      waypoints: draft.waypoints,
      firstHour: draft.firstHour,
      lastHour: draft.lastHour,
      nightHeadway: draft.nightHeadway,
      vehicles: draft.vehicles,
      aircraft: draft.aircraft,
      virtual: draft.virtual,
      color: draft.color,
    });
    if (delta < 0) this.refund(-cost, `${draft.name}: ${-delta} ${vname} satıldı`, "vehicles");
    else if (delta === 0) cost = 0;
    this.sim.onLinesChanged();
    this.events.emit("lines", transit.version);
    this.touch();
    if (delta > 0) return { ok: true, message: `${draft.name}: ${delta} ${vname} alındı (${formatMoney(cost)}).`, cost };
    if (delta < 0) return { ok: true, message: `${draft.name}: ${-delta} ${vname} satıldı, ${formatMoney(-cost)} iade edildi.`, cost };
    return { ok: true, message: `${draft.name} güncellendi.` };
  }

  deleteLine(id: number): ActionResult {
    const transit = this.sim.transit;
    const line = transit.lineOf(id);
    if (!line || !transit.removeLine(id)) return { ok: false, message: "Hat bulunamadı." };
    // Raylı ve uçuş hattının araçları satılır (alış fiyatının bir kısmı iade).
    const back = -fleetChangeCost(line.mode, line.vehicles, 0, line.aircraft);
    if (back > 0) this.refund(back, `${line.name}: ${line.vehicles} ${fleetName(line.mode, line.aircraft)} satıldı`, "vehicles");
    this.sim.onLinesChanged();
    this.events.emit("lines", transit.version);
    this.touch();
    return back > 0 ? { ok: true, message: `${line.name} kaldırıldı, araçları ${formatMoney(back)} karşılığında satıldı.`, cost: -back } : { ok: true, message: `${line.name} kaldırıldı.` };
  }

  setFare(mode: LineModeId, fare: number): void {
    this.sim.transit.setFare(mode, fare);
    this.sim.onLinesChanged();
    this.events.emit("lines", this.sim.transit.version);
    this.touch();
  }

  // ───────────── Vergiler ─────────────

  setTaxes(t: { residential?: number; commercial?: number }): void {
    this.sim.setTaxes(t);
    this.touch();
  }

  // ───────────── Arazi ─────────────

  previewBrush(input: BrushInput): BrushResult {
    return runBrush(this.world, input, this.economy.money, this.economy.unlimited, false);
  }

  applyBrush(input: BrushInput, label: string): BrushResult {
    const preview = runBrush(this.world, input, this.economy.money, this.economy.unlimited, false);
    if (!preview.ok) return preview;
    if (!this.spend(preview.cost, label, "terrain")) return { ...preview, ok: false, reason: "Bütçe yetersiz." };
    const result = runBrush(this.world, input, Infinity, true, true);
    this.sim.onSurroundingsChanged();
    if (result.vertexRect) this.events.emit("terrain", rectExpand(result.vertexRect, 1));
    if (result.tileRect) this.events.emit("tiles", rectExpand(result.tileRect, 1));
    this.touch();
    return { ...result, cost: preview.cost };
  }

  // ───────────── Bölgeler ─────────────

  regionStats(id: number): RegionStats {
    return regionStats(this.world, id);
  }

  unlockRegion(id: number): ActionResult {
    const region = this.world.regions[id];
    if (!region) return { ok: false, message: "Bölge bulunamadı." };
    if (region.unlocked) return { ok: false, message: "Bu ada zaten senin." };
    if (!this.spend(region.unlockCost, `${region.name} keşfedildi`, "region")) {
      return { ok: false, message: "Bütçe yetersiz." };
    }
    region.unlocked = true;
    this.events.emit("region", region);
    this.touch();
    return { ok: true, message: `${region.name} artık senin. Kıyılarına yerleşebilirsin.`, cost: region.unlockCost };
  }

  // ───────────── Sorgular ─────────────

  defOf(b: Building): BuildingDef {
    return getBuildingDef(b.defId);
  }

  buildingCount(): number {
    return this.world.buildings.size;
  }
}
