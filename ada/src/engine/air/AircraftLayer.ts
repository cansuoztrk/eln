import * as THREE from "three";
import { AIRCRAFT_IDS, type AircraftId } from "../../game/catalog/air";
import type { Game } from "../../game/game";
import type { AirLoad } from "../../game/sim/AirSystem";
import { LINE_COLORS } from "../../game/transport/lines";
import { lin, type RGB } from "../palette";
import type { SharedUniforms } from "../shared";
import { beamGeometry } from "../vehicles/models";
import { beamMaterial, instanced, vehicleMaterial, type KindMesh, type ViewRect } from "../vehicles/VehicleLayer";
import { AirFleet, type AirPlane } from "./airFleet";
import { aircraftGeometry, aircraftShadowGeometry } from "./aircraftModels";
import { AIRCRAFT_SCALE, AIRCRAFT_SHAPE, AIRFIELD_LIFT, aircraftLength } from "./layout";

/** Tür başına en çok çizilen uçak (hat başına uçak sayısı park yerleriyle sınırlı; aşan çizilmez). */
const CAPACITY: Readonly<Record<AircraftId, number>> = { turboprop: 96, narrowbody: 96, widebody: 48 };
const BEAM_CAPACITY = 96;
/** Gölge: yerdeki uçağın altında bu kadar yukarıda; havadakininki pist işaretlerinin üstünde. */
const SHADOW_LIFT = 0.003;
const SHADOW_LIFT_AIR = AIRFIELD_LIFT.mark + 0.002;
/** Gölge bu irtifada (kare) tamamen silinir. */
const SHADOW_FADE_ALT = 5;
/** Görünen alanın bu kadar dışındaki uçaklar da çizilir (kanat açıklığı ve gölge payı). */
const VIEW_MARGIN = 3;

const LINE_RGB: RGB[] = LINE_COLORS.map(lin);

interface ShadowMesh {
  mesh: THREE.InstancedMesh;
  alpha: THREE.InstancedBufferAttribute;
}

/** Yere düşen yarı saydam gölge: örnek başına saydamlık; gece ve bilgi katmanında silikleşir. */
function shadowMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: shared.uNight, uInfoOn: shared.uInfoOn },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform float uInfoOn;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(0.02, 0.03, 0.05, vAlpha * 0.32 * (1.0 - 0.8 * uNight) * (1.0 - 0.7 * uInfoOn));
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/**
 * Uçak katmanı (Aşama 4.6): `AirFleet`'in uçaklarını tür başına tek bir örnekli ağla çizer. Kuyruk ve
 * gövde şeridi hat rengindedir, pencereler o günün uçuş doluluğunu gösterir; fenerler ve iniş ışıkları
 * uçağın durumuna göre yanar. Her uçağın altında güneşin tersine kayan yumuşak bir gölge vardır (havada
 * irtifayla silikleşir); gece yerdeki uçağın taksi ışığı önüne düşer.
 */
export class AircraftLayer {
  readonly group = new THREE.Group();
  readonly fleet = new AirFleet();
  private readonly meshes = new Map<AircraftId, KindMesh>();
  private readonly shadows = new Map<AircraftId, ShadowMesh>();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly shadowMat: THREE.ShaderMaterial;
  private readonly beams: THREE.InstancedMesh;
  private readonly beamMat: THREE.ShaderMaterial;
  /** Gölgenin irtifa başına kayması (güneşin tersine). */
  private readonly shadowDx: number;
  private readonly shadowDz: number;
  private readonly m = new THREE.Matrix4();
  private readonly mb = new THREE.Matrix4();
  private readonly off = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly counts = new Map<AircraftId, number>();
  /** Son karede çizilen uçak sayısı; güncelleme süresi (ms, üstel ortalama). */
  drawn = 0;
  updateMs = 0;

