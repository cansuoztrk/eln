import * as THREE from "three";
import { RAIL_MODES, RAIL_VEHICLES, type RailModeId } from "../../game/catalog/rail";
import type { Game } from "../../game/game";
import type { Assignment } from "../../game/sim/TrafficSystem";
import { LINE_COLORS, lineCode } from "../../game/transport/lines";
import { stationName } from "../../game/transport/stations";
import type { World } from "../../game/world/world";
import { lin, type RGB } from "../palette";
import type { SharedUniforms } from "../shared";
import { beamGeometry, farBox } from "../vehicles/models";
import { beamMaterial, instanced, vehicleMaterial, type KindMesh, type ViewRect } from "../vehicles/VehicleLayer";
import type { TrackHeights } from "./geometry";
import { carLength, RailFleet, type RailTrain, type TrainCar } from "./railFleet";
import { railTopHeight } from "./TrackLayer";
import { carBodyColor, CAR_ROLES, farCarShape, trainCarGeometry, type CarRole } from "./trainModels";
import type { RailHeight } from "./trainPaths";

/** Yer altı görünümünde metro trenlerinin çizildiği yükseklik (tünel çizimiyle aynı düzlem). */
const UNDER_LIFT = 0.046;

/** Bu görüş genişliğinin (kare) üstünde vagonlar tek kutu çizilir. */
const FAR_VIEW = 48;
/** Hat kodu ve hedef etiketleri bu görüş genişliğine kadar; en çok bu kadar etiket. */
const LABEL_VIEW = 26;
const MAX_LABELS = 14;

/** Biçim başına en çok tren (aşan çizilmez; hat başına tren sayısı depo yeriyle sınırlı). */
const MAX_TRAINS: Readonly<Record<RailModeId, number>> = { tram: 120, metro: 90, rail: 70, highSpeedRail: 40 };
const FAR_CAPACITY = 2400;
const BEAM_CAPACITY = 320;

/**
 * Yer altı görünümünün çizim sırası (tünel katmanıyla aynı grup sırası 20): tünel ağı 20, derinlik
 * temizleyici ve metro trenleri onun hemen ardından, istasyon adları (21) en üstte.
 */
const UNDER_GROUP_ORDER = 20;
const UNDER_CLEAR_ORDER = 20.4;
const UNDER_TRAIN_ORDER = 20.5;

const LINE_RGB: RGB[] = LINE_COLORS.map(lin);

type RoleMeshes = Record<CarRole, KindMesh>;

interface LabelTex {
  tex: THREE.CanvasTexture;
  aspect: number;
  used: number;
}

/**
 * Tren katmanı (Aşama 4): `RailFleet`'in trenlerini vagon vagon çizer. Biçim ve vagon türü
 * (öndeki kabin, ara vagon, arkadaki kabin) başına tek bir örnekli ağ; uzakta vagon başına bir
 * kutu. Gövde bandı hat rengindedir, pencereler o saatin doluluğunu gösterir, farlar ve tabela
 * gece yanar. Metro trenleri yalnızca yer altı görünümünde, tünel çiziminin üstünde görünür.
 * Yakın görünüşte trenin üstünde hat kodu ve gittiği durak yazar.
 */
