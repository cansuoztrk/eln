import { create } from "zustand";
import type { AircraftId } from "../game/catalog/air";
import type { CategoryId, ServiceType } from "../game/catalog/buildings";
import type { TrackTypeId } from "../game/catalog/rail";
import { DEFAULT_BRIDGE_TYPE, DEFAULT_ROAD_TYPE, isRailMode, type BridgeTypeId, type LineModeId, type RoadTypeId } from "../game/catalog/transport";
import type { Rotation } from "../game/core/math";
import type { Transaction } from "../game/economy/economy";
import type { TerrainOp } from "../game/rules/terrainTools";
import { AIR, TRANSIT } from "../game/sim/balance";
import type { NetworkKind } from "../game/sim/networks";
import type { InfoLayerId, LegendItem } from "../game/sim/overlays";
import type { CityTotals, DaySample, MonthAccount, MonthReport } from "../game/sim/state";
import type { ModeView } from "../game/sim/transitStats";
import type { Speed } from "../game/sim/TimeSystem";
import { Terrain, type TerrainId, type TreeKindId } from "../game/world/terrain";
import type { SaveSummary } from "../persistence/db";
import { loadSettings, type Settings } from "../persistence/settings";
import type { DraftStops } from "../game/transport/lineDraft";

export type Screen = "menu" | "game";
export type ToolId = "select" | "build" | "road" | "network" | "bulldoze" | "terrain" | "regions" | "line" | "track";
/** Yol aracının işi: yol yapmak (ya da türünü değiştirmek), köprü kurmak, kaldırmak. */
export type RoadMode = "build" | "bridge" | "remove";
export type DialogId = "newGame" | "saves" | "settings" | "help" | "gameMenu" | "exitConfirm" | "saveCopy" | "stats";
/** Üst çubuktan açılan özet paneller. */
export type PanelId = "economy" | "city" | "infra" | "transport";
export type StatsTab = "general" | "economy" | "energy" | "water" | "services" | "population" | "transport";
/** Ulaşım istatistiklerinin alt bölümü. */
export type TransportView = "overview" | "journeys" | "hubs" | ModeView;

/** Hat aracında kurulan ya da düzenlenen hat (oyuncunun sırayla seçtiği duraklar). */
export interface LineDraftState extends DraftStops {
  mode: LineModeId;
  headway: number;
  /** Sefer saatleri ve gece seferi aralığı (0: yok). */
  firstHour: number;
  lastHour: number;
  nightHeadway: number;
  name: string;
  /** Raylı ve uçuş hattı: satın alınmış (düzenlemede alınacak ya da satılacak) araç; otobüs ve feribotta 0. */
  vehicles: number;
  /** Uçuş hattı: uçak türü (diğer hatlarda null). */
  aircraft: AircraftId | null;
  /** Uçuş hattı: harita dışındaki varış (null: varış haritadaki ikinci havalimanı). */
  virtual: string | null;
  /** Hat rengi (`LINE_COLORS` dizini); null: oyuncu seçmedi, yeni hat sıradaki rengi alır. */
  color: number | null;
  /** Düzenlenen hattın kimliği (yeni hatta null). */
  editing: number | null;
}

export function emptyLineDraft(mode: LineModeId): LineDraftState {
  return {
    mode,
    stops: [],
    waypoints: [],
    loop: false,
    headway: TRANSIT.defaultHeadway[mode],
    firstHour: TRANSIT.serviceStartHour,
    lastHour: TRANSIT.serviceEndHour,
    nightHeadway: 0,
    name: "",
    vehicles: isRailMode(mode) ? TRANSIT.defaultRailVehicles : mode === "air" ? AIR.defaultAircraft : 0,
    aircraft: mode === "air" ? "turboprop" : null,
    virtual: null,
    color: null,
    editing: null,
    insert: null,
  };
}

/** Şehir simülasyonunun arayüze yansıyan özeti (her oyun saatinde ve şebeke değişince). */
export interface SimSnapshot {
  version: number;
  totals: CityTotals;
  taxes: { residential: number; commercial: number };
  estimate: { soFar: MonthAccount; projected: MonthAccount; rates: MonthAccount };
  /** Kapanmış aylar (eskiden yeniye). */
  reports: readonly MonthReport[];
  /** Günlük örnekler (eskiden yeniye). */
  samples: readonly DaySample[];
}

/** Açık bilgi katmanının lejantı. */
export interface LayerLegend {
  id: InfoLayerId;
  items: LegendItem[];
  note: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "ok" | "warn" | "error";
}

/** İmlecin yanında beliren bilgi (maliyet, uyarı). Ekran koordinatı CSS pikseli. */
export interface CursorHint {
  x: number;
  y: number;
  title: string;
  lines: string[];
  cost: number | null;
  tone: "ok" | "warn" | "error" | "info";
}

/** Bir işlemin ardından yükselip kaybolan tutar (−90.000 ₺ gibi). */
export interface Floater {
  id: number;
  x: number;
  y: number;
  text: string;
  tone: "spend" | "gain" | "info";
}

export interface SaveStatus {
  state: "idle" | "saving" | "saved" | "dirty" | "error";
  at: number | null;
  message: string | null;
}

export interface TerrainOptions {
  op: TerrainOp;
  radius: number;
  strength: number;
  paint: TerrainId;
  treeKind: TreeKindId | "auto";
}

/** Dokunmatik ekranda yerleştirme onayı bekleyen yapı. */
export interface PendingPlacement {
  ok: boolean;
}

export interface UIState {
  screen: Screen;
  /** Açık pencereler yığını: üstteki görünür, Esc bir öncekine döner. */
  dialogs: DialogId[];
  fatal: string | null;
  busy: string | null;
  settings: Settings;
  memoryOnly: boolean;