  /** `sun`: güneşe doğru birim yön (gölgenin düştüğü yön bunun tersidir). */
  constructor(shared: SharedUniforms, sun: THREE.Vector3) {
    const up = Math.max(0.2, sun.y);
    this.shadowDx = -sun.x / up;
    this.shadowDz = -sun.z / up;
    this.material = vehicleMaterial(shared);
    this.shadowMat = shadowMaterial(shared);
    for (const id of AIRCRAFT_IDS) {
      const km = instanced(aircraftGeometry(id), this.material, CAPACITY[id]);
      km.mesh.name = `aircraft-${id}`;
      this.meshes.set(id, km);
      this.group.add(km.mesh);
      const g = aircraftShadowGeometry(id);
      const alpha = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY[id]), 1);
      alpha.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("aAlpha", alpha);
      const mesh = new THREE.InstancedMesh(g, this.shadowMat, CAPACITY[id]);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      mesh.name = `aircraft-shadow-${id}`;
      this.shadows.set(id, { mesh, alpha });
      this.group.add(mesh);
    }
    this.beamMat = beamMaterial(shared);
    this.beams = new THREE.InstancedMesh(beamGeometry(), this.beamMat, BEAM_CAPACITY);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 6;
    this.group.add(this.beams);
  }

  /** `dt`: gerçek saniye (filonun görsel saati oyun hızıyla çarpılır; duraklatılınca durur). */
  update(game: Game, dt: number, view: ViewRect, night: number, load: AirLoad | null): void {
    const started = performance.now();
    this.fleet.update(game, Math.max(0, dt) * game.sim.time.speed, dt, load);
    this.counts.clear();
    let beamN = 0;
    const lights = night > 0.05;
    const inView = (x: number, z: number) => x > view.x0 - VIEW_MARGIN && x < view.x1 + VIEW_MARGIN && z > view.z0 - VIEW_MARGIN && z < view.z1 + VIEW_MARGIN;
    for (const a of this.fleet.planes) {
      if (a.fade < 0.01) continue;
      // Gölge güneşin tersine kayar: gövdenin yüksekliği ve irtifa kadar.
      const h = a.y - a.groundY + AIRCRAFT_SHAPE[a.aircraft].bodyY * AIRCRAFT_SCALE;
      const shadowX = a.x + this.shadowDx * h;
      const shadowZ = a.z + this.shadowDz * h;
      if (!inView(a.x, a.z) && !inView(shadowX, shadowZ)) continue;
      const km = this.meshes.get(a.aircraft)!;
      const i = this.counts.get(a.aircraft) ?? 0;
      if (i >= km.mesh.instanceMatrix.count) continue;
      this.counts.set(a.aircraft, i + 1);
      this.pose(a);
      km.mesh.setMatrixAt(i, this.m);
      const tint = LINE_RGB[a.color % LINE_RGB.length];
      km.tint.setXYZ(i, tint[0], tint[1], tint[2]);
      km.extra.setXYZW(i, Number.isNaN(a.fill) ? -1 : a.fill, a.nav, a.lamps, 0);
      if (lights && a.ground && a.lamps > 0.3 && beamN < BEAM_CAPACITY) {
        // Taksi ve iniş ışığı burnun önünden yola düşer (geniş ve uzun: uçağın boyuyla ölçekli).
        const k = aircraftLength(a.aircraft) / 0.84;
        this.off.makeTranslation(0, 0, aircraftLength(a.aircraft) / 2).scale(this.s.set(1.6 * k, 1, 1.8 * k));
        this.beams.setMatrixAt(beamN++, this.mb.multiplyMatrices(this.m, this.off));
      }
      // Gölge: düz, yalnızca yön; irtifa arttıkça silikleşir.
      const sm = this.shadows.get(a.aircraft)!;
      const alt = Math.max(0, a.y - a.groundY);
      this.e.set(0, a.yaw, 0);
      this.q.setFromEuler(this.e);
      this.p.set(shadowX, a.groundY + (a.ground ? SHADOW_LIFT : SHADOW_LIFT_AIR), shadowZ);
      this.s.set(a.fade, 1, a.fade);
      this.m.compose(this.p, this.q, this.s);
      sm.mesh.setMatrixAt(i, this.m);
      sm.alpha.setX(i, Math.max(0, 1 - alt / SHADOW_FADE_ALT));
    }
    let drawn = 0;
    for (const id of AIRCRAFT_IDS) {
      const n = this.counts.get(id) ?? 0;
      drawn += n;
      const km = this.meshes.get(id)!;
      km.mesh.count = n;
      const sm = this.shadows.get(id)!;
      sm.mesh.count = n;
      if (!n) continue;
      km.mesh.instanceMatrix.needsUpdate = true;
      km.tint.needsUpdate = true;
      km.extra.needsUpdate = true;
      sm.mesh.instanceMatrix.needsUpdate = true;
      sm.alpha.needsUpdate = true;
    }
    this.beams.count = beamN;
    if (beamN) this.beams.instanceMatrix.needsUpdate = true;
    this.drawn = drawn;
    this.updateMs += (performance.now() - started - this.updateMs) * 0.05;
  }

  /** Uçağın dünya dönüşümü: yön, burun açısı, yatış; ölçek görünürlüktür (uzaklaşan uçak küçülür). */
  private pose(a: AirPlane): void {
    this.e.set(-a.pitch, a.yaw, a.roll);
    this.q.setFromEuler(this.e);
    this.p.set(a.x, a.y, a.z);
    this.s.set(a.fade, a.fade, a.fade);
    this.m.compose(this.p, this.q, this.s);
  }

  /** Bütün uçakları kaldırır (araçlar ayarı kapatılınca). */
  clear(): void {
    this.fleet.clear();
    for (const km of this.meshes.values()) km.mesh.count = 0;
    for (const sm of this.shadows.values()) sm.mesh.count = 0;
    this.beams.count = 0;
    this.drawn = 0;
  }

  /** Test kancası: oynatımı tarifenin `m` dakikasına taşır (`AirFleet.seek`). */
  seek(game: Game, m: number): boolean {
    return this.fleet.seek(game, m);
  }

  /** Test kancası ve ölçüm: uçak sayıları, oynatılan tarife dakikası ve örnek konumlar. */
  stats(): { planes: number; drawn: number; ground: number; air: number; minute: number; window: [number, number]; updateMs: number; sample: { line: number; aircraft: AircraftId; x: number; y: number; z: number; ground: boolean; flight: string }[] } {
    const planes = this.fleet.planes;
    let ground = 0;
    for (const a of planes) if (a.ground) ground++;
    return {
      planes: planes.length,
      drawn: this.drawn,
      ground,
      air: planes.length - ground,
      minute: this.fleet.minute,
      window: this.fleet.window,
      updateMs: this.updateMs,
      sample: planes.slice(0, 12).map((a) => ({ line: a.line, aircraft: a.aircraft, x: a.x, y: a.y, z: a.z, ground: a.ground, flight: a.flight })),
    };
  }

  dispose(): void {
    for (const km of this.meshes.values()) {
      km.mesh.geometry.dispose();
      km.mesh.dispose();
    }
    for (const sm of this.shadows.values()) {
      sm.mesh.geometry.dispose();
      sm.mesh.dispose();
    }
    this.beams.geometry.dispose();
    this.beams.dispose();
    this.beamMat.dispose();
    this.shadowMat.dispose();
    this.material.dispose();
    this.fleet.clear();
    this.group.clear();
  }
}
