import type { Engine, PickResult } from "../engine/Engine";
import type { GhostState } from "../engine/overlays/GhostBuilding";
import type { OverlayTile } from "../engine/overlays/TileOverlay";
import { getBuildingDef, type BuildingDef } from "../game/catalog/buildings";
import type { Rotation } from "../game/core/math";
import { formatMoney } from "../game/economy/economy";
import type { ActionResult, Game } from "../game/game";
import { anchorFromCenter, autoRotation, buildingSeed, frontTiles, type PlacementCheck } from "../game/rules/placement";
import { networkTileCost, networkTileProblem } from "../game/rules/networks";
import { roadTileProblem } from "../game/rules/roads";
import { NETWORK_NAMES, type NetworkKind } from "../game/sim/networks";
import type { BrushInput, TerrainOp } from "../game/rules/terrainTools";
import { BIOME_NAMES } from "../game/world/terrain";
import type { Settings } from "../persistence/settings";
import { useUI, type CursorHint, type ToolId } from "../store/ui";

/** İşaretçi bilgisi: tuvale göre CSS pikseli. */
export interface PointerInfo {
  px: number;
  py: number;
  pointerType: string;
  shift: boolean;
}

/** Araçların oturumdan istediği her şey. */
export interface ToolHost {
  readonly game: Game;
  readonly engine: Engine;
  settings(): Settings;
  pick(p: PointerInfo, withBuildings: boolean): PickResult;
  selectBuilding(id: number | null): void;
  selectRegion(id: number | null): void;
  setTool(id: ToolId): void;
  /** İşlem sonucunu oyuncuya bildirir (uçan tutar, uyarı). */
  report(res: ActionResult, at: { px: number; py: number } | null, quiet?: boolean): void;
  setCursor(css: string): void;
}

export interface Tool {
  readonly id: ToolId;
  /** true: sol tuşla sürükleme araca gider (yol çizme, fırça); false: kamerayı kaydırır. */
  readonly drags: boolean;
  enter(): void;
  exit(): void;
  /** İmleç hareketi (fare). null: imleç tuvalden çıktı. */
  hover(p: PointerInfo | null): void;
  click(p: PointerInfo): void;
  dragStart(p: PointerInfo): void;
  dragMove(p: PointerInfo): void;
  dragEnd(p: PointerInfo, cancelled: boolean): void;
  /** Esc/sağ tık: araç kendi içinde bir şeyi iptal ettiyse true. */
  cancel(): boolean;
  /** Dünya ya da seçenekler değişti: önizlemeyi yenile. */
  refresh(): void;
  tick(dt: number): void;
}

const OK = "#6ff0b8";
const BAD = "#ff6b5b";
const WARN = "#ffb347";
const NEUTRAL = "#e9f3ff";

function hint(p: PointerInfo, h: Omit<CursorHint, "x" | "y">): void {
  useUI.setState({ hint: { ...h, x: p.px, y: p.py } });
}

function clearHint(): void {
  if (useUI.getState().hint) useUI.setState({ hint: null });
}

abstract class BaseTool implements Tool {
  abstract readonly id: ToolId;
  readonly drags: boolean = false;
  protected last: PointerInfo | null = null;
  constructor(protected readonly host: ToolHost) {}
  protected get game(): Game {
    return this.host.game;
  }
  protected get engine(): Engine {
    return this.host.engine;
  }
  enter(): void {}
  exit(): void {
    this.engine.setToolTiles([]);
    this.engine.setHoverTiles([]);
    clearHint();
  }
  hover(p: PointerInfo | null): void {
    this.last = p;
  }
  click(_p: PointerInfo): void {}
  dragStart(_p: PointerInfo): void {}
  dragMove(_p: PointerInfo): void {}
  dragEnd(_p: PointerInfo, _cancelled: boolean): void {}
  cancel(): boolean {
    return false;
  }
  refresh(): void {
    if (this.last) this.hover(this.last);
  }
  tick(_dt: number): void {}
}

// ───────────── Seçim ─────────────

export class SelectTool extends BaseTool {
  readonly id = "select" as const;
  private hoverId = 0;

  override exit(): void {
    super.exit();
    this.setHover(0);
  }

