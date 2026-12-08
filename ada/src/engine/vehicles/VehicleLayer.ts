import * as THREE from "three";
import type { Game } from "../../game/game";
import { LINE_COLORS } from "../../game/transport/lines";
import type { World } from "../../game/world/world";
import { lin, type RGB } from "../palette";
import type { DeckHeights } from "../roads/deck";
import { ROAD_LIFT } from "../roads/RoadLayer";
import { patchShared, type SharedUniforms } from "../shared";
import { CAR_PAINTS, Fleet, VEHICLE_KINDS, VEHICLE_LENGTH, type FleetStats, type VehicleKind } from "./fleet";
import { beamGeometry, FAR_SHAPE, farBox, vehicleGeometry } from "./models";

/** Tür başına en fazla örnek (aşan araç çizilmez; filonun üst sınırı bunun altında tutar). */
const CAPACITY: Readonly<Record<VehicleKind, number>> = {
  car: 900,
  taxi: 260,
  van: 260,
  truck: 180,
  police: 60,
  fire: 40,
  ambulance: 60,
  waste: 90,
  bus: 160,
  ferry: 48,
};

/** Bu görüş genişliğinin (kare) üstünde yol araçları tek kutu, çok üstünde hiç çizilmez. */
const FAR_VIEW = 48;
const HIDE_VIEW = 100;

const CAR_COLORS: RGB[] = ["#f1f1ee", "#c4c9cf", "#868c94", "#2a2d32", "#1f3a68", "#b3322b", "#3b6db3", "#d6c6a0", "#2f5a3c"].map(lin);
const VAN_COLORS: RGB[] = ["#f4f4f1", "#d9dde1", "#9fb4c8", "#e9e1c8"].map(lin);
const CAB_COLORS: RGB[] = ["#c8372d", "#2d5fa8", "#f1f1ee", "#3a7d4a", "#e0a12a"].map(lin);
const MAIN: Readonly<Record<VehicleKind, RGB>> = {
  car: lin("#c4c9cf"),
  taxi: lin("#f2c230"),
  van: lin("#f4f4f1"),
  truck: lin("#e7e5df"),
  police: lin("#f4f5f7"),
  fire: lin("#c9302a"),
  ambulance: lin("#f4f4f0"),
  waste: lin("#3f8a57"),
  bus: lin("#f3f4f1"),
  ferry: lin("#f4f4f0"),
};
const LINE_RGB: RGB[] = LINE_COLORS.map(lin);

function paintOf(kind: VehicleKind, paint: number): RGB {
  if (kind === "car") return CAR_COLORS[paint % CAR_PAINTS];
  if (kind === "taxi") return MAIN.taxi;
  if (kind === "police") return MAIN.police;
  if (kind === "van") return VAN_COLORS[paint % VAN_COLORS.length];
  if (kind === "truck") return CAB_COLORS[paint % CAB_COLORS.length];
  return MAIN[kind];
}

const VERT_PARS = /* glsl */ `
attribute vec4 aFacade;
attribute vec3 aTint;
attribute vec4 aExtra;
varying vec4 vFacade;
varying vec3 vTint;
varying vec4 vExtra;
`;

const FRAG_PARS = /* glsl */ `
varying vec4 vFacade;
varying vec3 vTint;
varying vec4 vExtra;
`;

/**
 * Parça kodlarına göre renk ve ışık (models.ts → PART). Yolcu penceresi: doluluk kadarı
 * önden arkaya dolu (kalabalıkta kızarır), gece içi aydınlık. Tepe lambaları sabit, sönük yanar:
 * simülasyonda acil durum yok, yanıp sönme bir olay varmış gibi göstermesin. Uçak ışıkları
 * uçağın durumuna bağlıdır: fenerler çalışırken (aExtra.y), iniş ve taksi ışıkları hareket
 * ederken (aExtra.z) yanar; parktaki uçak karanlıktır.
 */
