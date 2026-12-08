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
import { trackPlanMeters, trackPlanUpkeep, trackTileProblem } from "../game/rules/rail";
import { TRACK_TYPES } from "../game/catalog/rail";
import { formatKm } from "../ui/format";
import { modeLineTitle, STOP_WORDS } from "../ui/modes";
import { BRIDGE_TYPES, roadTypeDef, TILE_METERS } from "../game/catalog/transport";
import { isStopFor, LINE_COLORS, type LinePlan } from "../game/transport/lines";
import { airStopProblem } from "../game/transport/lineDraft";
import { NETWORK_NAMES, type NetworkKind } from "../game/sim/networks";
import type { BrushInput, TerrainOp } from "../game/rules/terrainTools";
import { BIOME_NAMES } from "../game/world/terrain";
import type { Settings } from "../persistence/settings";
import { useUI, type CursorHint, type RoadMode, type ToolId } from "../store/ui";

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
  /** Yol karesini seçer (yol ayrıntısı paneli). */
  selectRoad(tile: number | null): void;
  /** Hat taslağı işlemleri (hat aracı ile panel aynı taslağı düzenler). */
  readonly lines: {
    addStop(id: number): ActionResult;
    addWaypoint(x: number, z: number): ActionResult;
    undo(): boolean;
    preview(): LinePlan | null;
  };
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
      const world = this.game.world;
      const region = world.regionAt(r.tile.x, r.tile.z);
      if (region && !region.unlocked) {
        this.host.selectRegion(region.id);
        return;
      }
      if (world.hasRoad(r.tile.x, r.tile.z)) {
        this.host.selectBuilding(null);
        this.host.selectRegion(null);
        this.host.selectRoad(world.idx(r.tile.x, r.tile.z));
        return;
      }
    }
    this.host.selectBuilding(null);
    this.host.selectRegion(null);
    this.host.selectRoad(null);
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
  /** Sürükleme başladığındaki iş (Shift ile geçici olarak değişebilir). */
  private mode: RoadMode = "build";
  /** Son önizlemenin anahtarı: uçlar ve seçenekler aynıysa plan yeniden hesaplanmaz. */
  private planKey = "";
  private planHint: Omit<CursorHint, "x" | "y"> | null = null;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  /** Seçili iş; Shift basılıyken kaldırma ile yapım yer değiştirir. */
  private modeFor(p: PointerInfo | null): RoadMode {
    const m = useUI.getState().roadMode;
    if (!p?.shift) return m;
    return m === "remove" ? "build" : "remove";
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
    const mode = this.modeFor(p);
    if (mode === "remove") {
      const has = world.hasRoad(x, z);
      this.engine.setToolTiles([{ x, z, color: has ? BAD : NEUTRAL, alpha: 0.45 }]);
      hint(p, {
        title: "Yol kaldır",
        lines: [has ? (world.isBridge(x, z) ? "Köprünün bütün açıklığı birlikte kaldırılır." : "Sürükleyerek bir güzergâhı kaldır.") : "Burada yol yok."],
        cost: null,
        tone: has ? "warn" : "info",
      });
      return;
    }
    const s = useUI.getState();
    if (mode === "bridge") {
      const bdef = BRIDGE_TYPES[s.bridgeType];
      const land = world.inBounds(x, z) && !world.isWater(x, z);
      this.engine.setToolTiles([{ x, z, color: land ? OK : NEUTRAL, alpha: 0.45 }]);
      hint(p, {
        title: bdef.name,
        lines: [land ? "Kıyıdan karşı kıyıya düz bir çizgide sürükle." : "Köprü karadaki bir uçtan başlar.", `En uzun açıklık ${bdef.maxSpan} kare (${(bdef.maxSpan * TILE_METERS).toLocaleString("tr-TR")} m)`],
        cost: null,
        tone: land ? "info" : "warn",
      });
      return;
    }
    const def = roadTypeDef(s.roadType);
    const existing = world.hasRoad(x, z);
    const problem = existing ? null : roadTileProblem(world, x, z);
    this.engine.setToolTiles([{ x, z, color: problem ? BAD : OK, alpha: 0.45 }]);
    const here = existing ? world.road[world.idx(x, z)] : 0;
    const lines = problem
      ? [problem]
      : here && here !== s.roadType && !world.isBridge(x, z)
        ? [`Üstünden sürükle: ${roadTypeDef(here).name.toLocaleLowerCase("tr")} ${def.name.toLocaleLowerCase("tr")} olur.`]
        : ["Basılı tutup sürükle: önce uzun eksen, sonra kısa eksen boyunca çizilir."];
    hint(p, { title: def.name, lines, cost: null, tone: problem ? "error" : "info" });
  }

  override dragStart(p: PointerInfo): void {
    const r = this.host.pick(p, false);
    if (!r.tile) return;
    this.mode = this.modeFor(p);
    this.start = r.tile;
    this.end = r.tile;
    this.planKey = "";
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

  /** Önizleme planı: uçlar ya da seçenekler değişmedikçe yeniden hesaplanmaz, ipucu imleci izler. */
  private preview(p: PointerInfo): void {
    const a = this.start;
    const b = this.end;
    if (!a || !b) return;
    const s = useUI.getState();
    const key = `${this.mode}:${a.x},${a.z}:${b.x},${b.z}:${s.roadType}:${s.bridgeType}:${this.game.revision}:${Math.floor(this.game.economy.money)}`;
    if (key !== this.planKey || !this.planHint) {
      this.planKey = key;
      this.planHint = this.computePreview(a, b);
    }
    hint(p, this.planHint);
  }

  private computePreview(a: { x: number; z: number }, b: { x: number; z: number }): Omit<CursorHint, "x" | "y"> {
    const s = useUI.getState();
    if (this.mode === "remove") {
      const plan = this.game.planRoadRemoval(a.x, a.z, b.x, b.z);
      this.engine.setToolTiles(plan.tiles.map((t) => ({ x: t.x, z: t.z, color: BAD, alpha: 0.55 })));
      if (!plan.tiles.length) return { title: "Yol kaldır", lines: ["Bu güzergâhta yol yok."], cost: null, tone: "info" };
      const lines = [`${plan.tiles.length} kare kaldırılır${plan.bridgeTiles ? ` (${plan.bridgeTiles} karesi köprü)` : ""}, bedelin yarısı iade edilir.`];
      if (plan.cut.buildings) {
        const people = plan.cut.residents ? `, ${plan.cut.residents} sakin` : "";
        lines.push(`Ağ bölünür: ${plan.cut.buildings} yapı${people} kalan yol ağından kopar.`);
      }
      return { title: plan.bridgeTiles ? "Köprü kaldır" : "Yol kaldır", lines, cost: -plan.refund, tone: "warn" };
    }
    if (this.mode === "bridge") {
      const plan = this.game.planBridge(a.x, a.z, b.x, b.z, s.bridgeType, s.roadType);
      this.engine.setToolTiles(
        plan.tiles.map((t) => ({
          x: t.x,
          z: t.z,
          color: !t.ok ? BAD : t.existing ? NEUTRAL : plan.unaffordable ? WARN : OK,
          alpha: t.existing ? 0.3 : 0.55,
        })),
      );
      const bdef = BRIDGE_TYPES[s.bridgeType];
      const road = roadTypeDef(s.roadType);
      const lines: string[] = [];
      if (plan.reason) lines.push(plan.reason);
      lines.push(`${plan.span} kare açıklık (${(plan.span * TILE_METERS).toLocaleString("tr-TR")} m) · en fazla ${bdef.maxSpan}`);
      lines.push(`Üstünde ${road.name.toLocaleLowerCase("tr")} · bakım ${formatMoney(plan.span * (bdef.upkeepPerTile + road.upkeepPerTile))}/ay`);
      const ends = plan.tiles.filter((t) => t.role === "abutment");
      if (ends.length === 2 && plan.ok) {
        const ra = this.game.world.regionAt(ends[0].x, ends[0].z);
        const rb = this.game.world.regionAt(ends[1].x, ends[1].z);
        if (ra && rb && ra.id !== rb.id) lines.push(`${ra.name} ↔ ${rb.name}`);
        const linked = ends.filter((t) => t.existing).length;
        lines.push(linked === 2 ? "İki ucu da yola bağlanır." : linked === 1 ? "Bir ucu mevcut yola bağlanır; diğer uca yol çek." : "Uçlarına yol çekince ağa katılır.");
      }
      if (plan.treesCleared) lines.push(`${plan.treesCleared} ağaç temizlenir`);
      return { title: bdef.name, lines, cost: plan.cost || null, tone: plan.ok ? "ok" : plan.unaffordable ? "warn" : "error" };
    }
    const plan = this.game.planRoad(a.x, a.z, b.x, b.z, s.roadType);
    const tiles: OverlayTile[] = plan.tiles.map((t) => ({
      x: t.x,
      z: t.z,
      color: !t.ok ? BAD : t.existing ? NEUTRAL : plan.unaffordable ? WARN : OK,
      alpha: t.existing ? 0.25 : 0.5,
    }));
    this.engine.setToolTiles(tiles);
    const def = roadTypeDef(s.roadType);
    const lines: string[] = [];
    if (plan.reason) lines.push(plan.reason);
    else {
      const parts: string[] = [];
      if (plan.newTiles) parts.push(`${plan.newTiles} yeni kare`);
      if (plan.changedTiles) parts.push(`${plan.changedTiles} kare dönüşür`);
      lines.push(parts.join(" · "));
    }
    if (plan.treesCleared) lines.push(`${plan.treesCleared} ağaç temizlenir`);
    if (plan.entranceLost.length) lines.push(`${def.name} giriş vermez: ${plan.entranceLost.length} yapının yol bağlantısı kopar.`);
    const tone = plan.ok ? (plan.entranceLost.length ? "warn" : "ok") : plan.unaffordable ? "warn" : "error";
    return { title: def.name, lines, cost: plan.cost || null, tone };
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    const a = this.start;
    const b = this.end;
    this.start = null;
    this.end = null;
    this.planKey = "";
    this.planHint = null;
    if (!cancelled && a && b) {
      const s = useUI.getState();
      const res =
        this.mode === "remove"
          ? this.game.removeRoads(a.x, a.z, b.x, b.z)
          : this.mode === "bridge"
            ? this.game.buildBridge(a.x, a.z, b.x, b.z, s.bridgeType, s.roadType)
            : this.game.buildRoad(a.x, a.z, b.x, b.z, s.roadType);
      this.host.report(res, p, this.mode !== "bridge");
    }
    this.engine.setToolTiles([]);
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override refresh(): void {
    if (this.start && this.last) {
      this.planKey = "";
      this.preview(this.last);
      return;
    }
    super.refresh();
  }

  override cancel(): boolean {
    if (!this.start) return false;
    this.start = null;
    this.end = null;
    this.planKey = "";
    this.planHint = null;
    this.engine.setToolTiles([]);
    clearHint();
    return true;
  }
}

// ───────────── Ray ─────────────

/**
 * Ray aracı: tramvay yolu, metro tüneli ve demiryolu aynı araçla döşenir (tür inşa menüsünden
 * seçilir). Sürüklenen iki kare arasında düz + çapraz bir güzergâh önerilir; çok keskin viraj,
 * geçersiz kavşak, kesişen çapraz raylar ya da kurallara uymayan köprü kareleri kırmızı görünür
 * ve döşenmez. Shift basılıyken kaldırma ile döşeme yer değiştirir.
 */
export class TrackTool extends BaseTool {
  readonly id = "track" as const;
  override readonly drags = true;
  private start: { x: number; z: number } | null = null;
  private end: { x: number; z: number } | null = null;
  /** Sürükleme başladığındaki iş (Shift ile geçici olarak değişebilir). */
  private remove = false;
  private planKey = "";
  private planHint: Omit<CursorHint, "x" | "y"> | null = null;

  override enter(): void {
    this.host.setCursor("crosshair");
  }

  private removeFor(p: PointerInfo | null): boolean {
    const r = useUI.getState().trackRemove;
    return p?.shift ? !r : r;
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    if (this.start) return;
    const r = p ? this.host.pick(p, false) : null;
    if (!p || !r?.tile) {
      this.engine.setToolTiles([]);
      clearHint();
      return;
    }
    const world = this.game.world;
    const { x, z } = r.tile;
    const s = useUI.getState();
    const def = TRACK_TYPES[s.trackType];
    if (this.removeFor(p)) {
      const i = world.idx(x, z);
      const has = world.trackLayer(def.level).type[i] > 0;
      this.engine.setToolTiles([{ x, z, color: has ? BAD : NEUTRAL, alpha: 0.45 }]);
      const what = def.level === 1 ? "tünel" : "ray";
      hint(p, {
        title: def.level === 1 ? "Tünel kaldır" : "Ray kaldır",
        lines: [has ? (def.level === 0 && world.trackBridge[i] ? "Köprünün bütün açıklığı birlikte kaldırılır." : "Sürükleyerek bir güzergâhı kaldır.") : `Burada ${what} yok.`],
        cost: null,
        tone: has ? "warn" : "info",
      });
      return;
    }
    const problem = trackTileProblem(world, x, z, s.trackType);
    this.engine.setToolTiles([{ x, z, color: problem ? BAD : OK, alpha: 0.45 }]);
    const lines = problem
      ? [problem]
      : ["Basılı tutup sürükle: ray düz ve 45° çapraz kısımlarla çizilir; uçtaki raya bağlanabilen sıra seçilir.", `${formatMoney(def.costPerTile)}/kare · bakım ${formatMoney(def.upkeepPerTile)}/ay`];
    hint(p, { title: def.name, lines, cost: null, tone: problem ? "error" : "info" });
  }

  override dragStart(p: PointerInfo): void {
    const r = this.host.pick(p, false);
    if (!r.tile) return;
    this.remove = this.removeFor(p);
    this.start = r.tile;
    this.end = r.tile;
    this.planKey = "";
    this.preview(p);
  }

  override dragMove(p: PointerInfo): void {
    this.last = p;
    if (!this.start) return;
    const r = this.host.pick(p, false);
    if (r.tile) this.end = r.tile;
    this.preview(p);
  }

  /** Önizleme planı: uçlar ya da seçenekler değişmedikçe yeniden hesaplanmaz, ipucu imleci izler. */
  private preview(p: PointerInfo): void {
    const a = this.start;
    const b = this.end;
    if (!a || !b) return;
    const s = useUI.getState();
    const key = `${this.remove}:${a.x},${a.z}:${b.x},${b.z}:${s.trackType}:${this.game.revision}:${Math.floor(this.game.economy.money)}`;
    if (key !== this.planKey || !this.planHint) {
      this.planKey = key;
      this.planHint = this.computePreview(a, b);
    }
    hint(p, this.planHint);
  }

  private computePreview(a: { x: number; z: number }, b: { x: number; z: number }): Omit<CursorHint, "x" | "y"> {
    const s = useUI.getState();
    const def = TRACK_TYPES[s.trackType];
    if (this.remove) {
      const plan = this.game.planTrackRemoval(a.x, a.z, b.x, b.z, def.level);
      this.engine.setToolTiles(plan.tiles.map((t) => ({ x: t.x, z: t.z, color: BAD, alpha: 0.55 })));
      const what = def.level === 1 ? "tünel" : "ray";
      const title = def.level === 1 ? "Tünel kaldır" : "Ray kaldır";
      if (!plan.tiles.length) return { title, lines: [`Bu güzergâhta ${what} yok.`], cost: null, tone: "info" };
      const bridge = plan.bridgeTiles ? ` (${plan.bridgeTiles} karesi köprü)` : "";
      return { title, lines: [`${plan.tiles.length} kare ${what} kaldırılır${bridge}, bedelin yarısı iade edilir.`], cost: -plan.refund, tone: "warn" };
    }
    const plan = this.game.planTrack(a.x, a.z, b.x, b.z, s.trackType);
    this.engine.setToolTiles(
      plan.tiles.map((t) => ({
        x: t.x,
        z: t.z,
        color: !t.ok ? BAD : t.kind === "existing" ? NEUTRAL : plan.unaffordable ? WARN : OK,
        alpha: t.kind === "existing" ? 0.25 : 0.5,
      })),
    );
    const lines: string[] = [];
    if (plan.reason) lines.push(plan.reason);
    else {
      const parts: string[] = [];
      if (plan.newTiles) parts.push(`${plan.newTiles} yeni kare`);
      if (plan.changedTiles) parts.push(`${plan.changedTiles} kare dönüşür`);
      if (!parts.length && plan.newLinks) parts.push("Yalnızca bağlantı kurulur");
      lines.push(parts.join(" · "));
    }
    if (plan.tiles.length > 1) lines.push(`Uzunluk ${formatKm(trackPlanMeters(plan))}`);
    if (plan.bridgeTiles) lines.push(`${plan.bridgeTiles} karesi ray köprüsü`);
    if (plan.viaductTiles) lines.push(`${plan.viaductTiles} karesi yol üstü geçit`);
    const upkeep = trackPlanUpkeep(this.game.world, plan);
    if (upkeep > 0) lines.push(`Bakım +${formatMoney(upkeep)}/ay`);
    if (plan.treesCleared) lines.push(`${plan.treesCleared} ağaç temizlenir`);
    return { title: def.name, lines, cost: plan.cost || null, tone: plan.ok ? "ok" : plan.unaffordable ? "warn" : "error" };
  }

  override dragEnd(p: PointerInfo, cancelled: boolean): void {
    const a = this.start;
    const b = this.end;
    this.start = null;
    this.end = null;
    this.planKey = "";
    this.planHint = null;
    if (!cancelled && a && b) {
      const s = useUI.getState();
      const def = TRACK_TYPES[s.trackType];
      const res = this.remove ? this.game.removeTrack(a.x, a.z, b.x, b.z, def.level) : this.game.buildTrack(a.x, a.z, b.x, b.z, s.trackType);
      this.host.report(res, p, true);
    }
    this.engine.setToolTiles([]);
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override refresh(): void {
    if (this.start && this.last) {
      this.planKey = "";
      this.preview(this.last);
      return;
    }
    super.refresh();
  }

  override cancel(): boolean {
    if (!this.start) return false;
    this.start = null;
    this.end = null;
    this.planKey = "";
    this.planHint = null;
    this.engine.setToolTiles([]);
    clearHint();
    return true;
  }
}

// ───────────── Toplu taşıma hattı ─────────────

/** Bir karenin komşusuna yön kodu (TileOverlay oku): 1 güney, 2 doğu, 3 kuzey, 4 batı. */
export function arrowTo(W: number, from: number, to: number): number {
  const d = to - from;
  if (d === W) return 1;
  if (d === 1) return 2;
  if (d === -W) return 3;
  if (d === -1) return 4;
  // Çapraz deniz adımı: baskın eksen.
  const dx = (to % W) - (from % W);
  const dz = Math.floor(to / W) - Math.floor(from / W);
  if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? 2 : 4;
  return dz > 0 ? 1 : 3;
}

/**
 * Hat aracı: duraklar haritada sırayla seçilir. Feribotta denize tıklamak, son seçilen
 * terminalden sonraki bacağa ara nokta ekler (feribot oradan geçer). Taslak depodadır
 * (`lineDraft`); panel ile araç aynı taslağı düzenler. Esc / sağ tık son adımı geri alır.
 */
export class LineTool extends BaseTool {
  readonly id = "line" as const;
  private hoverId = 0;
  private unsub: (() => void) | null = null;

  override enter(): void {
    this.host.setCursor("crosshair");
    this.unsub = useUI.subscribe((s, prev) => {
      if (s.lineDraft !== prev.lineDraft || s.worldRevision !== prev.worldRevision) this.draw();
    });
    this.draw();
  }

  override exit(): void {
    super.exit();
    this.unsub?.();
    this.unsub = null;
    this.setHover(0);
  }

  private setHover(id: number): void {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.engine.setHoverBuilding(id);
  }

  /** Taslağın güzergâhı, durakları, ara noktaları ve seçilebilecek duraklar. */
  private draw(): void {
    const d = useUI.getState().lineDraft;
    if (!d) {
      this.engine.setToolTiles([]);
      return;
    }
    const world = this.game.world;
    const W = world.width;
    const color = LINE_COLORS[(d.editing !== null ? (this.game.sim.transit.lineOf(d.editing)?.color ?? 0) : this.game.sim.transit.nextLineId - 1) % LINE_COLORS.length];
    const tiles: OverlayTile[] = [];
    const seen = new Set<number>();
    const push = (t: number, c: string, alpha: number, arrow = 0) => {
      if (seen.has(t)) return;
      seen.add(t);
      tiles.push({ x: t % W, z: Math.floor(t / W), color: c, alpha, arrow });
    };
    // Seçilen duraklar.
    const chosen = new Set(d.stops);
    for (const id of d.stops) {
      const b = world.buildings.get(id);
      if (!b) continue;
      for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) push(z * W + x, color, 0.75);
    }
    // Ara noktalar.
    for (const leg of d.waypoints) for (const t of leg) push(t, NEUTRAL, 0.7);
    // Güzergâh (geçerli taslakta) yön oklarıyla.
    const plan = this.host.lines.preview();
    if (plan) {
      for (const leg of plan.legs) {
        for (let k = 0; k < leg.tiles.length; k++) {
          const t = leg.tiles[k];
          const next = leg.tiles[k + 1];
          push(t, color, 0.42, next !== undefined && k % 3 === 1 ? arrowTo(W, t, next) : 0);
        }
      }
    }
    // Seçilebilecek diğer duraklar (soluk).
    for (const b of world.buildings.values()) {
      if (chosen.has(b.id) || !isStopFor(d.mode, b.defId)) continue;
      for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) push(z * W + x, NEUTRAL, 0.22);
    }
    this.engine.setToolTiles(tiles);
  }

  override hover(p: PointerInfo | null): void {
    super.hover(p);
    const d = useUI.getState().lineDraft;
    if (!p || !d) {
      this.setHover(0);
      clearHint();
      return;
    }
    const r = this.host.pick(p, true);
    const world = this.game.world;
    const words = STOP_WORDS[d.mode];
    if (r.buildingId) {
      const b = world.buildings.get(r.buildingId)!;
      const def = getBuildingDef(b.defId);
      const problem = this.game.stopProblem(d.mode, b.id);
      if (problem) {
        this.setHover(0);
        hint(p, { title: def.name, lines: [problem], cost: null, tone: "error" });
        return;
      }
      if (d.mode === "air") {
        // Uçuş hattı: ilk havalimanı ana üs, ikincisi varış (harita dışı varışta tek havalimanı).
        const air = airStopProblem(d, b.id);
        const chosen = d.stops.includes(b.id);
        this.setHover(air ? 0 : b.id);
        hint(p, {
          title: def.name,
          lines: [air ?? (d.stops.length ? "Tıkla: varış havalimanı olarak ekle." : "Tıkla: ana üs olarak seç (hattın uçakları burada park eder).")],
          cost: null,
          tone: air ? (chosen ? "info" : "warn") : "ok",
        });
        return;
      }
      this.setHover(b.id);
      const n = d.stops.length;
      if (d.insert) {
        const at = d.insert.at;
        const neighbour = d.stops[at - 1] === b.id || d.stops[at % n] === b.id;
        hint(p, {
          title: def.name,
          lines: [neighbour ? "Komşu durak: aynı durak art arda gelemez." : `Tıkla: ${at}. ve ${at + 1}. durağın arasına ekle.`],
          cost: null,
          tone: neighbour ? "warn" : "ok",
        });
        return;
      }
      const last = d.stops[n - 1] === b.id;
      const closes = n >= 3 && d.stops[0] === b.id && !d.loop;
      hint(p, {
        title: def.name,
        lines: [last ? "Son seçilen durak." : closes ? "Tıkla: hat halka olur (son duraktan buraya döner)." : `Tıkla: ${n + 1}. durak olarak ekle.`],
        cost: null,
        tone: last ? "info" : "ok",
      });
      return;
    }
    this.setHover(0);
    if (d.mode === "ferry" && r.tile && world.isWater(r.tile.x, r.tile.z)) {
      const ok = this.game.seaNavigable(r.tile.x, r.tile.z);
      hint(p, {
        title: "Deniz yolu",
        lines: [!d.stops.length ? "Önce ilk feribot terminalini seç." : ok ? "Tıkla: feribot bir sonraki terminale giderken buradan geçer." : "Feribot buradan geçemez (sığ su ya da alçak köprü)."],
        cost: null,
        tone: d.stops.length && ok ? "ok" : "warn",
      });
      return;
    }
    if (d.mode === "air") {
      const n = d.stops.length;
      hint(p, {
        title: modeLineTitle(d.mode),
        lines: [
          n === 0
            ? "Ana üs olacak havalimanına ya da yolcu terminaline tıkla."
            : n === 1 && d.virtual === null
              ? "Varış havalimanına tıkla ya da panelden harita dışı bir şehir seç · Esc son adımı geri alır."
              : "Hattın uçları seçili · Esc son adımı geri alır.",
        ],
        cost: null,
        tone: "info",
      });
      return;
    }
    hint(p, {
      title: modeLineTitle(d.mode),
      lines: [
        d.insert
          ? `Araya eklenecek ${words.dat} tıkla · Esc eklemeyi geri alır.`
          : d.stops.length
            ? `Sıradaki ${words.dat} tıkla · Esc son adımı geri alır.`
            : `İlk ${words.dat} tıkla.`,
      ],
      cost: null,
      tone: "info",
    });
  }

  override click(p: PointerInfo): void {
    const d = useUI.getState().lineDraft;
    if (!d) return;
    const r = this.host.pick(p, true);
    let res: ActionResult | null = null;
    if (r.buildingId) res = this.host.lines.addStop(r.buildingId);
    else if (d.mode === "ferry" && r.tile && this.game.world.isWater(r.tile.x, r.tile.z)) res = this.host.lines.addWaypoint(r.tile.x, r.tile.z);
    if (res && !res.ok) this.host.report(res, null);
    else if (res?.message) this.host.report(res, null);
    this.hover(p.pointerType === "touch" ? null : p);
  }

  override cancel(): boolean {
    return this.host.lines.undo();
  }

  override refresh(): void {
    this.draw();
    super.refresh();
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
    const lines = [plan.tiles.length ? `${plan.tiles.length} kare${plan.bridgeTiles ? ` (${plan.bridgeTiles} karesi köprü)` : ""}` : "Bu güzergâhta yol yok."];
    if (plan.cut.buildings) lines.push(`Ağ bölünür: ${plan.cut.buildings} yapı${plan.cut.residents ? `, ${plan.cut.residents} sakin` : ""} kalan yol ağından kopar.`);
    hint(p, {
      title: plan.bridgeTiles ? "Köprü kaldır" : "Yol kaldır",
      lines,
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
    line: new LineTool(host),
    track: new TrackTool(host),
  };
}
