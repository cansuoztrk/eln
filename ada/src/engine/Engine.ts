import * as THREE from "three";
import { getBuildingDef, type BuildingDef } from "../game/catalog/buildings";
import { hashString } from "../game/core/rng";
import type { CameraState, Game } from "../game/game";
import { MAX_HEIGHT, SEA_LEVEL, World } from "../game/world/world";
import { BUILD_ANIM, BuildingLayer } from "./buildings/BuildingLayer";
import { createBuildingMaterial, createBuildingUniforms } from "./buildings/buildingMaterial";
import { buildModel, rotatedSize, type ModelPlacement } from "./buildings/models";
import { CameraController, ELEVATION } from "./camera";
import { Effects } from "./effects/Effects";
import type { InfoLayerData } from "../game/sim/overlays";
import { NetworkLayer } from "./networks/NetworkLayer";
import { GhostBuilding, type GhostState } from "./overlays/GhostBuilding";
import { TileOverlay, type OverlayTile } from "./overlays/TileOverlay";
import { TIME } from "../game/sim/balance";
import { daylight } from "./daylight";
import { LIGHT, SKY, SKY_NIGHT, SKY_TWILIGHT } from "./palette";
import { BridgeLayer } from "./roads/BridgeLayer";
import { DeckHeights } from "./roads/deck";
import { RoadLayer } from "./roads/RoadLayer";
import { TrackHeights } from "./rail/geometry";
import { TrackLayer } from "./rail/TrackLayer";
import { TrainLayer } from "./rail/TrainLayer";
import { AircraftLayer } from "./air/AircraftLayer";
import { TunnelLayer } from "./rail/TunnelLayer";
import { createSharedUniforms, type SharedUniforms } from "./shared";
import { TerrainLayer } from "./terrain/TerrainLayer";
import { WorldTextures } from "./textures";
import { TreeLayer } from "./trees/TreeLayer";
import { VehicleLayer, type ViewRect } from "./vehicles/VehicleLayer";
import { WaterLayer } from "./water/WaterLayer";

export type ShadowQuality = "off" | "low" | "high";
export type Resolution = "auto" | "low" | "high";

export interface EngineSettings {
  shadows: ShadowQuality;
  resolution: Resolution;
  reducedMotion: boolean;
  /** Oyun saatine göre gün ışığı ve gece. Kapalıyken hep öğle ışığı. */
  dayNight: boolean;
  /** Yollarda araçlar, otobüsler ve feribotlar. Kapalıyken araç katmanı hiç çalışmaz. */
  vehicles: boolean;
}

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  shadows: "high",
  resolution: "auto",
  reducedMotion: false,
  dayNight: true,
  vehicles: true,
};

export interface PickResult {
  tile: { x: number; z: number } | null;
  point: THREE.Vector3 | null;
  buildingId: number | null;
}

interface Layers {
  textures: WorldTextures;
  terrain: TerrainLayer;
  water: WaterLayer;
  trees: TreeLayer;
  /** Köprü tabliyesi yükseklikleri (yol, köprü, vurgu ve araçlar ortak kullanır). */
  deck: DeckHeights;
  roads: RoadLayer;
  bridges: BridgeLayer;
  /** Aşama 4: ray köprüsü tabliyeleri, ray yükseklikleri, yüzey rayları ve ray köprüleri. */
  railDeck: DeckHeights;
  railHeights: TrackHeights;
  tracks: TrackLayer;
  railBridges: BridgeLayer;
  /** Yer altı görünümü (bilgi katmanı "underground" açıkken). */
  tunnels: TunnelLayer;
  /** Görsel araçlar: yol araçları, otobüsler, feribotlar. */
  vehicles: VehicleLayer;
  /** Raylı hatların trenleri (metro yalnızca yer altı görünümünde). */
  trains: TrainLayer;
  /** Uçuş hatlarının uçakları (park, taksi, kalkış, iniş). */
  aircraft: AircraftLayer;
  buildings: BuildingLayer;
  ghost: GhostBuilding;
  tiles: TileOverlay;
  hover: TileOverlay;
  /** Seçili yol kesimi ya da hat güzergâhı (araç önizlemelerinin altında). */
  selection: TileOverlay;
  effects: Effects;
  networks: NetworkLayer;
  /** Bilgi katmanı: kare renkleri. */
  infoTiles: THREE.DataTexture;
}