const FRAG_COLOR = /* glsl */ `
float adaPart = floor(vFacade.z + 0.5);
vec3 adaEmit = vec3(0.0);
if (adaPart == 1.0) {
  diffuseColor.rgb *= vTint;
} else if (adaPart == 5.0 || adaPart == 8.0) {
  float fill = vExtra.x;
  float bay = adaPart == 8.0 ? step(0.45, fract(vFacade.x * 24.0)) : step(0.12, fract(vFacade.x * 9.0));
  if (fill >= 0.0) {
    float taken = step(vFacade.x, clamp(fill, 0.0, 1.0)) * bay;
    float crowd = smoothstep(1.0, 1.3, fill);
    vec3 people = mix(vec3(0.93, 0.76, 0.52), vec3(0.95, 0.42, 0.32), crowd);
    diffuseColor.rgb = mix(diffuseColor.rgb, people * 0.7, taken * 0.9);
    adaEmit = taken * people * uNight * 0.5 + (1.0 - taken) * bay * vec3(0.55, 0.65, 0.75) * uNight * 0.1;
  } else {
    adaEmit = bay * vec3(0.95, 0.85, 0.65) * uNight * 0.25;
  }
  diffuseColor.rgb *= mix(0.55, 1.0, bay);
} else if (adaPart == 2.0) {
  adaEmit = vec3(1.0, 0.93, 0.78) * (0.2 + 1.3 * uNight);
} else if (adaPart == 3.0) {
  adaEmit = vec3(1.0, 0.12, 0.08) * (0.15 + 0.85 * uNight);
} else if (adaPart == 4.0) {
  adaEmit = vec3(0.04, 0.05, 0.06) + vec3(0.5, 0.45, 0.35) * uNight * 0.08;
} else if (adaPart == 6.0) {
  adaEmit = diffuseColor.rgb * (0.15 + 0.6 * uNight);
} else if (adaPart == 7.0) {
  adaEmit = vec3(0.2, 1.0, 0.45) * (0.25 + 1.1 * uNight);
} else if (adaPart == 9.0) {
  adaEmit = vec3(1.0, 0.95, 0.84) * (0.1 + 1.6 * uNight) * vExtra.z;
} else if (adaPart == 10.0) {
  adaEmit = vec3(1.0, 0.12, 0.08) * (0.25 + 1.0 * uNight) * vExtra.y;
} else if (adaPart == 11.0) {
  adaEmit = vec3(0.2, 1.0, 0.45) * (0.25 + 1.0 * uNight) * vExtra.y;
}
`;

/**
 * Araç malzemesi (yol araçları, otobüs, feribot, trenler). `info`: bilgi katmanı açıkken
 * soluklaşır mı ("none": yer altı görünümünün üstünde çizilen metro trenleri).
 */
export function vehicleMaterial(shared: SharedUniforms, info: "dim" | "none" = "dim"): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    patchShared(shader, shared, { lockHaze: false, info });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_PARS}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFacade = aFacade;\nvTint = aTint;\nvExtra = aExtra;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_PARS}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAG_COLOR}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += adaEmit;");
  };
  m.customProgramCacheKey = () => `ada-vehicle-2-${info}`;
  return m;
}

export function beamMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: shared.uNight, uInfoOn: shared.uInfoOn },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform float uInfoOn;
      varying vec2 vUv;
      void main() {
        float along = 1.0 - vUv.y;
        float a = along * along * (1.0 - vUv.x * vUv.x) * 0.55 * uNight * (1.0 - uInfoOn);
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.6), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export interface KindMesh {
  mesh: THREE.InstancedMesh;
  tint: THREE.InstancedBufferAttribute;
  extra: THREE.InstancedBufferAttribute;
}

export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number): KindMesh {
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  const extra = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  tint.setUsage(THREE.DynamicDrawUsage);
  extra.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aTint", tint);
  geo.setAttribute("aExtra", extra);
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, tint, extra };
}

export interface ViewRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * Araç katmanı: filonun araçlarını tür başına tek bir örnekli (instanced) ağla çizer. Yakında
 * ayrıntılı model, uzakta tek kutu, çok uzakta yalnızca otobüs ve feribot. Görünen alanın
 * dışındaki araçlar çizilmez. Gece farlar yola ışık düşürür.
 */
