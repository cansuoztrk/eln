import { Engine } from "../engine/Engine";
import { CATEGORIES, getBuildingDef, type ServiceType } from "../game/catalog/buildings";
import { DIFFICULTIES, type DifficultyId } from "../game/economy/balance";
import { Economy, formatMoney } from "../game/economy/economy";
import { Game, type ActionResult, type CameraState } from "../game/game";
import { SaveError } from "../game/save/serialize";
import { formatMonth } from "../game/sim/calendar";
import { DEPARTURE_REASONS } from "../game/sim/events";
import type { NetworkKind } from "../game/sim/networks";
import { computeInfoLayer, INFO_LAYER_NAMES, INFO_LAYERS, type InfoLayerId } from "../game/sim/overlays";
import type { Speed } from "../game/sim/TimeSystem";
import { InputController } from "../input/InputController";
import { isMemoryOnly } from "../persistence/db";
import * as saves from "../persistence/saves";
import { readFlag, storeSettings, writeFlag, type Settings } from "../persistence/settings";
import {
  closeAllDialogs,
  closeDialog,
  floater,
  openDialog,
  toast,
  topDialog,
  useUI,
  type PanelId,
  type SimSnapshot,
  type StatsTab,
  type TerrainOptions,
  type ToolId,
} from "../store/ui";
import { generateGame } from "./generate";
import { decorateMenuWorld } from "./menuScene";
import { installTestHook } from "./testHook";
import { BuildTool, createTools, type PointerInfo, type Tool, type ToolHost } from "./tools";

/** Aynı türden olay bildirimi en fazla bu sıklıkta gösterilir (gerçek ms). */
const NOTICE_GAP_MS = 12_000;

/** Bu pencereler açıkken zaman durmaz (oyuncu şehri izlerken istatistiklere bakabilir). */
const LIVE_DIALOGS = new Set(["stats"]);

/** Menü arka planı her açılışta aynı manzarayı gösterir. */
const MENU_SEED = 51_120;