/** Yapı bilgi rengi dokusunun genişliği (kimlikler satır satır dizilir). */
const INFO_BLD_WIDTH = 256;

const SUN_DIR = new THREE.Vector3(-0.55, 1.05, 0.62).normalize();

const C = (hex: string) => new THREE.Color(hex);
const DAY_COL = { bg: C(SKY.background), sky: C(SKY.hemiSky), ground: C(SKY.hemiGround), sun: C(SKY.sun) };
const NIGHT_COL = { bg: C(SKY_NIGHT.background), sky: C(SKY_NIGHT.hemiSky), ground: C(SKY_NIGHT.hemiGround), sun: C(SKY_NIGHT.sun) };
const DUSK_COL = { bg: C(SKY_TWILIGHT.background), sky: C(SKY_TWILIGHT.hemiSky), sun: C(SKY_TWILIGHT.sun) };

/**
 * Çizim motoru: sahne, ışıklar, kamera ve katmanlar. Oyun durumunu yalnızca okur;
 * değişiklikleri oyunun yaydığı olaylardan öğrenir ve etkilenen parçaları günceller.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new CameraController();
  readonly shared: SharedUniforms = createSharedUniforms();
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly canvas: HTMLCanvasElement;
  private layers: Layers | null = null;
  private game: Game | null = null;
  private unsubs: (() => void)[] = [];
  private raf = 0;
  private last = 0;
  private time = 0;
  private shadowDirty = true;
  private settings: EngineSettings = { ...DEFAULT_ENGINE_SETTINGS };
  private readonly frameListeners = new Set<(dt: number) => void>();
  private readonly resizeObserver: ResizeObserver;
  private readonly pickRay = new THREE.Ray();
  private readonly thumbCache = new Map<string, string>();
  private disposed = false;
  private infoTarget = 0;
  private infoBld: THREE.DataTexture | null = null;
  private readonly tmpGround = new THREE.Vector3();
  /** Ana menü arka planı (her zaman gündüz). */
  private menu = false;
  /** Gün ışığı: yumuşatılmış gece payı ve alacakaranlık; son uygulanan değerler. */
  private night = 0;
  private twilight = 0;
  private litNight = -1;
  private litTwilight = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setClearColor(SKY.background, 1);
    this.scene.background = new THREE.Color(SKY.background);

    this.hemi = new THREE.HemisphereLight(SKY.hemiSky, SKY.hemiGround, 1.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(SKY.sun, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    if (canvas.parentElement) this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  get world(): World | null {
    return this.game?.world ?? null;
  }

  get elapsed(): number {
    return this.time;
  }

  // ───────────── Ayarlar ve boyut ─────────────

  applySettings(s: EngineSettings): void {
    this.settings = { ...s };
    const shadows = s.shadows !== "off";
    this.sun.castShadow = shadows;
    const size = s.shadows === "high" ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.camera.reducedMotion = s.reducedMotion;
    if (!s.vehicles) {
      this.layers?.vehicles.clear();
      this.layers?.trains.clear();
      this.layers?.aircraft.clear();
    }
    this.resize();
    this.shadowDirty = true;
  }

  private pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    if (this.settings.resolution === "low") return Math.min(dpr, 1);
    if (this.settings.resolution === "high") return Math.min(dpr, 3);
    return Math.min(dpr, 2);
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.camera.setViewport(w, h);
  }

  onFrame(fn: (dt: number) => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  // ───────────── Oyuna bağlanma ─────────────

  attach(game: Game, opts: { camera?: CameraState; menu?: boolean } = {}): void {
    this.detach();
    this.game = game;
    const world = game.world;
    this.shared.uMapSize.value.set(world.width, world.height);
    const textures = new WorldTextures(world);
    this.shared.uLockTex.value = textures.lock;
    const infoTiles = new THREE.DataTexture(new Uint8Array(world.width * world.height * 4), world.width, world.height, THREE.RGBAFormat, THREE.UnsignedByteType);
    infoTiles.colorSpace = THREE.SRGBColorSpace;
    infoTiles.magFilter = THREE.NearestFilter;
    infoTiles.minFilter = THREE.NearestFilter;
    infoTiles.needsUpdate = true;
    this.shared.uInfoTex.value = infoTiles;
    this.shared.uInfoOn.value = 0;
    this.infoTarget = 0;
    const deck = new DeckHeights(world);
    const railDeck = new DeckHeights(world, (w) => w.trackBridge);
    const railHeights = new TrackHeights(world, deck, railDeck);
    const layers: Layers = {
      textures,
      terrain: new TerrainLayer(world, this.shared, textures),
      water: new WaterLayer(world, this.shared, textures),
      trees: new TreeLayer(world, this.shared),
      deck,
      roads: new RoadLayer(world, this.shared, deck),
      bridges: new BridgeLayer(world, this.shared, deck),
      railDeck,
      railHeights,
      tracks: new TrackLayer(world, this.shared, railHeights),
      railBridges: new BridgeLayer(world, this.shared, railDeck),
      tunnels: new TunnelLayer(world, () => game.sim.transit.plans().values()),
      vehicles: new VehicleLayer(world, this.shared, deck),
      trains: new TrainLayer(world, this.shared, railHeights),
      aircraft: new AircraftLayer(this.shared, SUN_DIR),
      buildings: new BuildingLayer(world, this.shared),
      ghost: new GhostBuilding(world, this.shared),
      tiles: new TileOverlay(world, 5, deck),
      hover: new TileOverlay(world, 4, deck),
      selection: new TileOverlay(world, 3, deck),
      effects: new Effects(),
      networks: new NetworkLayer(world),
      infoTiles,
    };
    layers.buildings.setAll(world.buildings.values());
    this.scene.add(
      layers.terrain.group,
      layers.water.mesh,
      layers.trees.group,
      layers.roads.group,
      layers.bridges.group,
      layers.tracks.group,
      layers.railBridges.group,
      layers.vehicles.group,
      layers.trains.group,
      layers.aircraft.group,
      layers.buildings.group,
      layers.tunnels.group,
      layers.ghost.mesh,
      layers.tiles.mesh,
      layers.hover.mesh,
      layers.selection.mesh,
      layers.effects.group,
      layers.networks.group,
    );
    this.layers = layers;

    this.camera.setMapSize(world.width, world.height);
    if (opts.camera) {
      this.camera.setState(opts.camera);
    } else {
      const start = world.regions.find((r) => r.isStart) ?? world.regions[0];
      this.camera.setState({ x: start?.cx ?? world.width / 2, z: start?.cz ?? world.height / 2, viewSize: 34, azimuth: Math.PI / 4 });
    }
    this.camera.orbitSpeed = opts.menu ? 0.05 : 0;
    this.menu = !!opts.menu;

    const ev = game.events;
    // Park yerinin ya da terminalin önündeki taksi yolu apron betonuyla döşenir, hazır havalimanının pist ışıklarını
    // ray katmanı çizer: yapı gelince ya da gidince o bölge yeniden çizilir.
    const apronChanged = (b: { defId: string; x: number; z: number; w: number; d: number }) => {
      const kind = getBuildingDef(b.defId).air?.kind;
      if (kind === "stand" || kind === "terminal" || kind === "regional") layers.tracks.updateTileRect({ x0: b.x - 1, z0: b.z - 1, x1: b.x + b.w, z1: b.z + b.d });
    };
    this.unsubs.push(
      ev.on("terrain", (r) => {
        layers.terrain.updateVertexRect(r);
        layers.textures.updateHeights(r);
        const tr = { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1, z1: r.z1 };
        layers.trees.updateTileRect(tr);
        // Köprü uçlarındaki arazi tabliyenin yüksekliğini belirler.
        const spans = layers.deck.spansNear(tr);
        if (spans) {
          layers.deck.rebuild(world);
          layers.bridges.rebuild();
          layers.roads.updateTileRect(spans);
          layers.tracks.updateTileRect(spans);
        }
        const railSpans = layers.railDeck.spansNear(tr);
        if (railSpans) {
          layers.railDeck.rebuild(world);
          layers.railBridges.rebuild();
          layers.tracks.updateTileRect(railSpans);
        }
        layers.roads.updateTileRect(tr);
        layers.tracks.updateTileRect(tr);
        layers.networks.markAll();
        this.shadowDirty = true;
      }),
      ev.on("network", (e) => {
        if (e.kind === "power") layers.networks.markPower();
        else layers.networks.markPipes();
      }),
      ev.on("tiles", (r) => {
        layers.terrain.updateTileRect(r);
        layers.trees.updateTileRect(r);
        this.shadowDirty = true;
      }),
      ev.on("roads", (r) => {
        const before = layers.deck.spansNear(r);
        layers.deck.rebuild(world);
        const after = layers.deck.spansNear(r);
        if (before || after) layers.bridges.rebuild();
        layers.roads.updateTileRect(r);
        // Sokak tramvayı ve demiryolu geçidi altındaki yola göre çizilir.
        layers.tracks.updateTileRect(r);
        // Yol karesindeki direk kenara çekilir.
        layers.networks.markPower();
        this.shadowDirty = true;
      }),
      ev.on("tracks", (e) => {
        if (e.level === 0) {
          const before = layers.railDeck.spansNear(e.rect);
          layers.railDeck.rebuild(world);
          const after = layers.railDeck.spansNear(e.rect);
          if (before || after) layers.railBridges.rebuild();
          layers.tracks.updateTileRect(e.rect);
        }
        layers.tunnels.markDirty();
        this.shadowDirty = true;
      }),
      ev.on("lines", () => layers.tunnels.markDirty()),
      ev.on("buildingAdded", (b) => {
        layers.networks.markAll();
        layers.tunnels.markDirty();
        apronChanged(b);
        layers.buildings.set(b, this.time);
        layers.effects.dust(b.x, b.z, b.x + b.w, b.z + b.d, b.baseHeight, this.time);
        layers.effects.ring(b.x + b.w / 2, b.z + b.d / 2, b.baseHeight, Math.max(b.w, b.d) * 0.85, this.time, "#bff5dc");
      }),
      ev.on("buildingRemoved", (b) => {
        layers.networks.markAll();
        layers.tunnels.markDirty();
        apronChanged(b);
        layers.buildings.remove(b.id);
        layers.effects.dust(b.x, b.z, b.x + b.w, b.z + b.d, b.baseHeight, this.time, 1.4);
      }),
      ev.on("buildingChanged", (b) => {
        layers.buildings.set(b, this.time - BUILD_ANIM * 0.45);
        layers.effects.ring(b.x + b.w / 2, b.z + b.d / 2, b.baseHeight, Math.max(b.w, b.d) * 0.9, this.time, "#ffe39a");
      }),
      ev.on("region", () => {
        layers.textures.updateLocks();
        this.shadowDirty = true;
      }),
    );
    this.shadowDirty = true;
  }

  detach(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    const L = this.layers;
    if (L) {
      this.scene.remove(
        L.terrain.group,
        L.water.mesh,
        L.trees.group,
        L.roads.group,
        L.bridges.group,
        L.tracks.group,
        L.railBridges.group,
        L.tunnels.group,
        L.vehicles.group,
        L.trains.group,
        L.aircraft.group,
        L.buildings.group,
        L.ghost.mesh,
        L.tiles.mesh,
        L.hover.mesh,
        L.selection.mesh,
        L.effects.group,
        L.networks.group,
      );
      L.terrain.dispose();
      L.water.dispose();
      L.trees.dispose();
      L.roads.dispose();
      L.bridges.dispose();
      L.tracks.dispose();
      L.railBridges.dispose();
      L.tunnels.dispose();
      L.vehicles.dispose();
      L.trains.dispose();
      L.aircraft.dispose();
      L.buildings.dispose();
      L.ghost.dispose();
      L.tiles.dispose();
      L.hover.dispose();
      L.selection.dispose();
      L.effects.dispose();
      L.networks.dispose();
      L.infoTiles.dispose();
      L.textures.dispose();
    }
    this.shared.uLockTex.value = null;
    this.shared.uInfoTex.value = null;
    this.shared.uInfoOn.value = 0;
    this.infoTarget = 0;
    this.layers = null;
    this.game = null;
  }

  setMenuMode(menu: boolean): void {
    this.camera.orbitSpeed = menu ? 0.05 : 0;
    this.menu = menu;
  }

  /**
   * Gün ışığı (yalnızca görünüm): oyun saatine göre ışıkların rengi ve şiddeti, gökyüzü ve
   * gece payı (`uNight`: pencereler, farlar). Ayar kapalıyken ya da menüde hep gündüz. Bilgi
   * katmanı açıkken gece etkisi azalır, katman renkleri okunur kalır.
   */
  private updateDaylight(dt: number): void {
    let target = { night: 0, twilight: 0 };
    const g = this.game;
    if (g && !this.menu && this.settings.dayNight) {
      const t = g.sim.time;
      target = daylight(((t.minutes + t.stepFraction * TIME.stepMinutes) / 60) % 24);
    }
    const k = this.settings.reducedMotion ? 1 : Math.min(1, dt * 1.5);
    this.night += (target.night - this.night) * k;
    this.twilight += (target.twilight - this.twilight) * k;
    const info = this.shared.uInfoOn.value;
    const n = this.night * (1 - 0.7 * info);
    const tw = this.twilight * (1 - info) * Math.min(1, this.night * 2.5 + 0.15);
    if (Math.abs(n - this.litNight) < 5e-4 && Math.abs(tw - this.litTwilight) < 5e-4) return;
    this.litNight = n;
    this.litTwilight = tw;
    this.shared.uNight.value = n;
    const bg = this.scene.background as THREE.Color;
    bg.lerpColors(DAY_COL.bg, NIGHT_COL.bg, n).lerp(DUSK_COL.bg, 0.35 * tw);
    this.hemi.color.lerpColors(DAY_COL.sky, NIGHT_COL.sky, n).lerp(DUSK_COL.sky, 0.45 * tw);
    this.hemi.groundColor.lerpColors(DAY_COL.ground, NIGHT_COL.ground, n);
    this.sun.color.lerpColors(DAY_COL.sun, NIGHT_COL.sun, n).lerp(DUSK_COL.sun, 0.6 * tw);
    this.hemi.intensity = LIGHT.hemiDay + (LIGHT.hemiNight - LIGHT.hemiDay) * n;
    this.sun.intensity = (LIGHT.sunDay + (LIGHT.sunNight - LIGHT.sunDay) * n) * (1 - 0.2 * tw);
  }

  /** Görünen gece payı (0–1; testler ve araç farları için). */
  get nightAmount(): number {
    return this.shared.uNight.value;
  }

  // ───────────── Döngü ─────────────

  private loop = (ts: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = ts / 1000;
    const dt = this.last ? Math.min(0.1, Math.max(0, now - this.last)) : 1 / 60;
    this.last = now;
    this.time += dt;
    this.shared.uTime.value = this.time;
    const info = this.shared.uInfoOn;
    if (info.value !== this.infoTarget) {
      const k = this.settings.reducedMotion ? 1 : Math.min(1, dt * 7);
      info.value += (this.infoTarget - info.value) * k;
      if (Math.abs(info.value - this.infoTarget) < 0.01) info.value = this.infoTarget;
    }
    this.updateDaylight(dt);
    this.camera.update(dt);
    for (const f of this.frameListeners) f(dt);
    const L = this.layers;
    if (L && this.game && !this.menu && this.settings.vehicles) {
      const small = Math.min(this.camera.viewportWidth, this.camera.viewportHeight) < 600;
      const view = this.viewRect();
      L.vehicles.update(this.game, dt, view, this.camera.viewSize, this.time, this.shared.uNight.value, small ? 280 : 700);
      const assignment = this.game.sim.traffic.peek();
      L.trains.update(this.game, dt, view, this.camera.viewSize, this.shared.uNight.value, assignment);
      L.aircraft.update(this.game, dt, view, this.shared.uNight.value, assignment?.air ?? null);
    }
    if (L) {
      if (L.buildings.flush()) this.shadowDirty = true;
      if (L.networks.flush()) this.shadowDirty = true;
      L.tunnels.flush();
      L.buildings.parts.update(this.time);
      L.effects.update(this.time);
      if (L.buildings.isAnimating(this.time)) this.shadowDirty = true;
    }
    if (this.camera.changed) {
      this.fitShadow();
      this.camera.changed = false;
      this.shadowDirty = true;
    }
    this.renderer.shadowMap.needsUpdate = this.shadowDirty && this.sun.castShadow;
    this.shadowDirty = false;
    this.renderer.render(this.scene, this.camera.camera);
  };

  /** Ekranın köşelerinin zemin düzlemine izdüşümünden görünen alan (kare). */
  private viewRect(): ViewRect {
    const w = this.camera.viewportWidth;
    const h = this.camera.viewportHeight;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    const p = this.tmpGround;
    for (const [px, py] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ]) {
      for (const y of [0, MAX_HEIGHT * 0.6]) {
        if (!this.camera.groundAt(px, py, y, p)) continue;
        x0 = Math.min(x0, p.x);
        z0 = Math.min(z0, p.z);
        x1 = Math.max(x1, p.x);
        z1 = Math.max(z1, p.z);
      }
    }
    if (!Number.isFinite(x0)) return { x0: 0, z0: 0, x1: 1e9, z1: 1e9 };
    return { x0, z0, x1, z1 };
  }

  /** Görsel araçların durumu (test kancası ve ölçüm). */
  vehicleStats(): ReturnType<VehicleLayer["stats"]> | null {
    return this.layers?.vehicles.stats() ?? null;
  }

  /** Trenlerin durumu (test kancası ve ölçüm). */
  trainStats(): ReturnType<TrainLayer["stats"]> | null {
    return this.layers?.trains.stats() ?? null;
  }

  /** Uçakların durumu (test kancası ve ölçüm). */
  aircraftStats(): ReturnType<AircraftLayer["stats"]> | null {
    return this.layers?.aircraft.stats() ?? null;
  }

  /** Test kancası: uçakların görsel oynatımını tarifenin `m` dakikasına taşır (simülasyona dokunmaz). */
  seekAircraft(m: number): boolean {
    return !!this.game && !!this.layers?.aircraft.seek(this.game, m);
  }

  /** Gölge kamerasını görünen alana oturtur; titremeyi önlemek için doku hücresine hizalar. */
  private fitShadow(): void {
    const cam = this.sun.shadow.camera;
    const v = this.camera.viewSize;
    const half = Math.min(180, Math.max(v * this.camera.aspect, v / Math.sin(ELEVATION)) * 0.62 + 3);
    const texel = (2 * half) / this.sun.shadow.mapSize.x;
    const t = this.camera.target;
    // Işık uzayında hizalama
    const right = new THREE.Vector3().crossVectors(SUN_DIR, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, SUN_DIR).normalize();
    const r = Math.round(t.dot(right) / texel) * texel;
    const u = Math.round(t.dot(up) / texel) * texel;
    const f = t.dot(SUN_DIR);
    const center = new THREE.Vector3().addScaledVector(right, r).addScaledVector(up, u).addScaledVector(SUN_DIR, f);
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 1;
    cam.far = 420;
    this.sun.position.copy(center).addScaledVector(SUN_DIR, 200);
    this.sun.target.position.copy(center);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = texel * 1.6;
  }

  // ───────────── Seçme (ışın) ─────────────

  private surface(x: number, z: number): number {
    const w = this.world;
    if (!w || x < 0 || z < 0 || x >= w.width || z >= w.height) return SEA_LEVEL;
    return Math.max(SEA_LEVEL, w.surfaceHeight(x, z));
  }

  private intersectTerrain(ray: THREE.Ray): { point: THREE.Vector3; t: number } | null {
    const o = ray.origin;
    const d = ray.direction;
    if (d.y >= -1e-4) return null;
    let t = Math.max(0, (MAX_HEIGHT + 0.5 - o.y) / d.y);
    let prev = t;
    const step = 0.18;
    for (let i = 0; i < 600; i++) {
      const y = o.y + d.y * t;
      const x = o.x + d.x * t;
      const z = o.z + d.z * t;
      if (y <= this.surface(x, z)) {
        let a = prev;
        let b = t;
        for (let k = 0; k < 12; k++) {
          const m = (a + b) / 2;
          if (o.y + d.y * m <= this.surface(o.x + d.x * m, o.z + d.z * m)) b = m;
          else a = m;
        }
        return { point: new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b), t: b };
      }
      prev = t;
      t += step;
    }
    return null;
  }

  /** Ekran pikselinin altındaki kare ve yapı. */
  pick(px: number, py: number, withBuildings = true): PickResult {
    const L = this.layers;
    const w = this.world;
    if (!L || !w) return { tile: null, point: null, buildingId: null };
    const ray = this.camera.rayAt(px, py, this.pickRay);
    const hit = this.intersectTerrain(ray);
    let buildingId: number | null = null;
    if (withBuildings) {
      const b = L.buildings.pick(ray);
      if (b && (!hit || b.distance <= hit.t + 0.05)) buildingId = b.id;
    }
    let tile: PickResult["tile"] = null;
    if (hit) {
      const x = Math.floor(hit.point.x);
      const z = Math.floor(hit.point.z);
      if (w.inBounds(x, z)) tile = { x, z };
    }
    return { tile, point: hit?.point ?? null, buildingId };
  }

  /** Dünya noktasının ekrandaki yeri (CSS pikseli). */
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.camera.camera);
    return {
      x: ((v.x + 1) / 2) * this.camera.viewportWidth,
      y: ((1 - v.y) / 2) * this.camera.viewportHeight,
      visible: v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1,
    };
  }

  // ───────────── Önizlemeler ─────────────

  showGhost(def: BuildingDef, p: ModelPlacement, state: GhostState): void {
    this.layers?.ghost.show(def, p, state);
  }

  hideGhost(): void {
    this.layers?.ghost.hide();
  }

  setToolTiles(tiles: readonly OverlayTile[]): void {
    this.layers?.tiles.set(tiles);
  }

  setHoverTiles(tiles: readonly OverlayTile[]): void {
    this.layers?.hover.set(tiles);
  }

  /** Seçili yol ya da hat vurgusu. */
  setSelectionTiles(tiles: readonly OverlayTile[]): void {
    this.layers?.selection.set(tiles);
  }

  /** mode: 0 kapalı, 1 yükselt, 2 alçalt, 3 nötr, 4 tehlike. */
  setBrush(x: number, z: number, radius: number, mode: number): void {
    this.layers?.terrain.uniforms.uBrush.value.set(x, z, radius, mode);
  }

  setGrid(on: boolean): void {
    if (this.layers) this.layers.terrain.uniforms.uGrid.value = on ? 1 : 0;
  }

  setCursor(x: number, z: number): void {
    this.layers?.terrain.uniforms.uCursor.value.set(x, z);
  }

  setRegionHighlight(id: number): void {
    if (!this.layers) return;
    this.layers.terrain.uniforms.uRegionHi.value = id;
    this.layers.water.setRegionHighlight(id);
  }

  setBorders(strength: number): void {
    this.layers?.water.setBorders(strength);
  }

  setSelected(id: number): void {
    this.layers?.buildings.setSelected(id);
  }

  setHoverBuilding(id: number): void {
    this.layers?.buildings.setHover(id);
  }

  setDanger(id: number): void {
    this.layers?.buildings.setDanger(id);
  }

  buildingBox(id: number): THREE.Box3 | null {
    return this.layers?.buildings.bboxOf(id) ?? null;
  }

  // ───────────── Bilgi katmanı ve şebekeler ─────────────

  /** Bilgi katmanını gösterir (null: normal görünüm). Renkler sRGB. */
  setInfoLayer(data: InfoLayerData | null): void {
    const L = this.layers;
    if (!L) return;
    // Yer altı görünümü: tüneller yalnızca bu katmanda çizilir; katman her yenilendiğinde (hat,
    // ray ya da yapı değişince) yeniden kurulur.
    L.tunnels.setVisible(data?.id === "underground");
    L.trains.setUnderground(data?.id === "underground");
    if (!data) {
      this.infoTarget = 0;
      return;
    }
    const tex = L.infoTiles;
    (tex.image.data as Uint8Array).set(data.tiles);
    const filter = data.smooth ? THREE.LinearFilter : THREE.NearestFilter;
    if (tex.magFilter !== filter) {
      tex.magFilter = filter;
      tex.minFilter = filter;
    }
    tex.needsUpdate = true;
    let maxId = 0;
    for (const id of data.buildings.keys()) if (id > maxId) maxId = id;
    const rows = Math.max(1, Math.ceil((maxId + 1) / INFO_BLD_WIDTH));
    let bld = this.infoBld;
    if (!bld || bld.image.height < rows) {
      bld?.dispose();
      const h = Math.max(4, 1 << Math.ceil(Math.log2(rows)));
      bld = new THREE.DataTexture(new Uint8Array(INFO_BLD_WIDTH * h * 4), INFO_BLD_WIDTH, h, THREE.RGBAFormat, THREE.UnsignedByteType);
      bld.colorSpace = THREE.SRGBColorSpace;
      bld.magFilter = THREE.NearestFilter;
      bld.minFilter = THREE.NearestFilter;
      this.infoBld = bld;
      this.shared.uInfoBld.value = bld;
    }
    const px = bld.image.data as Uint8Array;
    px.fill(0);
    for (const [id, c] of data.buildings) {
      const o = id * 4;
      px[o] = c[0];
      px[o + 1] = c[1];
      px[o + 2] = c[2];
      px[o + 3] = c[3];
    }
    bld.needsUpdate = true;
    this.infoTarget = 1;
  }

  /** Su boruları yalnızca su katmanında ve boru aracında görünür. */
  setPipesVisible(on: boolean): void {
    this.layers?.networks.setPipesVisible(on);
  }

  // ───────────── Küçük resimler ─────────────

  /**
   * Yapı menüsü için küçük resim: modeli ayrı bir sahnede, ayrı bir hedefe çizer ve
   * PNG adresi döndürür. Sonuç önbellekte tutulur.
   */
  /**
   * Yapının küçük resmini ayrı bir sahnede çizer. Pikseller GPU'dan eşzamansız okunur;
   * böylece ana döngü beklemez (eşzamanlı okuma kareyi durdurur).
   */
  async thumbnail(defId: string, size = 160): Promise<string> {
    const cached = this.thumbCache.get(defId);
    if (cached) return cached;
    const def = getBuildingDef(defId);
    const [w, d] = rotatedSize(def, 0);
    const dummy = new World(w + 2, d + 2, 0);
    dummy.heights.fill(0.3);
    const shared = createSharedUniforms();
    shared.uTime.value = 1000;
    shared.uCloudAmt.value = 0;
    shared.uMapSize.value.set(1e5, 1e5);
    const own = createBuildingUniforms();
    const mat = createBuildingMaterial(shared, own);
    const model = buildModel(def, { x: 1, z: 1, rot: 0, level: 1, seed: hashString(def.id), baseHeight: 0.3 }, dummy);
    const g = model.toGeometry();
    const n = model.vertexCount;
    g.setAttribute("aBid", new THREE.Float32BufferAttribute(new Float32Array(n).fill(-1), 1));
    const bld = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) bld[i * 2] = -1000;
    g.setAttribute("aBuild", new THREE.Float32BufferAttribute(bld, 2));
    const mesh = new THREE.Mesh(g, mat);
    const scene = new THREE.Scene();
    scene.add(mesh);
    scene.add(new THREE.HemisphereLight(SKY.hemiSky, SKY.hemiGround, 1.7));
    const sun = new THREE.DirectionalLight(SKY.sun, 2.1);
    sun.position.copy(SUN_DIR).multiplyScalar(50);
    scene.add(sun);
    // Kamera: modelin kutusuna sığdır
    const box = model.bbox.clone();
    const center = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const az = Math.PI / 4;
    const el = THREE.MathUtils.degToRad(32);
    cam.position.set(center.x + Math.sin(az) * Math.cos(el) * 60, center.y + Math.sin(el) * 60, center.z + Math.cos(az) * Math.cos(el) * 60);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const half = Math.max(maxX - minX, maxY - minY) / 2 * 1.06;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    cam.left = cx - half;
    cam.right = cx + half;
    cam.top = cy + half;
    cam.bottom = cy - half;
    cam.updateProjectionMatrix();

    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    const prevTarget = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearColor(new THREE.Color());
    const prevAlpha = this.renderer.getClearAlpha();
    const prevShadow = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClear, prevAlpha);
    this.renderer.shadowMap.enabled = prevShadow;
    g.dispose();
    mat.dispose();
    const px = new Uint8Array(size * size * 4);
    try {
      await this.renderer.readRenderTargetPixelsAsync(rt, 0, 0, size, size, px);
    } finally {
      rt.dispose();
    }
    if (this.disposed) return "";

    // Doğrusal → sRGB ve dikey çevirme
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const img = ctx.createImageData(size, size);
    const toSrgb = (c: number) => {
      const v = c / 255;
      const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, s)) * 255);
    };
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) lut[i] = toSrgb(i);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const si = ((size - 1 - y) * size + x) * 4;
        const di = (y * size + x) * 4;
        const a = px[si + 3];
        // Kenar piksellerinde renk alfa ile çarpılmış gelir (MSAA); önce geri böl.
        const k = a > 0 && a < 255 ? 255 / a : 1;
        img.data[di] = lut[Math.min(255, Math.round(px[si] * k))];
        img.data[di + 1] = lut[Math.min(255, Math.round(px[si + 1] * k))];
        img.data[di + 2] = lut[Math.min(255, Math.round(px[si + 2] * k))];
        img.data[di + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    const url = canvas.toDataURL("image/png");
    this.thumbCache.set(defId, url);
    this.shadowDirty = true;
    return url;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.detach();
    this.infoBld?.dispose();
    this.infoBld = null;
    this.renderer.dispose();
  }
}