  private setHover(id: number): void {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.engine.setHoverBuilding(id);
    this.host.setCursor(id ? "pointer" : "default");
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (!p) {
      this.setHover(0);
      clearHint();
      return;
    }
    const r = this.host.pick(p, true);
    const id = r.buildingId ?? 0;
    this.setHover(id);
    const w = this.game.world;
    if (id) {
      const b = w.buildings.get(id);
      if (b) {
        const def = getBuildingDef(b.defId);
        hint(p, { title: def.name, lines: [`Seviye ${b.level} · ayrıntı için tıkla`], cost: null, tone: "info" });
        return;
      }
    }
    if (r.tile) {
      const region = w.regionAt(r.tile.x, r.tile.z);
      if (region && !region.unlocked) {
        hint(p, { title: region.name, lines: ["Keşfedilmemiş ada · bilgi için tıkla"], cost: null, tone: "info" });
        return;
      }
    }
    clearHint();
  }

  override click(p: PointerInfo): void {
    const r = this.host.pick(p, true);
    if (r.buildingId) {
      this.host.selectBuilding(r.buildingId);
      return;
    }
    if (r.tile) {
      const region = this.game.world.regionAt(r.tile.x, r.tile.z);
      if (region && !region.unlocked) {
        this.host.selectRegion(region.id);
        return;
      }
    }
    this.host.selectBuilding(null);
    this.host.selectRegion(null);
  }
}

// ───────────── Yapı yerleştirme ─────────────

export class BuildTool extends BaseTool {
  readonly id = "build" as const;
  private center: { x: number; z: number } | null = null;
  private check: PlacementCheck | null = null;
  /** Oyuncu R ile döndürdüyse otomatik yönlendirme bu yapı için kapanır. */
  private manualRot = false;
  private defId: string | null = null;

  override enter(): void {
    this.manualRot = false;
    this.defId = useUI.getState().buildDefId;
    this.host.setCursor("crosshair");
  }

  override exit(): void {
    super.exit();
    this.engine.hideGhost();
    this.center = null;
    this.check = null;
    useUI.setState({ pending: null });
  }

  private def(): BuildingDef | null {
    const id = useUI.getState().buildDefId;
    if (id !== this.defId) {
      this.defId = id;
      this.manualRot = false;
    }
    return id ? getBuildingDef(id) : null;
  }

  rotate(): void {
    const s = useUI.getState();
    useUI.setState({ buildRot: ((s.buildRot + 1) % 4) as Rotation });
    this.manualRot = true;
    this.update();
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (!p) {
      if (useUI.getState().pending) return;
      this.engine.hideGhost();
      this.engine.setToolTiles([]);
      clearHint();
      this.center = null;
      return;
    }
    const r = this.host.pick(p, false);
    if (!r.tile) {
      this.engine.hideGhost();
      this.engine.setToolTiles([]);
      const def = this.def();
      if (def) hint(p, { title: def.name, lines: ["Haritanın dışında."], cost: null, tone: "error" });
      this.center = null;
      return;
    }
    this.center = r.tile;
    this.update();
  }

  /** Önizlemeyi (hayalet yapı, alan, maliyet) yeniden hesaplar. */
  update(): void {
    const def = this.def();
    const c = this.center;
    if (!def || !c) return;
    const world = this.game.world;
    let rot = useUI.getState().buildRot;
    if (this.host.settings().autoRotate && !this.manualRot) {
      const auto = autoRotation(world, def, c.x, c.z, rot);
      if (auto !== rot) {
        rot = auto;
        useUI.setState({ buildRot: rot });
      }
    }
    const { x, z } = anchorFromCenter(def, rot, c.x, c.z);
    const check = this.game.checkBuilding(def.id, x, z, rot);
    this.check = check;
    const state: GhostState = check.ok ? "ok" : check.unaffordable ? "unaffordable" : "blocked";
    const base = check.baseHeight || Math.max(0, world.tileAvg(c.x, c.z));
    this.engine.showGhost(def, { x, z, rot, level: 1, seed: buildingSeed(world, world.nextBuildingId, x, z, rot), baseHeight: base }, state);
    const tiles: OverlayTile[] = check.tiles.map((t) => ({ x: t.x, z: t.z, color: t.ok ? (check.unaffordable ? WARN : OK) : BAD, alpha: 0.42 }));
    for (const f of frontTiles(x, z, check.w, check.d, rot)) {
      if (world.inBounds(f.x, f.z)) tiles.push({ x: f.x, z: f.z, color: NEUTRAL, alpha: 0.5, arrow: rot + 1 });
    }
    this.engine.setToolTiles(tiles);
    if (useUI.getState().pending) useUI.setState({ pending: { ok: check.ok } });
    const lines: string[] = [];
    if (check.reason) lines.push(check.reason);
    if (check.earthworkCost > 0) lines.push(`Hafriyat ve dolgu: ${formatMoney(check.earthworkCost)}`);
    if (check.treeCost > 0) lines.push(`${check.treesCleared} ağaç temizlenir: ${formatMoney(check.treeCost)}`);
    if (!check.reason) lines.push(check.roadAccess ? "Yol bağlantısı var" : "Yola bağlı değil");
    const p = this.last;
    if (p) hint(p, { title: def.name, lines, cost: check.total, tone: check.ok ? "ok" : check.unaffordable ? "warn" : "error" });
  }

