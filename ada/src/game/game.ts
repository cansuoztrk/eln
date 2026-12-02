import { getBuildingDef, maxLevel, type BuildingDef } from "./catalog/buildings";
import { Emitter } from "./core/emitter";
import { rectExpand, type Rect, type Rotation } from "./core/math";
import { DIFFICULTIES, type DifficultyId } from "./economy/balance";
import { Economy, formatMoney } from "./economy/economy";
import { applyNetwork, applyNetworkRemoval, planNetwork, planNetworkRemoval, type NetworkPlan, type NetworkRemovalPlan } from "./rules/networks";
import { applyPlacement, checkPlacement, removeBuilding, type PlacementCheck } from "./rules/placement";
import { applyRoad, applyRoadRemoval, planRoad, planRoadRemoval, roadPath, type RoadPlan, type RoadRemovalPlan } from "./rules/roads";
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
  buildingAdded: Building;
  buildingRemoved: Building;
  buildingChanged: Building;
  money: { money: number; delta: number };
  region: Region;
  /** Kaydedilmemiş bir değişiklik oldu. */
  changed: number;
} & SimEvents;

export interface ActionResult {
  ok: boolean;
  message: string;
  cost?: number;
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
    return checkPlacement(this.world, getBuildingDef(defId), x, z, rot, this.economy.money, this.economy.unlimited);
  }

  placeBuilding(defId: string, x: number, z: number, rot: Rotation): ActionResult & { building?: Building } {
    const def = getBuildingDef(defId);
    const check = checkPlacement(this.world, def, x, z, rot, this.economy.money, this.economy.unlimited);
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

  planRoad(ax: number, az: number, bx: number, bz: number): RoadPlan {
    return planRoad(this.world, roadPath(ax, az, bx, bz), this.economy.money, this.economy.unlimited);
  }

  buildRoad(ax: number, az: number, bx: number, bz: number): ActionResult {
    const plan = this.planRoad(ax, az, bx, bz);
    if (!plan.ok) return { ok: false, message: plan.reason ?? "Yol kurulamaz." };
    if (!this.spend(plan.cost, `Yol (${plan.newTiles} kare)`, "road")) return { ok: false, message: "Bütçe yetersiz." };
    const rect = applyRoad(this.world, plan);
    this.sim.onSurroundingsChanged();
    if (rect) {
      this.events.emit("roads", rectExpand(rect, 1));
      this.events.emit("tiles", rect);
    }
    this.touch();
    return { ok: true, message: `${plan.newTiles} kare yol yapıldı.`, cost: plan.cost };
  }

  planRoadRemoval(ax: number, az: number, bx: number, bz: number): RoadRemovalPlan {
    return planRoadRemoval(this.world, roadPath(ax, az, bx, bz));
  }

  removeRoads(ax: number, az: number, bx: number, bz: number): ActionResult {
    const plan = this.planRoadRemoval(ax, az, bx, bz);
    if (!plan.tiles.length) return { ok: false, message: "Bu güzergâhta kaldırılacak yol yok." };
    const rect = applyRoadRemoval(this.world, plan);
    this.sim.onSurroundingsChanged();
    this.refund(plan.refund, `Yol kaldırıldı (${plan.tiles.length} kare)`, "road");
    if (rect) this.events.emit("roads", rectExpand(rect, 1));
    this.touch();
    return { ok: true, message: `${plan.tiles.length} kare yol kaldırıldı.`, cost: -plan.refund };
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