export function describeError(err: unknown): string {
  if (err instanceof SaveError) return err.message;
  if (err instanceof DOMException && (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED")) {
    return "Tarayıcının depolama alanı dolu. Eski kayıtları silip yeniden dene.";
  }
  if (err instanceof Error && err.message) return err.message;
  return "Beklenmeyen bir hata oluştu.";
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/**
 * Oyun oturumu: çizim motoru, oyun, araçlar, girdi ve kayıt arasındaki bağ.
 * Arayüz (React) yalnızca depodan okur ve buradaki yöntemleri çağırır.
 */
export class GameSession {
  engine: Engine | null = null;
  game: Game | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private input: InputController | null = null;
  private tools: Record<ToolId, Tool> | null = null;
  private tool: Tool | null = null;
  private menuGame: Game | null = null;
  private menuLoading: Promise<void> | null = null;
  private gameUnsubs: (() => void)[] = [];
  private savedRevision = 0;
  private lastSaveAt = 0;
  private saving: Promise<boolean> | null = null;
  private autosaveTimer: ReturnType<typeof setInterval> | null = null;
  private readonly heldKeys = new Set<string>();
  private cursor = "default";
  private grabbing = false;
  private frameUnsub: (() => void) | null = null;
  /** Kaydedilmemiş değişiklik onayından sonra yapılacak iş. */
  private afterLeave: (() => void | Promise<void>) | null = null;
  /** Olay bildirimlerinin son gösterildiği an (tür başına). */
  private readonly lastNotice = new Map<string, number>();
  /** Gün içinde memnuniyetsizlikten ayrılanlar (gün sonunda tek bildirim). */
  private unhappyToday = 0;
  /** Bilgi katmanının en son çizildiği simülasyon sürümü. */
  private layerVersion = -1;

  // ───────────── Kurulum ─────────────

  mount(canvas: HTMLCanvasElement): void {
    if (this.canvas === canvas) return;
    this.canvas = canvas;
    let engine: Engine;
    try {
      engine = new Engine(canvas);
    } catch {
      useUI.setState({
        fatal: "Bu tarayıcıda 3B çizim (WebGL) başlatılamadı. Donanım hızlandırmanın açık olduğundan emin ol ya da güncel bir tarayıcı dene.",
      });
      return;
    }
    this.engine = engine;
    engine.applySettings(useUI.getState().settings);
    this.input = new InputController(canvas, {
      camera: engine.camera,
      tool: () => (this.game ? this.tool : null),
      cancel: () => this.cancelTool(),
      invertWheel: () => useUI.getState().settings.invertWheel,
      setGrabbing: (on) => {
        this.grabbing = on;
        this.applyCursor();
      },
    });
    this.frameUnsub = engine.onFrame((dt) => this.frame(dt));
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("beforeunload", this.onBeforeUnload);
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.autosaveTimer = setInterval(() => this.autosaveTick(), 10_000);
    installTestHook(this);
    void this.refreshSaves();
    void this.showMenuBackdrop();
  }

  /** Her şeyi söker (sayfa kapanırken ya da geliştirmede modül yenilenirken). */
  unmount(): void {
    this.leaveGame();
    this.frameUnsub?.();
    this.frameUnsub = null;
    if (this.autosaveTimer) clearInterval(this.autosaveTimer);
    this.autosaveTimer = null;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("beforeunload", this.onBeforeUnload);
    this.canvas?.removeEventListener("webglcontextlost", this.onContextLost);
    this.input?.dispose();
    this.input = null;
    this.engine?.dispose();
    this.engine = null;
    this.canvas = null;
  }

  // ───────────── Menü ─────────────

  private async showMenuBackdrop(): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    if (!this.menuGame) {
      this.menuLoading ??= generateGame({ name: "ADA", seed: MENU_SEED, size: "small", difficulty: "creative" })
        .then((g) => {
          decorateMenuWorld(g);
          this.menuGame = g;
        })
        .catch(() => undefined);
      await this.menuLoading;
    }
    const g = this.menuGame;
    if (!g || this.game || useUI.getState().screen !== "menu") return;
    const w = g.world;
    const start = w.regions.find((r) => r.isStart) ?? w.regions[0];
    engine.attach(g, {
      menu: true,
      camera: { x: start ? start.cx : w.width / 2, z: start ? start.cz : w.height / 2, viewSize: 46, azimuth: Math.PI / 4 },
    });
    engine.setBorders(0);
  }

  async refreshSaves(): Promise<void> {
    try {
      const list = await saves.listSaves();
      useUI.setState({ saves: list, savesLoaded: true, memoryOnly: isMemoryOnly() });
    } catch (err) {
      useUI.setState({ savesLoaded: true });
      toast(`Kayıtlar okunamadı: ${describeError(err)}`, "error", 6000);
    }
  }

  private upsertSummary(summary: saves.SaveSummary): void {
    useUI.setState((s) => ({
      saves: [summary, ...s.saves.filter((x) => x.id !== summary.id)].sort((a, b) => b.savedAt - a.savedAt),
      memoryOnly: isMemoryOnly(),
    }));
  }

  // ───────────── Oyuna girme / çıkma ─────────────

  /** Yeni oyun: önizlemede üretilmiş dünya, seçilen ad ve zorlukla başlar. */
  async startNewGame(base: Game, name: string, difficulty: DifficultyId): Promise<void> {
    if (this.game && !(await this.prepareLeave(() => this.startNewGame(base, name, difficulty)))) return;
    const diff = DIFFICULTIES[difficulty];
    const game = new Game(base.world, new Economy(diff.money, diff.unlimited), {
      ...base.meta,
      name: name.trim() || "Takımadam",
      difficulty,
      createdAt: Date.now(),
      playTimeSec: 0,
    });
    this.enterGame(game, null);
    const start = game.world.regions.find((r) => r.isStart);
    toast(`${game.meta.name} kuruldu.${start ? ` İlk adan: ${start.name}.` : ""}`, "ok", 4200);
    await this.save("auto");
    if (!readFlag("helpSeen")) {
      writeFlag("helpSeen", true);
      openDialog("help");
    }
  }

  async loadGame(id: string): Promise<void> {
    if (this.game && !(await this.prepareLeave(() => this.loadGame(id)))) return;
    useUI.setState({ busy: "Kayıt açılıyor…" });
    try {
      const { game, camera } = await saves.restoreGame(id);
      this.enterGame(game, camera);
      toast(`${game.meta.name} açıldı.`, "ok", 2400);
    } catch (err) {
      toast(`Kayıt açılamadı: ${describeError(err)}`, "error", 6500);
    } finally {
      useUI.setState({ busy: null });
    }
  }

  async continueLatest(): Promise<void> {
    const latest = useUI.getState().saves[0];
    if (latest) await this.loadGame(latest.id);
  }

  private enterGame(game: Game, camera: CameraState | null): void {
    const engine = this.engine;
    if (!engine) return;
    this.leaveGame();
    this.game = game;
    engine.attach(game, camera ? { camera } : {});
    engine.setBorders(0.7);
    const host: ToolHost = {
      game,
      engine,
      settings: () => useUI.getState().settings,
      pick: (p: PointerInfo, withBuildings: boolean) => {
        const r = engine.pick(p.px, p.py, withBuildings);
        if (r.point) engine.setCursor(r.point.x, r.point.z);
        return r;
      },
      selectBuilding: (id) => this.selectBuilding(id),
      selectRegion: (id) => this.selectRegion(id),
      setTool: (id) => this.setTool(id),
      report: (res, at, quiet) => this.report(res, at, quiet),
      setCursor: (css) => {
        this.cursor = css;
        this.applyCursor();
      },
    };
    this.tools = createTools(host);
    this.tool = this.tools.select;
    this.tool.enter();
    this.savedRevision = game.revision;
    this.lastSaveAt = Date.now();
    const ev = game.events;
    this.gameUnsubs.push(
      ev.on("money", () => this.syncEconomy()),
      ev.on("changed", () => this.syncWorld()),
      ev.on("buildingRemoved", (b) => {
        if (useUI.getState().selectedBuildingId === b.id) this.selectBuilding(null);
      }),
      ev.on("simUpdated", () => this.syncSim()),
      ev.on("speedChanged", (speed) => useUI.setState({ speed })),
      ev.on("monthEnded", ({ report }) => {
        const net = report.net;
        const sign = net >= 0 ? "+" : "−";
        toast(
          `${formatMonth(report.year, report.month)} kapandı: gelir ${formatMoney(report.income)}, gider ${formatMoney(report.expense)}, net ${sign}${formatMoney(Math.abs(net))}.`,
          net >= 0 ? "ok" : "warn",
          6500,
        );
      }),
      ev.on("budgetWarning", ({ money, monthlyExpense, debt }) => {
        toast(
          debt
            ? `Kasa ekside (${formatMoney(money)}). Yeni yapı kurulamaz; vergileri ya da giderleri gözden geçir.`
            : `Bütçe azalıyor: kasada ${formatMoney(money)}, aylık gider yaklaşık ${formatMoney(monthlyExpense)}.`,
          "warn",
          8000,
        );
      }),
      ev.on("electricityOutage", ({ ids }) => this.notice("outage", `${ids.length} yapıda elektrik kesintisi: üretim yetmiyor. Yeni santral kur ya da tüketimi azalt.`, "warn")),
      ev.on("waterShortage", ({ ids }) => this.notice("shortage", `${ids.length} yapıda su yetmiyor. Su tesisi ya da depo ekle.`, "warn")),
      ev.on("electricityConnected", ({ ids }) => this.notice("powerOn", ids.length === 1 ? `${this.nameOf(ids[0])} elektriğe kavuştu.` : `${ids.length} yapıya elektrik geldi.`, "ok", 2600)),
      ev.on("waterConnected", ({ ids }) => this.notice("waterOn", ids.length === 1 ? `${this.nameOf(ids[0])} suya kavuştu.` : `${ids.length} yapıya su geldi.`, "ok", 2600)),
      ev.on("citizenDeparted", ({ people, reason }) => {
        if (reason === "unhappy") this.unhappyToday += people;
        else if (reason === "capacity") toast(`${people} kişi ${DEPARTURE_REASONS.capacity} yüzünden şehirden ayrıldı.`, "warn", 4200);
      }),
      ev.on("dayChanged", () => {
        if (this.unhappyToday > 0) {
          this.notice("unhappy", `${this.unhappyToday} kişi memnuniyetsizlikten şehirden ayrıldı. Mutluluk panelinde nedenleri gör.`, "warn", 5200);
          this.unhappyToday = 0;
        }
      }),
    );
    game.sim.time.setDaySeconds(useUI.getState().settings.daySeconds);
    this.layerVersion = -1;
    this.unhappyToday = 0;
    this.lastNotice.clear();
    useUI.setState({
      screen: "game",
      dialogs: [],
      gameId: game.meta.id,
      gameName: game.meta.name,
      tool: "select",
      category: null,
      buildDefId: null,
      buildRot: 0,
      roadRemove: false,
      selectedBuildingId: null,
      selectedRegionId: null,
      pending: null,
      hint: null,
      saveStatus: { state: "saved", at: Date.now(), message: null },
      clock: game.sim.time.minutes,
      speed: game.sim.speed,
      autoPaused: false,
      layer: "none",
      legend: null,
      panel: null,
      networkRemove: false,
    });
    engine.setInfoLayer(null);
    engine.setPipesVisible(false);
    this.syncEconomy();
    this.syncWorld();
    game.sim.refresh();
    if (this.input) this.input.enabled = true;
  }

  /** Oyunu bırakır (kaydetmez). */
  private leaveGame(): void {
    for (const u of this.gameUnsubs) u();
    this.gameUnsubs = [];
    this.input?.reset();
    if (this.input) this.input.enabled = false;
    this.tool?.exit();
    this.tool = null;
    this.tools = null;
    this.game = null;
    useUI.setState({ sim: null, legend: null, layer: "none", panel: null });
    this.engine?.detach();
    this.cursor = "default";
    this.applyCursor();
  }

  isDirty(): boolean {
    return !!this.game && this.game.revision !== this.savedRevision;
  }

  /**
   * Oyundan ayrılmadan önce: kaydedilmemiş değişiklik varsa otomatik kayıt açıkken
   * kaydeder, kapalıyken oyuncuya sorar. true dönerse ayrılmak güvenli.
   */
  private async prepareLeave(next: () => void | Promise<void>): Promise<boolean> {
    if (!this.isDirty()) return true;
    if (useUI.getState().settings.autosaveMinutes > 0 && (await this.save("auto"))) return true;
    this.afterLeave = next;
    openDialog("exitConfirm");
    return false;
  }

  /** Kaydedilmemiş değişiklik penceresinin yanıtı. */
  async resolveLeave(choice: "save" | "discard" | "cancel"): Promise<void> {
    closeDialog("exitConfirm");
    const next = this.afterLeave;
    this.afterLeave = null;
    if (choice === "cancel" || !next) return;
    if (choice === "save" && !(await this.save("manual"))) return;
    if (this.game) this.savedRevision = this.game.revision;
    await next();
  }

  async exitToMenu(): Promise<void> {
    if (!this.game) return;
    if (!(await this.prepareLeave(() => this.exitToMenu()))) return;
    this.leaveGame();
    useUI.setState({ screen: "menu", dialogs: [], hint: null, gameId: null, selectedBuildingId: null, selectedRegionId: null });
    await this.refreshSaves();
    await this.showMenuBackdrop();
  }

  // ───────────── Kayıt ─────────────

  async save(kind: "manual" | "auto"): Promise<boolean> {
    const game = this.game;
    const engine = this.engine;
    if (!game || !engine) return false;
    if (this.saving) {
      await this.saving;
      if (kind === "auto" && game.revision === this.savedRevision) return true;
    }
    const rev = game.revision;
    useUI.setState((s) => ({ saveStatus: { ...s.saveStatus, state: "saving", message: null } }));
    const job = (async (): Promise<boolean> => {
      try {
        const summary = await saves.persistGame(game, engine.camera.getState());
        if (this.game === game) {
          this.savedRevision = rev;
          this.lastSaveAt = Date.now();
          useUI.setState({ saveStatus: { state: game.revision === rev ? "saved" : "dirty", at: summary.savedAt, message: null } });
        }
        this.upsertSummary(summary);
        if (kind === "manual") toast(isMemoryOnly() ? "Kaydedildi (yalnızca bu oturumda: tarayıcı kalıcı depolamaya izin vermiyor)." : "Oyun kaydedildi.", "ok", 2600);
        return true;
      } catch (err) {
        const message = describeError(err);
        if (this.game === game) useUI.setState({ saveStatus: { state: "error", at: null, message } });
        toast(`Kaydedilemedi: ${message}`, "error", 7000);
        return false;
      }
    })();
    this.saving = job;
    try {
      return await job;
    } finally {
      if (this.saving === job) this.saving = null;
    }
  }

  async saveCopy(name: string): Promise<void> {
    const game = this.game;
    const engine = this.engine;
    if (!game || !engine) return;
    try {
      const summary = await saves.persistCopy(game, engine.camera.getState(), name);
      this.upsertSummary(summary);
      toast(`Kopya kaydedildi: ${summary.name}`, "ok", 3000);
    } catch (err) {
      toast(`Kopya kaydedilemedi: ${describeError(err)}`, "error", 6000);
    }
  }

  renameGame(name: string): void {
    const game = this.game;
    const clean = name.trim().slice(0, 40);
    if (!game || !clean || clean === game.meta.name) return;
    game.meta.name = clean;
    useUI.setState({ gameName: clean });
    void this.save("auto");
  }

  async deleteSave(id: string): Promise<void> {
    try {
      await saves.deleteSave(id);
      useUI.setState((s) => ({ saves: s.saves.filter((x) => x.id !== id) }));
      if (this.game?.meta.id === id) {
        // Açık oyunun kaydı silindi: bir sonraki kayıtta yeniden oluşur.
        this.savedRevision = -1;
        this.syncWorld();
      }
      toast("Kayıt silindi.", "info", 2400);
    } catch (err) {
      toast(`Silinemedi: ${describeError(err)}`, "error", 6000);
    }
  }

  async exportSave(id: string): Promise<void> {
    try {
      const file = await saves.downloadSave(id);
      toast(`Kayıt dosyası hazırlandı: ${file}`, "ok", 3600);
    } catch (err) {
      toast(`Dışa aktarılamadı: ${describeError(err)}`, "error", 6000);
    }
  }

  async importSave(file: File): Promise<void> {
    useUI.setState({ busy: "Kayıt dosyası okunuyor…" });
    try {
      const summary = await saves.importSaveFile(file);
      this.upsertSummary(summary);
      toast(`İçe aktarıldı: ${summary.name}`, "ok", 3600);
    } catch (err) {
      toast(`İçe aktarılamadı: ${describeError(err)}`, "error", 7000);
    } finally {
      useUI.setState({ busy: null });
    }
  }

  private autosaveTick(): void {
    const minutes = useUI.getState().settings.autosaveMinutes;
    if (!this.game || minutes <= 0 || !this.isDirty() || this.saving) return;
    if (Date.now() - this.lastSaveAt >= minutes * 60_000) void this.save("auto");
  }

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden" && this.isDirty() && useUI.getState().settings.autosaveMinutes > 0) void this.save("auto");
  };

  private onPageHide = (): void => {
    if (this.isDirty() && useUI.getState().settings.autosaveMinutes > 0) void this.save("auto");
  };

  private onBeforeUnload = (e: BeforeUnloadEvent): void => {
    if (!this.isDirty()) return;
    if (useUI.getState().settings.autosaveMinutes > 0) void this.save("auto");
    e.preventDefault();
    e.returnValue = "";
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.isDirty()) void this.save("auto");
    toast("Grafik bağlamı kaybedildi. İlerlemen kaydedildi; görüntü gelmezse sayfayı yenile.", "error", 9000);
  };

  // ───────────── Göstergeler ─────────────

  private syncEconomy(): void {
    const g = this.game;
    if (!g) return;
    const e = g.economy;
    useUI.setState({ money: e.money, unlimited: e.unlimited, ledger: e.ledger.slice(0, 30), spent: e.spent, refunded: e.refunded });
  }

  private syncWorld(): void {
    const g = this.game;
    if (!g) return;
    const regions = g.world.regions;
    const dirty = g.revision !== this.savedRevision;
    useUI.setState((s) => ({
      buildingCount: g.world.buildings.size,
      regionsUnlocked: regions.filter((r) => r.unlocked).length,
      regionsTotal: regions.length,
      worldRevision: g.revision,
      saveStatus: dirty && s.saveStatus.state !== "saving" && s.saveStatus.state !== "error" ? { ...s.saveStatus, state: "dirty" } : s.saveStatus,
    }));
    this.tool?.refresh();
  }

  /** Simülasyon özetini arayüze aktarır (her oyun saatinde ve şebeke değişince). */
  private syncSim(): void {
    const g = this.game;
    if (!g) return;
    const sim = g.sim;
    const city = sim.city;
    const snapshot: SimSnapshot = {
      version: sim.version,
      totals: sim.totals,
      taxes: { ...city.taxes },
      estimate: sim.monthEstimate(),
      reports: city.reports.slice(),
      samples: city.samples.slice(),
    };
    useUI.setState({ sim: snapshot, clock: sim.time.minutes, speed: sim.speed });
    if (useUI.getState().layer !== "none") this.updateLayer();
  }

  private notice(kind: string, text: string, tone: "info" | "ok" | "warn", ms = 4800): void {
    const now = Date.now();
    const last = this.lastNotice.get(kind) ?? 0;
    if (now - last < NOTICE_GAP_MS) return;
    this.lastNotice.set(kind, now);
    toast(text, tone, ms);
  }

  private nameOf(id: number): string {
    const b = this.game?.world.buildings.get(id);
    return b ? getBuildingDef(b.defId).name : "Yapı";
  }

  // ───────────── Zaman ─────────────

  setSpeed(speed: Speed): void {
    const g = this.game;
    if (!g) return;
    g.sim.setSpeed(speed);
    useUI.setState({ speed });
  }

  togglePause(): void {
    const g = this.game;
    if (!g) return;
    if (g.sim.speed === 0) this.setSpeed(this.resumeSpeed);
    else {
      this.resumeSpeed = g.sim.speed;
      this.setSpeed(0);
    }
  }

  private resumeSpeed: Speed = 1;

  setTaxes(t: { residential?: number; commercial?: number }): void {
    const g = this.game;
    if (!g) return;
    g.setTaxes(t);
    g.sim.ensureFresh();
  }

  // ───────────── Bilgi katmanları ve paneller ─────────────

  setLayer(id: InfoLayerId): void {
    const ui = useUI.getState();
    const next = ui.layer === id ? "none" : id;
    useUI.setState({ layer: next });
    this.layerVersion = -1;
    this.updateLayer();
    this.updatePipes();
  }

  setLayerService(type: ServiceType): void {
    useUI.setState({ layerService: type, layer: "coverage" });
    this.layerVersion = -1;
    this.updateLayer();
    this.updatePipes();
  }

  private updateLayer(): void {
    const g = this.game;
    const engine = this.engine;
    if (!g || !engine) return;
    const ui = useUI.getState();
    if (ui.layer === "none") {
      engine.setInfoLayer(null);
      if (ui.legend) useUI.setState({ legend: null });
      return;
    }
    if (this.layerVersion === g.sim.version) return;
    const data = computeInfoLayer(g.sim, ui.layer, ui.layerService);
    this.layerVersion = g.sim.version;
    engine.setInfoLayer(data);
    useUI.setState({ legend: data ? { id: data.id, items: data.legend, note: data.note } : null });
  }

  private updatePipes(): void {
    const ui = useUI.getState();
    this.engine?.setPipesVisible(ui.layer === "water" || (ui.tool === "network" && ui.networkKind === "water"));
  }

  setNetworkKind(kind: NetworkKind): void {
    useUI.setState({ networkKind: kind });
    if (useUI.getState().tool !== "network") this.setTool("network");
    this.updatePipes();
    this.tool?.refresh();
  }

  setNetworkRemove(on: boolean): void {
    useUI.setState({ networkRemove: on });
    this.tool?.refresh();
  }

  togglePanel(id: PanelId): void {
    useUI.setState((s) => ({ panel: s.panel === id ? null : id }));
  }

  openStats(tab?: StatsTab): void {
    if (tab) useUI.setState({ statsTab: tab });
    useUI.setState({ panel: null });
    openDialog("stats");
  }

  // ───────────── Araçlar ─────────────

  setTool(id: ToolId): void {
    const tools = this.tools;
    if (!tools) return;
    const next = tools[id];
    if (this.tool !== next) {
      this.input?.reset();
      this.tool?.exit();
      this.tool = next;
      useUI.setState({ tool: id, hint: null, pending: null, ...(id !== "build" ? { buildDefId: null, category: null } : {}) });
      next.enter();
    }
    this.updateGrid();
    this.updatePipes();
    next.refresh();
  }

  chooseBuilding(defId: string): void {
    if (!this.tools) return;
    useUI.setState({ buildDefId: defId, pending: null });
    if (useUI.getState().tool === "build") {
      this.tools.build.enter();
      this.tools.build.refresh();
    } else {
      this.setTool("build");
    }
    if (window.innerWidth < 720) useUI.setState({ category: null });
  }

  openCategory(id: (typeof CATEGORIES)[number]["id"] | null): void {
    useUI.setState((s) => ({ category: s.category === id ? null : id }));
  }

  rotateBuilding(): void {
    const t = this.tools?.build;
    if (t instanceof BuildTool && this.tool === t) t.rotate();
  }

  confirmPlacement(): void {
    const t = this.tools?.build;
    if (t instanceof BuildTool && this.tool === t) t.confirmPending();
  }

  /** Sağ tık / Esc: önce yarım işi, sonra aracı bırakır. */
  cancelTool(): boolean {
    if (this.tool?.cancel()) return true;
    if (this.tool && this.tool.id !== "select") {
      this.setTool("select");
      return true;
    }
    return false;
  }

  setTerrainOptions(patch: Partial<TerrainOptions>): void {
    useUI.setState((s) => ({ terrain: { ...s.terrain, ...patch } }));
    this.tool?.refresh();
  }

  setRoadRemove(on: boolean): void {
    useUI.setState({ roadRemove: on });
    this.tool?.refresh();
  }

  private updateGrid(): void {
    const tool = useUI.getState().tool;
    this.engine?.setGrid(useUI.getState().settings.showGrid && (tool === "build" || tool === "road" || tool === "network"));
  }

  private applyCursor(): void {
    if (this.canvas) this.canvas.style.cursor = this.grabbing ? "grabbing" : this.cursor;
  }

  // ───────────── Seçim ve paneller ─────────────

  selectBuilding(id: number | null): void {
    useUI.setState((s) => ({ selectedBuildingId: id, selectedRegionId: id ? null : s.selectedRegionId, confirmDemolish: false }));
    this.engine?.setSelected(id ?? 0);
    if (id) this.engine?.setRegionHighlight(-1);
  }

  selectRegion(id: number | null): void {
    useUI.setState((s) => ({ selectedRegionId: id, selectedBuildingId: id !== null ? null : s.selectedBuildingId }));
    if (id !== null) this.engine?.setSelected(0);
    this.engine?.setRegionHighlight(id ?? -1);
  }

  private screenOfBuilding(id: number): { px: number; py: number } | null {
    const b = this.game?.world.buildings.get(id);
    if (!b || !this.engine) return null;
    const p = this.engine.project(b.x + b.w / 2, b.baseHeight + 0.8, b.z + b.d / 2);
    return p.visible ? { px: p.x, py: p.y } : null;
  }

  upgradeSelected(): void {
    const id = useUI.getState().selectedBuildingId;
    if (!this.game || !id) return;
    const at = this.screenOfBuilding(id);
    this.report(this.game.upgradeBuilding(id), at);
  }

  demolishSelected(): void {
    const id = useUI.getState().selectedBuildingId;
    if (!this.game || !id) return;
    const at = this.screenOfBuilding(id);
    this.report(this.game.demolishBuilding(id), at);
  }

  unlockRegion(id: number): void {
    if (!this.game) return;
    const res = this.game.unlockRegion(id);
    this.report(res, null);
    if (res.ok) this.engine?.setRegionHighlight(id);
  }

  report(res: ActionResult, at: { px: number; py: number } | null, quiet = false): void {
    if (!res.ok) {
      toast(res.message, "warn", 3400);
      return;
    }
    const unlimited = this.game?.economy.unlimited ?? false;
    if (res.cost && at) {
      if (res.cost > 0) floater(at.px, at.py, unlimited ? formatMoney(res.cost) : `−${formatMoney(res.cost)}`, unlimited ? "info" : "spend");
      else floater(at.px, at.py, `+${formatMoney(-res.cost)}`, unlimited ? "info" : "gain");
    }
    if (!quiet && res.message) toast(res.message, "ok", 3000);
  }

  // ───────────── Kamera ─────────────

  focusBuilding(id: number): void {
    const b = this.game?.world.buildings.get(id);
    if (!b || !this.engine) return;
    this.engine.camera.flyTo(b.x + b.w / 2, b.z + b.d / 2, Math.min(this.engine.camera.viewTarget, 16));
  }

  focusRegion(id: number): void {
    const r = this.game?.world.regions[id];
    if (!r || !this.engine) return;
    this.engine.camera.flyTo(r.cx, r.cz, Math.max(this.engine.camera.viewTarget, 30));
  }

  goHome(): void {
    const g = this.game;
    const start = g?.world.regions.find((r) => r.isStart);
    if (start && this.engine) this.engine.camera.flyTo(start.cx, start.cz, 34);
  }

  overview(): void {
    const g = this.game;
    if (!g || !this.engine) return;
    this.engine.camera.flyTo(g.world.width / 2, g.world.height / 2, this.engine.camera.maxView);
  }

  rotateCamera(dir: 1 | -1): void {
    this.engine?.camera.rotate(dir);
  }

  zoom(dir: 1 | -1): void {
    const c = this.engine?.camera;
    if (!c) return;
    c.zoomAt(dir > 0 ? 0.72 : 1.38, c.viewportWidth / 2, c.viewportHeight / 2);
  }

  flyTo(x: number, z: number): void {
    this.engine?.camera.flyTo(x, z);
  }

  // ───────────── Ayarlar ─────────────

  updateSettings(patch: Partial<Settings>): void {
    const settings = { ...useUI.getState().settings, ...patch };
    useUI.setState({ settings });
    storeSettings(settings);
    this.engine?.applySettings(settings);
    this.game?.sim.time.setDaySeconds(settings.daySeconds);
    this.updateGrid();
    this.tool?.refresh();
  }

  // ───────────── Kare döngüsü ve klavye ─────────────

  private frame(dt: number): void {
    const engine = this.engine;
    if (!engine) return;
    const moved = engine.camera.changed;
    const ui = useUI.getState();
    if (this.game && this.heldKeys.size && !ui.dialogs.length) {
      let sx = 0;
      let sy = 0;
      for (const k of this.heldKeys) {
        const d = PAN_KEYS[k];
        if (d) {
          sx += d[0];
          sy += d[1];
        }
      }
      if (sx || sy) engine.camera.panScreen(Math.sign(sx), Math.sign(sy), dt);
    }
    this.input?.frame(moved);
    this.tool?.tick(dt);
    const game = this.game;
    if (game && ui.screen === "game") {
      game.meta.playTimeSec += dt;
      const sim = game.sim;
      // Menü ve ayar pencereleri açıkken zaman durur; istatistik penceresinde akmaya devam eder.
      const held = !!ui.busy || ui.dialogs.some((d) => !LIVE_DIALOGS.has(d));
      if (held) sim.ensureFresh();
      else sim.frame(dt);
      if (held !== ui.autoPaused) useUI.setState({ autoPaused: held });
      if (sim.time.minutes !== ui.clock) useUI.setState({ clock: sim.time.minutes });
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const ui = useUI.getState();
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
      e.preventDefault();
      if (this.game) void this.save("manual");
      return;
    }
    if (e.key === "Escape") {
      if (topDialog(ui)) {
        if (topDialog(ui) === "exitConfirm") void this.resolveLeave("cancel");
        else closeDialog();
        return;
      }
      if (!this.game) return;
      if (ui.layerMenu) {
        useUI.setState({ layerMenu: false });
        return;
      }
      if (ui.panel) {
        useUI.setState({ panel: null });
        return;
      }
      if (this.cancelTool()) return;
      if (ui.category) {
        useUI.setState({ category: null });
        return;
      }
      if (ui.selectedBuildingId || ui.selectedRegionId !== null) {
        this.selectBuilding(null);
        this.selectRegion(null);
        return;
      }
      openDialog("gameMenu");
      return;
    }
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.game || ui.screen !== "game" || ui.dialogs.length || ui.busy) return;

    if (PAN_KEYS[e.code]) {
      this.heldKeys.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      this.togglePause();
      return;
    }
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (digit && e.shiftKey) {
      // Shift+0: duraklat, Shift+1–3: hız.
      const n = Number(digit[1]);
      if (n <= 3) this.setSpeed(n as Speed);
      return;
    }
    if (digit) {
      const cat = CATEGORIES[Number(digit[1]) - 1];
      if (cat) useUI.setState({ category: cat.id });
      return;
    }
    switch (e.code) {
      case "KeyC":
        this.openStats();
        break;
      case "KeyL": {
        // Katmanlar sırayla: normal → elektrik → su → kapsam → yoğunluk → doluluk → mutluluk → normal
        const order: InfoLayerId[] = ["none", ...INFO_LAYERS.map((l) => l.id)];
        const next = order[(order.indexOf(ui.layer) + 1) % order.length];
        this.setLayer(next === "none" ? ui.layer : next);
        toast(next === "none" ? "Normal görünüm." : `Bilgi katmanı: ${INFO_LAYER_NAMES[next]}.`, "info", 1400);
        break;
      }
      case "KeyN":
        this.setTool("network");
        break;
      case "KeyQ":
        this.rotateCamera(-1);
        break;
      case "KeyE":
        this.rotateCamera(1);
        break;
      case "KeyR":
        this.rotateBuilding();
        break;
      case "KeyB":
        useUI.setState((s) => ({ category: s.category ? null : (CATEGORIES[0]?.id ?? null) }));
        break;
      case "KeyV":
        this.setTool("select");
        break;
      case "KeyY":
        this.setTool("road");
        break;
      case "KeyX":
        this.setTool("bulldoze");
        break;
      case "KeyT":
        this.setTool("terrain");
        break;
      case "KeyI":
        this.setTool("regions");
        break;
      case "KeyG":
        this.updateSettings({ showGrid: !ui.settings.showGrid });
        toast(ui.settings.showGrid ? "Izgara kapalı." : "Izgara açık.", "info", 1400);
        break;
      case "KeyM":
        useUI.setState({ showMinimap: !ui.showMinimap });
        break;
      case "KeyH":
        openDialog("help");
        break;
      case "KeyF":
        if (ui.selectedBuildingId) this.focusBuilding(ui.selectedBuildingId);
        break;
      case "Home":
        this.goHome();
        break;
      case "Equal":
      case "NumpadAdd":
        this.zoom(1);
        break;
      case "Minus":
      case "NumpadSubtract":
        this.zoom(-1);
        break;
      case "Delete":
      case "Backspace":
        if (ui.selectedBuildingId) {
          if (ui.confirmDemolish) this.demolishSelected();
          else useUI.setState({ confirmDemolish: true });
        }
        break;
      default:
        if (e.key === "?") openDialog("help");
        return;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onBlur = (): void => {
    this.heldKeys.clear();
  };

  closeDialogs(): void {
    closeAllDialogs();
  }
}

export const session = new GameSession();