export class VehicleLayer {
  readonly group = new THREE.Group();
  readonly fleet = new Fleet();
  private readonly kinds = new Map<VehicleKind, KindMesh>();
  private readonly far: KindMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly off = new THREE.Matrix4();
  /** Son karede çizilen örnek sayısı (ölçüm ve testler). */
  drawn = 0;
  beamCount = 0;
  /** Kare başına güncelleme süresi (ms, üstel ortalama): ölçüm için. */
  updateMs = 0;

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private readonly deck: DeckHeights,
  ) {
    this.material = vehicleMaterial(shared);
    for (const k of VEHICLE_KINDS) {
      const km = instanced(vehicleGeometry(k), this.material, CAPACITY[k]);
      km.mesh.name = `vehicles-${k}`;
      this.kinds.set(k, km);
      this.group.add(km.mesh);
    }
    this.far = instanced(farBox(), this.material, 1600);
    this.far.mesh.name = "vehicles-far";
    this.group.add(this.far.mesh);
    this.beamMat = beamMaterial(shared);
    this.beams = new THREE.InstancedMesh(beamGeometry(), this.beamMat, 1400);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 6;
    this.group.add(this.beams);
  }

  /** Yol yüzeyinin yüksekliği: köprüde tabliye, değilse arazi. */
  readonly height = (x: number, z: number): number => this.deck.heightAt(x, z) ?? this.world.surfaceHeight(x, z);

  update(game: Game, dt: number, view: ViewRect, viewSize: number, time: number, night: number, cap: number): void {
    const started = performance.now();
    const margin = 3;
    this.fleet.update({
      game,
      dt,
      view: { x0: view.x0 - margin, z0: view.z0 - margin, x1: view.x1 + margin, z1: view.z1 + margin },
      height: this.height,
      cap: viewSize > HIDE_VIEW ? 0 : cap,
    });
    const counts = new Map<VehicleKind, number>();
    for (const k of VEHICLE_KINDS) counts.set(k, 0);
    let farN = 0;
    let beamN = 0;
    const useFar = viewSize > FAR_VIEW;
    const lights = night > 0.05;
    const inView = (x: number, z: number, r: number) => x > view.x0 - r && x < view.x1 + r && z > view.z0 - r && z < view.z1 + r;
    const put = (kind: VehicleKind, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, scale: number, tint: RGB, fill: number, forceFar = false) => {
      this.e.set(-pitch, yaw, roll);
      this.q.setFromEuler(this.e);
      if (useFar || forceFar) {
        if (farN >= 1600) return;
        const [w, h, l] = FAR_SHAPE[kind];
        this.p.set(x, y, z);
        this.s.set(w * scale, h * scale, l * scale);
        this.m.compose(this.p, this.q, this.s);
        this.far.mesh.setMatrixAt(farN, this.m);
        this.far.tint.setXYZ(farN, tint[0], tint[1], tint[2]);
        this.far.extra.setXYZW(farN, -1, 0, 0, 0);
        farN++;
        return;
      }
      const km = this.kinds.get(kind)!;
      const i = counts.get(kind)!;
      if (i >= CAPACITY[kind]) return;
      this.p.set(x, y, z);
      this.s.setScalar(scale);
      this.m.compose(this.p, this.q, this.s);
      km.mesh.setMatrixAt(i, this.m);
      km.tint.setXYZ(i, tint[0], tint[1], tint[2]);
      km.extra.setXYZW(i, Number.isNaN(fill) ? -1 : fill, 0, 0, 0);
      counts.set(kind, i + 1);
      if (lights && kind !== "ferry" && beamN < 1400) {
        // Far ışığı aracın önünden başlar.
        this.off.makeTranslation(0, 0, VEHICLE_LENGTH[kind] / 2);
        this.beams.setMatrixAt(beamN++, this.m.multiply(this.off));
      }
    };
    if (viewSize <= HIDE_VIEW) {
      for (const c of this.fleet.cars) {
        if (!inView(c.x, c.z, 0.5)) continue;
        put(c.kind, c.x, c.y + ROAD_LIFT, c.z, c.yaw, c.pitch, 0, Math.max(0.001, Math.min(1, c.fade)), paintOf(c.kind, c.paint), NaN);
      }
    }
    for (const l of this.fleet.lines) {
      const r = l.kind === "ferry" ? 2 : 0.8;
      if (!inView(l.x, l.z, r)) continue;
      const tint = LINE_RGB[l.color % LINE_RGB.length];
      if (l.kind === "ferry") {
        const ph = l.line * 1.7 + l.leg;
        const bob = Math.sin(time * 1.3 + ph) * 0.012;
        const roll = Math.sin(time * 0.9 + ph) * 0.015;
        put("ferry", l.x, l.y + bob, l.z, l.yaw, 0, roll, Math.max(0.001, l.fade), tint, l.fill, viewSize > HIDE_VIEW);
      } else {
        put("bus", l.x, l.y + ROAD_LIFT, l.z, l.yaw, l.pitch, 0, Math.max(0.001, l.fade), tint, l.fill, viewSize > HIDE_VIEW);
      }
    }
    let drawn = farN;
    for (const k of VEHICLE_KINDS) {
      const km = this.kinds.get(k)!;
      const n = counts.get(k)!;
      drawn += n;
      km.mesh.count = n;
      if (n) {
        km.mesh.instanceMatrix.needsUpdate = true;
        km.tint.needsUpdate = true;
        km.extra.needsUpdate = true;
      }
    }
    this.far.mesh.count = farN;
    if (farN) {
      this.far.mesh.instanceMatrix.needsUpdate = true;
      this.far.tint.needsUpdate = true;
      this.far.extra.needsUpdate = true;
    }
    this.beams.count = beamN;
    if (beamN) this.beams.instanceMatrix.needsUpdate = true;
    this.drawn = drawn;
    this.beamCount = beamN;
    this.updateMs += (performance.now() - started - this.updateMs) * 0.05;
  }

  /** Bütün araçları kaldırır (ayar kapatılınca); yeniden açılınca filo baştan ısınır. */
  clear(): void {
    this.fleet.clear();
    for (const km of this.kinds.values()) km.mesh.count = 0;
    this.far.mesh.count = 0;
    this.beams.count = 0;
    this.drawn = 0;
    this.beamCount = 0;
  }

  stats(): FleetStats & { drawn: number; beams: number; updateMs: number } {
    return { ...this.fleet.stats(), drawn: this.drawn, beams: this.beamCount, updateMs: this.updateMs };
  }

  dispose(): void {
    for (const km of this.kinds.values()) {
      km.mesh.geometry.dispose();
      km.mesh.dispose();
    }
    this.far.mesh.geometry.dispose();
    this.far.mesh.dispose();
    this.beams.geometry.dispose();
    this.beams.dispose();
    this.material.dispose();
    this.beamMat.dispose();
    this.fleet.clear();
  }
}