  place(at: PointerInfo | null): void {
    const def = this.def();
    const check = this.check;
    if (!def || !check) return;
    if (!check.ok) {
      this.host.report({ ok: false, message: check.reason ?? "Buraya kurulamaz." }, null);
      return;
    }
    const res = this.game.placeBuilding(def.id, check.x, check.z, check.rot);
    this.host.report(res, at ?? this.screenOf(check), true);
    this.update();
  }

  private screenOf(check: PlacementCheck): { px: number; py: number } {
    const s = this.engine.project(check.x + check.w / 2, check.baseHeight + 0.6, check.z + check.d / 2);
    return { px: s.x, py: s.y };
  }

  override click(p: PointerInfo): void {
    if (p.pointerType === "touch") {
      // Dokunmatikte önce yer seçilir, sonra alttaki "Kur" düğmesiyle onaylanır.
      this.hover(p);
      useUI.setState({ pending: { ok: this.check?.ok ?? false } });
      return;
    }
    this.hover(p);
    this.place(p);
  }

  confirmPending(): void {
    this.place(null);
  }

  override refresh(): void {
    if (this.center) this.update();
  }
}

// ───────────── Yol ─────────────

export class RoadTool extends BaseTool {
  readonly id = "road" as const;
  override readonly drags = true;
  private start: { x: number; z: number } | null = null;
  private end: { x: number; z: number } | null = null;
  private removing = false;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  private isRemoving(p: PointerInfo | null): boolean {
    return useUI.getState().roadRemove !== Boolean(p?.shift);
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (this.start) return;
    if (!p) {
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const r = this.host.pick(p, false);
    if (!r.tile) {
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const world = this.game.world;
    const { x, z } = r.tile;
    if (this.isRemoving(p)) {
      const has = world.hasRoad(x, z);
      this.engine.setToolTiles([{ x, z, color: has ? BAD : NEUTRAL, alpha: 0.45 }]);
      hint(p, { title: "Yol kaldır", lines: [has ? "Sürükleyerek bir güzergâhı kaldır." : "Burada yol yok."], cost: null, tone: has ? "warn" : "info" });
      return;
    }
    const problem = world.hasRoad(x, z) ? null : roadTileProblem(world, x, z);
    this.engine.setToolTiles([{ x, z, color: problem ? BAD : OK, alpha: 0.45 }]);
    hint(p, {
      title: "Yol",
      lines: [problem ?? "Basılı tutup sürükle: önce uzun eksen, sonra kısa eksen boyunca çizilir."],
      cost: null,
      tone: problem ? "error" : "info",
    });
  }

  override dragStart(p: PointerInfo): void {
    const r = this.host.pick(p, false);
    if (!r.tile) return;
    this.removing = this.isRemoving(p);
    this.start = r.tile;
    this.end = r.tile;
    this.preview(p);
  }

  override dragMove(p: PointerInfo): void {
    this.last = p;
    if (!this.start) return;
    const r = this.host.pick(p, false);
    if (r.tile && (r.tile.x !== this.end?.x || r.tile.z !== this.end?.z)) {
      this.end = r.tile;
    }
    this.preview(p);
  }

  private preview(p: PointerInfo): void {
    const a = this.start;
    const b = this.end;
    if (!a || !b) return;
    if (this.removing) {
      const plan = this.game.planRoadRemoval(a.x, a.z, b.x, b.z);
      this.engine.setToolTiles(plan.tiles.map((t) => ({ x: t.x, z: t.z, color: BAD, alpha: 0.55 })));
      hint(p, {
        title: "Yol kaldır",
        lines: [plan.tiles.length ? `${plan.tiles.length} kare kaldırılır, yarısı iade edilir.` : "Bu güzergâhta yol yok."],
        cost: plan.tiles.length ? -plan.refund : null,
        tone: plan.tiles.length ? "warn" : "info",
      });
      return;
    }
    const plan = this.game.planRoad(a.x, a.z, b.x, b.z);
    const tiles: OverlayTile[] = plan.tiles.map((t) => ({
      x: t.x,
      z: t.z,
      color: !t.ok ? BAD : t.existing ? NEUTRAL : plan.unaffordable ? WARN : OK,
      alpha: t.existing ? 0.25 : 0.5,
    }));
    this.engine.setToolTiles(tiles);
    const lines: string[] = [];
    if (plan.reason) lines.push(plan.reason);
    else lines.push(`${plan.newTiles} yeni kare`);
    if (plan.treesCleared) lines.push(`${plan.treesCleared} ağaç temizlenir`);
    hint(p, { title: "Yol", lines, cost: plan.cost || null, tone: plan.ok ? "ok" : plan.unaffordable ? "warn" : "error" });
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    const a = this.start;
    const b = this.end;
    this.start = null;
    this.end = null;
    if (!cancelled && a && b) {
      const res = this.removing ? this.game.removeRoads(a.x, a.z, b.x, b.z) : this.game.buildRoad(a.x, a.z, b.x, b.z);
      this.host.report(res, p, true);
    }
    this.engine.setToolTiles([]);
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override cancel(): boolean {
    if (!this.start) return false;
    this.start = null;
    this.end = null;
    this.engine.setToolTiles([]);
    clearHint();
    return true;
  }
}

// ───────────── Elektrik hattı ve su borusu ─────────────

const NETWORK_HELP: Record<NetworkKind, string> = {
  power: "Santrali tüketicilere bağla. Hattın değdiği ve birbirine bitişik yapılar şebekeye katılır.",
  water: "Su tesisini tüketicilere bağla. Borular yer altındadır; bitişik yapılar suyu birbirine taşır.",
};

export class NetworkTool extends BaseTool {
  readonly id = "network" as const;
  override readonly drags = true;
  private start: { x: number; z: number } | null = null;
  private end: { x: number; z: number } | null = null;
  private removing = false;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  private kind(): NetworkKind {
    return useUI.getState().networkKind;
  }

  private isRemoving(p: PointerInfo | null): boolean {
    return useUI.getState().networkRemove !== Boolean(p?.shift);
  }

  private layerAt(x: number, z: number): boolean {
    const w = this.game.world;
    const i = w.idx(x, z);
    return (this.kind() === "power" ? w.power[i] : w.pipes[i]) !== 0;
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (this.start) return;
    if (!p) {
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const r = this.host.pick(p, false);
    if (!r.tile) {
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const kind = this.kind();
    const name = NETWORK_NAMES[kind];
    const { x, z } = r.tile;
    const has = this.layerAt(x, z);
    if (this.isRemoving(p)) {
      this.engine.setToolTiles([{ x, z, color: has ? BAD : NEUTRAL, alpha: 0.45 }]);
      hint(p, { title: `${name} kaldır`, lines: [has ? "Sürükleyerek bir güzergâhı kaldır." : `Burada ${name.toLocaleLowerCase("tr")} yok.`], cost: null, tone: has ? "warn" : "info" });
      return;
    }
    const problem = has ? null : networkTileProblem(this.game.world, kind, x, z);
    this.engine.setToolTiles([{ x, z, color: problem ? BAD : OK, alpha: 0.45 }]);
    hint(p, {
      title: name,
      lines: [problem ?? NETWORK_HELP[kind], `Kare başına ${formatMoney(networkTileCost(kind))}`],
      cost: null,
      tone: problem ? "error" : "info",
    });
  }

  override dragStart(p: PointerInfo): void {
    const r = this.host.pick(p, false);
    if (!r.tile) return;
    this.removing = this.isRemoving(p);
    this.start = r.tile;
    this.end = r.tile;
    this.preview(p);
  }

  override dragMove(p: PointerInfo): void {
    this.last = p;
    if (!this.start) return;
    const r = this.host.pick(p, false);
    if (r.tile) this.end = r.tile;
    this.preview(p);
  }

  private preview(p: PointerInfo): void {
    const a = this.start;
    const b = this.end;
    if (!a || !b) return;
    const kind = this.kind();
    const name = NETWORK_NAMES[kind];
    if (this.removing) {
      const plan = this.game.planNetworkRemoval(kind, a.x, a.z, b.x, b.z);
      this.engine.setToolTiles(plan.tiles.map((t) => ({ x: t.x, z: t.z, color: BAD, alpha: 0.55 })));
      hint(p, {
        title: `${name} kaldır`,
        lines: [plan.tiles.length ? `${plan.tiles.length} kare kaldırılır, yarısı iade edilir.` : `Bu güzergâhta ${name.toLocaleLowerCase("tr")} yok.`],
        cost: plan.tiles.length ? -plan.refund : null,
        tone: plan.tiles.length ? "warn" : "info",
      });
      return;
    }
    const plan = this.game.planNetwork(kind, a.x, a.z, b.x, b.z);
    this.engine.setToolTiles(
      plan.tiles.map((t) => ({
        x: t.x,
        z: t.z,
        color: !t.ok ? BAD : t.existing ? NEUTRAL : plan.unaffordable ? WARN : OK,
        alpha: t.existing ? 0.25 : 0.5,
      })),
    );
    hint(p, {
      title: name,
      lines: [plan.reason ?? `${plan.newTiles} yeni kare`],
      cost: plan.cost || null,
      tone: plan.ok ? "ok" : plan.unaffordable ? "warn" : "error",
    });
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    const a = this.start;
    const b = this.end;
    this.start = null;
    this.end = null;
    if (!cancelled && a && b) {
      const kind = this.kind();
      const res = this.removing ? this.game.removeNetwork(kind, a.x, a.z, b.x, b.z) : this.game.buildNetwork(kind, a.x, a.z, b.x, b.z);
      this.host.report(res, p, true);
    }
    this.engine.setToolTiles([]);
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override cancel(): boolean {
    if (!this.start) return false;
    this.start = null;
    this.end = null;
    this.engine.setToolTiles([]);
    clearHint();
    return true;
  }
}

// ───────────── Yıkım ─────────────

export class BulldozeTool extends BaseTool {
  readonly id = "bulldoze" as const;
  override readonly drags = true;
  private danger = 0;
  private startTile: { x: number; z: number } | null = null;
  private endTile: { x: number; z: number } | null = null;
  private startBuilding = 0;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  override exit(): void {
    super.exit();
    this.setDanger(0);
  }

  private setDanger(id: number): void {
    if (id === this.danger) return;
    this.danger = id;
    this.engine.setDanger(id);
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (this.startTile) return;
    if (!p) {
      this.setDanger(0);
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const r = this.host.pick(p, true);
    const id = r.buildingId ?? 0;
    this.setDanger(id);
    this.engine.setToolTiles([]);
    if (id) {
      const b = this.game.world.buildings.get(id);
      if (b) {
        const def = getBuildingDef(b.defId);
        hint(p, { title: `Yık: ${def.name}`, lines: ["Harcananın yarısı iade edilir."], cost: -this.game.demolishRefund(b), tone: "warn" });
        return;
      }
    }
    if (r.tile && this.game.world.hasRoad(r.tile.x, r.tile.z)) {
      this.engine.setToolTiles([{ x: r.tile.x, z: r.tile.z, color: BAD, alpha: 0.5 }]);
      hint(p, { title: "Yol karesi", lines: ["Tıkla ya da sürükleyerek yolu kaldır."], cost: null, tone: "warn" });
      return;
    }
    hint(p, { title: "Yıkım", lines: ["Bir yapıya ya da yola tıkla."], cost: null, tone: "info" });
  }

  override dragStart(p: PointerInfo): void {
    const r = this.host.pick(p, true);
    this.startBuilding = r.buildingId ?? 0;
    this.startTile = r.tile;
    this.endTile = r.tile;
  }

  override dragMove(p: PointerInfo): void {
    this.last = p;
    if (!this.startTile) return;
    const r = this.host.pick(p, false);
    if (!r.tile) return;
    this.endTile = r.tile;
    if (r.tile.x === this.startTile.x && r.tile.z === this.startTile.z) return;
    // Sürükleme yol kaldırmaya dönüşür.
    this.setDanger(0);
    const plan = this.game.planRoadRemoval(this.startTile.x, this.startTile.z, r.tile.x, r.tile.z);
    this.engine.setToolTiles(plan.tiles.map((t) => ({ x: t.x, z: t.z, color: BAD, alpha: 0.55 })));
    hint(p, {
      title: "Yol kaldır",
      lines: [plan.tiles.length ? `${plan.tiles.length} kare` : "Bu güzergâhta yol yok."],
      cost: plan.tiles.length ? -plan.refund : null,
      tone: "warn",
    });
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    const a = this.startTile;
    const b = this.endTile;
    const building = this.startBuilding;
    this.startTile = null;
    this.endTile = null;
    this.startBuilding = 0;
    this.engine.setToolTiles([]);
    if (cancelled || !a || !b) return;
    const moved = a.x !== b.x || a.z !== b.z;
    if (!moved && building) {
      const res = this.game.demolishBuilding(building);
      this.host.report(res, p);
    } else if (moved || this.game.world.hasRoad(a.x, a.z)) {
      const res = this.game.removeRoads(a.x, a.z, b.x, b.z);
      this.host.report(res, p, true);
    }
    this.danger = -1;
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override cancel(): boolean {
    if (!this.startTile) return false;
    this.startTile = null;
    this.endTile = null;
    this.engine.setToolTiles([]);
    return true;
  }
}

// ───────────── Arazi ─────────────

const BRUSH_MODE: Record<TerrainOp, number> = {
  raise: 1,
  lower: 2,
  flatten: 3,
  smooth: 3,
  plant: 1,
  clear: 4,
  paint: 3,
  island: 1,
};

export const TERRAIN_OP_LABEL: Record<TerrainOp, string> = {
  raise: "Yükselt",
  lower: "Alçalt",
  flatten: "Düzleştir",
  smooth: "Yumuşat",
  plant: "Ağaç dik",
  clear: "Ağaç kes",
  paint: "Zemin boya",
  island: "Yeni ada",
};

export class TerrainTool extends BaseTool {
  readonly id = "terrain" as const;
  override readonly drags = true;
  private painting = false;
  private point: { x: number; z: number } | null = null;
  private flattenTo: number | undefined;
  private timer = 0;
  private strokeCost = 0;
  private strokeOk = false;
  private strokeReason: string | null = null;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  override exit(): void {
    super.exit();
    this.engine.setBrush(0, 0, 0, 0);
  }

  private input(): BrushInput | null {
    if (!this.point) return null;
    const t = useUI.getState().terrain;
    return {
      op: t.op,
      cx: this.point.x,
      cz: this.point.z,
      radius: t.radius,
      strength: t.strength,
      paint: t.paint,
      treeKind: t.treeKind,
      flattenTo: this.flattenTo,
    };
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (!p) {
      if (!this.painting) {
        this.engine.setBrush(0, 0, 0, 0);
        clearHint();
      }
      return;
    }
    const r = this.host.pick(p, false);
    if (!r.point) {
      this.point = null;
      this.engine.setBrush(0, 0, 0, 0);
      clearHint();
      return;
    }
    this.point = { x: r.point.x, z: r.point.z };
    const t = useUI.getState().terrain;
    this.engine.setBrush(this.point.x, this.point.z, t.op === "island" ? Math.max(3, t.radius * 1.6) : t.radius, BRUSH_MODE[t.op]);
    if (this.painting) return;
    const input = this.input();
    if (!input) return;
    const preview = this.game.previewBrush(input);
    const lines = [preview.ok ? (t.op === "island" ? "Tıkla: denizden yeni bir ada yükselir." : "Basılı tutup sürükle.") : (preview.reason ?? "Burada etkisi yok.")];
    hint(p, { title: TERRAIN_OP_LABEL[t.op], lines, cost: preview.ok ? preview.cost : null, tone: preview.ok ? "ok" : "warn" });
  }

  private applyOnce(p: PointerInfo | null): void {
    const input = this.input();
    if (!input) return;
    const res = this.game.applyBrush(input, `Arazi: ${TERRAIN_OP_LABEL[input.op]}`);
    if (res.ok) {
      this.strokeCost += res.cost;
      this.strokeOk = true;
    } else if (!this.strokeReason) {
      this.strokeReason = res.reason;
    }
    if (p) hint(p, { title: TERRAIN_OP_LABEL[input.op], lines: [res.ok ? "Uygulanıyor…" : (res.reason ?? "Burada etkisi yok.")], cost: this.strokeCost || null, tone: res.ok ? "ok" : "warn" });
  }

  override dragStart(p: PointerInfo): void {
    this.hover(p);
    if (!this.point) return;
    const t = useUI.getState().terrain;
    this.painting = true;
    this.strokeCost = 0;
    this.strokeOk = false;
    this.strokeReason = null;
    this.flattenTo = t.op === "flatten" ? Math.max(0.02, this.game.world.surfaceHeight(this.point.x, this.point.z)) : undefined;
    this.timer = 0;
    this.applyOnce(p);
  }

  override dragMove(p: PointerInfo): void {
    this.hover(p);
  }

  override tick(dt: number): void {
    if (!this.painting) return;
    const op = useUI.getState().terrain.op;
    if (op === "island") return;
    this.timer += dt;
    const interval = op === "plant" || op === "clear" || op === "paint" ? 0.14 : 0.09;
    if (this.timer >= interval) {
      this.timer = 0;
      this.applyOnce(this.last);
    }
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    if (!this.painting) return;
    this.painting = false;
    if (!cancelled) {
      if (this.strokeOk) this.host.report({ ok: true, message: "", cost: this.strokeCost }, p, true);
      else this.host.report({ ok: false, message: this.strokeReason ?? "Burada etkisi yok." }, p);
    }
    this.flattenTo = undefined;
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override cancel(): boolean {
    if (!this.painting) return false;
    this.painting = false;
    return true;
  }
}

// ───────────── Adalar (bölgeler) ─────────────

export class RegionTool extends BaseTool {
  readonly id = "regions" as const;
  private hoverRegion = -1;

  override enter(): void {
    this.engine.setBorders(1);
    this.host.setCursor("pointer");
  }

  override exit(): void {
    super.exit();
    this.engine.setBorders(0.7);
    this.hoverRegion = -1;
    const sel = useUI.getState().selectedRegionId;
    this.engine.setRegionHighlight(sel ?? -1);
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    const sel = useUI.getState().selectedRegionId;
    if (!p) {
      this.hoverRegion = -1;
      this.engine.setRegionHighlight(sel ?? -1);
      clearHint();
      return;
    }
    const r = this.host.pick(p, false);
    const region = r.tile ? this.game.world.regionAt(r.tile.x, r.tile.z) : undefined;
    const id = region?.id ?? -1;
    if (id !== this.hoverRegion) {
      this.hoverRegion = id;
      this.engine.setRegionHighlight(id >= 0 ? id : (sel ?? -1));
    }
    if (!region) {
      clearHint();
      return;
    }
    hint(p, {
      title: region.name,
      lines: [`${BIOME_NAMES[region.biome]} · ${region.unlocked ? "senin" : "keşfedilmedi"}`],
      cost: region.unlocked ? null : region.unlockCost,
      tone: region.unlocked ? "ok" : "info",
    });
  }

  override click(p: PointerInfo): void {
    const r = this.host.pick(p, false);
    const region = r.tile ? this.game.world.regionAt(r.tile.x, r.tile.z) : undefined;
    this.host.selectRegion(region ? region.id : null);
  }
}

export function createTools(host: ToolHost): Record<ToolId, Tool> {
  return {
    select: new SelectTool(host),
    build: new BuildTool(host),
    road: new RoadTool(host),
    network: new NetworkTool(host),
    bulldoze: new BulldozeTool(host),
    terrain: new TerrainTool(host),
    regions: new RegionTool(host),
  };
}