  saves: SaveSummary[];
  savesLoaded: boolean;

  // ── Oyun içi göstergeler (oyun olaylarından güncellenir) ──
  gameId: string | null;
  gameName: string;
  money: number;
  unlimited: boolean;
  ledger: Transaction[];
  spent: number;
  refunded: number;
  buildingCount: number;
  regionsUnlocked: number;
  regionsTotal: number;
  /** Dünya her değiştiğinde artar: türetilmiş bilgileri gösteren paneller yenilenir. */
  worldRevision: number;
  saveStatus: SaveStatus;

  // ── Araçlar ──
  tool: ToolId;
  category: CategoryId | null;
  buildDefId: string | null;
  buildRot: Rotation;
  roadMode: RoadMode;
  roadType: RoadTypeId;
  bridgeType: BridgeTypeId;
  /** Ray aracının türü ve işi (döşe / kaldır). */
  trackType: TrackTypeId;
  trackRemove: boolean;
  lineDraft: LineDraftState | null;
  /** Ayrıntısı açık yol karesi. */
  selectedRoadTile: number | null;
  /** Paneli açık hat. */
  selectedLineId: number | null;
  terrain: TerrainOptions;
  selectedBuildingId: number | null;
  selectedRegionId: number | null;
  /** Seçili yapının yıkımı için ikinci onay bekleniyor. */
  confirmDemolish: boolean;
  pending: PendingPlacement | null;
  hint: CursorHint | null;
  floaters: Floater[];
  toasts: Toast[];
  showMinimap: boolean;
  touchUI: boolean;

  // ── Şehir simülasyonu ──
  sim: SimSnapshot | null;
  /** Oyun saati (01.01.2026'dan bu yana oyun dakikası). */
  clock: number;
  speed: Speed;
  /** Bir pencere açıkken zaman kendiliğinden durur (hız ayarı değişmez). */
  autoPaused: boolean;
  layer: InfoLayerId;
  layerService: ServiceType;
  legend: LayerLegend | null;
  networkKind: NetworkKind;
  networkRemove: boolean;
  panel: PanelId | null;
  /** Bilgi katmanı seçim menüsü açık mı. */
  layerMenu: boolean;
  statsTab: StatsTab;
  statsTransport: TransportView;
}

function detectTouch(): boolean {
  try {
    return typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

export const useUI = create<UIState>(() => ({
  screen: "menu",
  dialogs: [],
  fatal: null,
  busy: null,
  settings: loadSettings(),
  memoryOnly: false,
  saves: [],
  savesLoaded: false,
  gameId: null,
  gameName: "",
  money: 0,
  unlimited: false,
  ledger: [],
  spent: 0,
  refunded: 0,
  buildingCount: 0,
  regionsUnlocked: 0,
  regionsTotal: 0,
  worldRevision: 0,
  saveStatus: { state: "idle", at: null, message: null },
  tool: "select",
  category: null,
  buildDefId: null,
  buildRot: 0,
  roadMode: "build",
  roadType: DEFAULT_ROAD_TYPE,
  bridgeType: DEFAULT_BRIDGE_TYPE,
  trackType: 1,
  trackRemove: false,
  lineDraft: null,
  selectedRoadTile: null,
  selectedLineId: null,
  terrain: { op: "raise", radius: 2.5, strength: 0.6, paint: Terrain.Grass, treeKind: "auto" },
  selectedBuildingId: null,
  selectedRegionId: null,
  confirmDemolish: false,
  pending: null,
  hint: null,
  floaters: [],
  toasts: [],
  showMinimap: typeof window === "undefined" ? true : window.innerWidth > 720,
  touchUI: detectTouch(),
  sim: null,
  clock: 0,
  speed: 1,
  autoPaused: false,
  layer: "none",
  layerService: "health",
  legend: null,
  networkKind: "power",
  networkRemove: false,
  panel: null,
  layerMenu: false,
  statsTab: "general",
  statsTransport: "overview",
}));

// ───────────── Küçük yardımcı eylemler ─────────────

let toastSeq = 1;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function toast(text: string, tone: Toast["tone"] = "info", ms = 3600): void {
  const id = toastSeq++;
  useUI.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
  toastTimers.set(
    id,
    setTimeout(() => dismissToast(id), ms),
  );
}

export function dismissToast(id: number): void {
  const t = toastTimers.get(id);
  if (t) clearTimeout(t);
  toastTimers.delete(id);
  useUI.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
}

let floaterSeq = 1;

export function floater(x: number, y: number, text: string, tone: Floater["tone"]): void {
  const id = floaterSeq++;
  useUI.setState((s) => ({ floaters: [...s.floaters.slice(-5), { id, x, y, text, tone }] }));
  setTimeout(() => useUI.setState((s) => ({ floaters: s.floaters.filter((f) => f.id !== id) })), 1400);
}

export function openDialog(id: DialogId): void {
  useUI.setState((s) => ({ dialogs: [...s.dialogs.filter((d) => d !== id), id] }));
}

export function closeDialog(id?: DialogId): void {
  useUI.setState((s) => {
    if (!s.dialogs.length) return s;
    if (!id) return { dialogs: s.dialogs.slice(0, -1) };
    return { dialogs: s.dialogs.filter((d) => d !== id) };
  });
}

export function closeAllDialogs(): void {
  useUI.setState({ dialogs: [] });
}

export function topDialog(s: UIState): DialogId | null {
  return s.dialogs.length ? s.dialogs[s.dialogs.length - 1] : null;
}