export class TrainLayer {
  readonly group = new THREE.Group();
  readonly fleet: RailFleet;
  /** Yer altı görünümü: metro trenleri (tünel çiziminden sonra, kendi aralarında derinlikle). */
  private readonly under = new THREE.Group();
  private readonly labelGroup = new THREE.Group();
  private readonly meshes = new Map<RailModeId, RoleMeshes>();
  private readonly far: KindMesh;
  private readonly farUnder: KindMesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly underMaterial: THREE.MeshLambertMaterial;
  private readonly clearer: THREE.Mesh;
  /** Gece önden yola düşen far ışığı (yüzeydeki trenlerin öndeki vagonu). */
  private readonly beams: THREE.InstancedMesh;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly mb = new THREE.Matrix4();
  private readonly off = new THREE.Matrix4();
  private readonly sprites: THREE.Sprite[] = [];
  private readonly labelTex = new Map<string, LabelTex>();
  private readonly names = new Map<string, string>();
  private namesKey = "";
  private frame = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private underground = false;
  /** Son karede çizilen vagon ve etiket sayısı; güncelleme süresi (ms, üstel ortalama). */
  drawn = 0;
  labels = 0;
  updateMs = 0;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    heights: TrackHeights,
  ) {
    const surface: RailHeight = (i, x, z, from, to, t) => railTopHeight(world, heights, i, x, z, from, to, t);
    const below: RailHeight = (_i, x, z) => world.surfaceHeight(x, z) + UNDER_LIFT;
    this.fleet = new RailFleet((level) => (level === 0 ? surface : below));
    this.material = vehicleMaterial(shared);
    this.underMaterial = vehicleMaterial(shared, "none");
    this.underMaterial.transparent = true;
    for (const mode of RAIL_MODES) {
      const mat = mode === "metro" ? this.underMaterial : this.material;
      const parent = mode === "metro" ? this.under : this.group;
      const n = MAX_TRAINS[mode];
      const cars = RAIL_VEHICLES[mode].cars;
      const set = {} as RoleMeshes;
      for (const role of CAR_ROLES) {
        const km = instanced(trainCarGeometry(mode, role), mat, role === "middle" ? n * Math.max(1, cars - 2) : n);
        km.mesh.name = `trains-${mode}-${role}`;
        if (mode === "metro") km.mesh.renderOrder = UNDER_TRAIN_ORDER;
        set[role] = km;
        parent.add(km.mesh);
      }
      this.meshes.set(mode, set);
    }
    this.far = instanced(farBox(), this.material, FAR_CAPACITY);
    this.far.mesh.name = "trains-far";
    this.group.add(this.far.mesh);
    this.farUnder = instanced(farBox(), this.underMaterial, FAR_CAPACITY / 2);
    this.farUnder.mesh.name = "trains-far-under";
    this.farUnder.mesh.renderOrder = UNDER_TRAIN_ORDER;
    this.under.add(this.farUnder.mesh);
    // Tünel çizimi derinlik sınamasız çizilir; metro trenleri ondan sonra, derinlik tamponu
    // temizlenerek yalnızca birbirlerine göre sınanır (yüzeydeki yapıların arkasında kalmazlar).
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    this.clearer = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true }));
    this.clearer.frustumCulled = false;
    this.clearer.renderOrder = UNDER_CLEAR_ORDER;
    this.clearer.onBeforeRender = (renderer) => renderer.clearDepth();
    this.under.add(this.clearer);
    this.under.renderOrder = UNDER_GROUP_ORDER;
    this.under.visible = false;
    this.group.add(this.under);
    this.labelGroup.renderOrder = 30;
    this.group.add(this.labelGroup);
    this.beamMat = beamMaterial(shared);
    this.beams = new THREE.InstancedMesh(beamGeometry(), this.beamMat, BEAM_CAPACITY);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 6;
    this.group.add(this.beams);
  }

  /** Yer altı görünümü açık mı (metro trenleri yalnızca bu görünümde çizilir). */
  setUnderground(on: boolean): void {
    this.underground = on;
    this.under.visible = on;
  }

  update(game: Game, dt: number, view: ViewRect, viewSize: number, night: number, assignment: Assignment | null): void {
    const started = performance.now();
    this.frame++;
    this.fleet.update(game, Math.max(0, dt) * game.sim.time.speed, dt, assignment);
    const counts = new Map<KindMesh, number>();
    let farN = 0;
    let farU = 0;
    let beamN = 0;
    const lights = night > 0.05;
    const useFar = viewSize > FAR_VIEW;
    const margin = 2;
    const inView = (c: TrainCar) => c.x > view.x0 - margin && c.x < view.x1 + margin && c.z > view.z0 - margin && c.z < view.z1 + margin;
    const shown: RailTrain[] = [];
    for (const t of this.fleet.trains) {
      const metro = t.level === 1;
      if (metro && !this.underground) continue;
      const n = t.cars.length;
      if (!inView(t.cars[0]) && !inView(t.cars[n - 1])) continue;
      shown.push(t);
      const tint = LINE_RGB[t.color % LINE_RGB.length];
      const scale = Math.max(0.001, Math.min(1, t.fade));
      const fill = Number.isNaN(t.fill) ? -1 : t.fill;
      if (useFar) {
        const body = carBodyColor(t.mode);
        const [w, h, l] = farCarShape(t.mode);
        const km = metro ? this.farUnder : this.far;
        for (const c of t.cars) {
          const i = metro ? farU : farN;
          if (i >= km.mesh.instanceMatrix.count) break;
          this.pose(c, w * scale, h * scale, l * scale);
          km.mesh.setMatrixAt(i, this.m);
          km.tint.setXYZ(i, (tint[0] + body[0]) / 2, (tint[1] + body[1]) / 2, (tint[2] + body[2]) / 2);
          km.extra.setXYZW(i, -1, 0, 0, 0);
          if (metro) farU++;
          else farN++;
        }
        continue;
      }
      const set = this.meshes.get(t.mode)!;
      for (let j = 0; j < n; j++) {
        const km = set[j === 0 ? "lead" : j === n - 1 ? "trail" : "middle"];
        const i = counts.get(km) ?? 0;
        if (i >= km.mesh.instanceMatrix.count) continue;
        this.pose(t.cars[j], scale, scale, scale);
        km.mesh.setMatrixAt(i, this.m);
        km.tint.setXYZ(i, tint[0], tint[1], tint[2]);
        km.extra.setXYZW(i, fill, 0, 0, 0);
        counts.set(km, i + 1);
        if (j === 0 && lights && !metro && beamN < BEAM_CAPACITY) {
          // Far ışığı öndeki vagonun burnundan başlar; tren farı otomobilinkinden geniş ve uzun.
          this.off.makeTranslation(0, 0, carLength(t.mode) / 2).scale(this.s.set(1.3, 1, 1.6));
          this.beams.setMatrixAt(beamN++, this.mb.multiplyMatrices(this.m, this.off));
        }
      }
    }
    let drawn = farN + farU;
    for (const set of this.meshes.values()) {
      for (const role of CAR_ROLES) {
        const km = set[role];
        const n = counts.get(km) ?? 0;
        drawn += n;
        this.commit(km, n);
      }
    }
    this.commit(this.far, farN);
    this.commit(this.farUnder, farU);
    this.beams.count = beamN;
    if (beamN) this.beams.instanceMatrix.needsUpdate = true;
    this.drawn = drawn;
    this.updateLabels(game, shown, view, viewSize);
    this.updateMs += (performance.now() - started - this.updateMs) * 0.05;
  }

  private pose(c: TrainCar, sx: number, sy: number, sz: number): void {
    this.e.set(-c.pitch, c.yaw, 0);
    this.q.setFromEuler(this.e);
    this.p.set(c.x, c.y, c.z);
    this.s.set(sx, sy, sz);
    this.m.compose(this.p, this.q, this.s);
  }

  private commit(km: KindMesh, n: number): void {
    km.mesh.count = n;
    if (!n) return;
    km.mesh.instanceMatrix.needsUpdate = true;
    km.tint.needsUpdate = true;
    km.extra.needsUpdate = true;
  }

  /** Yakın görünüşte trenlerin üstünde "hat kodu → gidilen durak" etiketi (ekranın ortasına yakın olanlar). */
  private updateLabels(game: Game, shown: RailTrain[], view: ViewRect, viewSize: number): void {
    let used = 0;
    if (viewSize <= LABEL_VIEW && shown.length) {
      const key = `${game.revision}|${game.sim.transit.version}`;
      if (key !== this.namesKey) {
        this.namesKey = key;
        this.names.clear();
      }
      const cx = (view.x0 + view.x1) / 2;
      const cz = (view.z0 + view.z1) / 2;
      const d = (t: RailTrain) => (t.cars[0].x - cx) ** 2 + (t.cars[0].z - cz) ** 2;
      const list = shown.length > MAX_LABELS ? [...shown].sort((a, b) => d(a) - d(b)).slice(0, MAX_LABELS) : shown;
      const h = viewSize * 0.026;
      for (const t of list) {
        const text = this.labelText(game, t);
        if (!text) continue;
        const lt = this.texture(text, LINE_COLORS[t.color % LINE_COLORS.length]);
        if (!lt) continue;
        const sprite = this.sprite(used++);
        sprite.material.map = lt.tex;
        sprite.material.opacity = Math.min(1, t.fade);
        sprite.scale.set(h * lt.aspect, h, 1);
        const c = t.cars[0];
        sprite.position.set(c.x, c.y + 0.16, c.z);
        sprite.visible = true;
      }
    }
    for (let k = used; k < this.sprites.length; k++) this.sprites[k].visible = false;
    this.labels = used;
    // Uzun süre kullanılmayan etiket dokuları bırakılır.
    if (this.frame % 240 === 0) {
      for (const [k, v] of this.labelTex) {
        if (this.frame - v.used < 600) continue;
        v.tex.dispose();
        this.labelTex.delete(k);
      }
    }
  }

  private labelText(game: Game, t: RailTrain): string | null {
    const k = `${t.line}|${t.dest}`;
    const cached = this.names.get(k);
    if (cached !== undefined) return cached;
    const line = game.sim.transit.lineOf(t.line);
    const b = this.world.buildings.get(t.dest);
    const text = line && b ? `${lineCode(line)}\t${stationName(this.world, b)}` : "";
    this.names.set(k, text);
    return text || null;
  }

  private sprite(i: number): THREE.Sprite {
    let s = this.sprites[i];
    if (!s) {
      s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true }));
      s.center.set(0.5, 0);
      s.renderOrder = 1;
      this.sprites.push(s);
      this.labelGroup.add(s);
    }
    return s;
  }

  /** Etiket dokusu: hat renginde kod rozeti ve gidilen durağın adı (tuvalde, sistem yazı tipiyle). */
  private texture(text: string, color: string): LabelTex | null {
    const key = `${color}|${text}`;
    const hit = this.labelTex.get(key);
    if (hit) {
      hit.used = this.frame;
      return hit;
    }
    const [code, dest] = text.split("\t");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const s = 2;
    const bold = `700 ${13 * s}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const font = `500 ${13 * s}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const pad = 6 * s;
    const H = 24 * s;
    ctx.font = bold;
    const codeW = Math.ceil(ctx.measureText(code).width) + pad * 2;
    ctx.font = font;
    const arrow = "→ ";
    const destW = Math.ceil(ctx.measureText(arrow + dest).width);
    canvas.width = codeW + destW + pad * 3;
    canvas.height = H;
    ctx.fillStyle = "rgba(16, 20, 30, 0.86)";
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, H, 7 * s);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(3 * s, 3 * s, codeW, H - 6 * s, 5 * s);
    ctx.fill();
    ctx.textBaseline = "middle";
    ctx.font = bold;
    ctx.fillStyle = "#10141e";
    ctx.fillText(code, 3 * s + pad, H / 2 + s);
    ctx.font = font;
    ctx.fillStyle = "#f2f4f8";
    ctx.fillText(arrow + dest, 3 * s + codeW + pad, H / 2 + s);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const out = { tex, aspect: canvas.width / H, used: this.frame };
    this.labelTex.set(key, out);
    return out;
  }

  /** Bütün trenleri kaldırır (araçlar ayarı kapatılınca). */
  clear(): void {
    this.fleet.clear();
    for (const set of this.meshes.values()) for (const role of CAR_ROLES) set[role].mesh.count = 0;
    this.far.mesh.count = 0;
    this.farUnder.mesh.count = 0;
    this.beams.count = 0;
    for (const s of this.sprites) s.visible = false;
    this.drawn = 0;
    this.labels = 0;
  }

  stats(): ReturnType<RailFleet["stats"]> & { drawn: number; labels: number; updateMs: number; underground: boolean } {
    return { ...this.fleet.stats(), drawn: this.drawn, labels: this.labels, updateMs: this.updateMs, underground: this.underground };
  }

  dispose(): void {
    for (const set of this.meshes.values()) {
      for (const role of CAR_ROLES) {
        set[role].mesh.geometry.dispose();
        set[role].mesh.dispose();
      }
    }
    for (const km of [this.far, this.farUnder]) {
      km.mesh.geometry.dispose();
      km.mesh.dispose();
    }
    this.beams.geometry.dispose();
    this.beams.dispose();
    this.beamMat.dispose();
    this.clearer.geometry.dispose();
    (this.clearer.material as THREE.Material).dispose();
    for (const s of this.sprites) s.material.dispose();
    for (const v of this.labelTex.values()) v.tex.dispose();
    this.labelTex.clear();
    this.material.dispose();
    this.underMaterial.dispose();
    this.fleet.clear();
    this.group.clear();
  }
}
