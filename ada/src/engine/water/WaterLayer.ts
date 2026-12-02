import * as THREE from "three";
import { SEA_LEVEL, type World } from "../../game/world/world";
import { WATER } from "../palette";
import { patchShared, type SharedUniforms } from "../shared";
import type { WorldTextures } from "../textures";

const WATER_PARS = /* glsl */ `
uniform sampler2D uHeightTex;
uniform sampler2D uRegionTex2;
uniform vec2 uVertSize;
uniform float uBorders;
uniform float uRegionHi;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uShallow;
uniform vec3 uLagoon;
uniform vec3 uFoam;
float adaWaterDepth(vec2 p) {
  vec2 uv = (p + 0.5) / uVertSize;
  float h = 0.5 - texture2D(uHeightTex, uv).r * 8.0;
  return -h;
}
vec2 adaWaveGrad(vec2 p, float t) {
  float e = 0.35;
  float a = adaNoise(p * 0.9 + vec2(t * 0.35, t * 0.22)) + 0.5 * adaNoise(p * 2.1 - vec2(t * 0.5, -t * 0.3));
  float bx = adaNoise((p + vec2(e, 0.0)) * 0.9 + vec2(t * 0.35, t * 0.22)) + 0.5 * adaNoise((p + vec2(e, 0.0)) * 2.1 - vec2(t * 0.5, -t * 0.3));
  float bz = adaNoise((p + vec2(0.0, e)) * 0.9 + vec2(t * 0.35, t * 0.22)) + 0.5 * adaNoise((p + vec2(0.0, e)) * 2.1 - vec2(t * 0.5, -t * 0.3));
  return vec2(bx - a, bz - a) / e;
}
`;

const WATER_COLOR = /* glsl */ `
#include <color_fragment>
float adaDepth = adaWaterDepth(vWorldPos.xz);
float adaD = max(adaDepth, 0.0);
vec3 adaCol = mix(uLagoon, uShallow, smoothstep(0.0, 0.7, adaD));
adaCol = mix(adaCol, uMid, smoothstep(0.7, 2.4, adaD));
adaCol = mix(adaCol, uDeep, smoothstep(2.4, 6.0, adaD));
// Kıyı köpüğü: kıyıya doğru ilerleyen çizgiler
float adaShore = 1.0 - smoothstep(0.0, 0.32, adaD);
float adaWobble = adaNoise(vWorldPos.xz * 1.7 + vec2(uTime * 0.2, 0.0));
float adaBands = smoothstep(0.55, 0.9, sin(adaD * 34.0 - uTime * 1.6 + adaWobble * 5.0) * 0.5 + 0.5);
float adaFoam = clamp(adaShore * (0.35 + 0.65 * adaBands) + (1.0 - smoothstep(0.0, 0.06, adaD)) * 0.8, 0.0, 1.0);
// Dalga tepeleri ve seyrek ışıltılar: ışıktan bağımsız çizilir, böylece kamera hangi
// yöne dönerse dönsün deniz aynı görünür (güneş yansıması tüm yüzeyi ağartmaz).
float adaCalm = smoothstep(0.0, 1.2, adaD);
float adaW1 = adaNoise(vWorldPos.xz * 1.25 + vec2(uTime * 0.22, uTime * 0.15));
float adaW2 = adaNoise(vWorldPos.xz * 2.6 - vec2(uTime * 0.29, -uTime * 0.19));
float adaCrest = smoothstep(0.6, 0.92, adaW1 * 0.6 + adaW2 * 0.4);
adaCol = mix(adaCol, adaCol * 1.22 + vec3(0.025, 0.045, 0.055), adaCrest * 0.4 * adaCalm);
float adaSp = adaNoise(vWorldPos.xz * 9.0 + vec2(uTime * 0.8, uTime * 0.35)) * adaNoise(vWorldPos.xz * 11.3 - vec2(uTime * 0.6, -uTime * 0.45));
// Pırıltılar yalnızca yakından görünür; uzakta piksel altına düşüp kumlanmasınlar.
float adaPx = length(fwidth(vWorldPos.xz));
adaCol += vec3(0.36, 0.4, 0.44) * smoothstep(0.62, 0.8, adaSp) * adaCalm * (1.0 - smoothstep(0.03, 0.07, adaPx));
adaCol = mix(adaCol, uFoam, adaFoam * 0.75);
// Keşfedilmiş alanın sınırı: kilit dokusunun 0.5 eş-değer çizgisi (yumuşak, kesikli)
if (uBorders > 0.001) {
  float lk = adaLocked(vWorldPos.xz);
  float fwl = max(fwidth(lk), 1e-4);
  float line = 1.0 - smoothstep(fwl * 0.6, fwl * 2.0, abs(lk - 0.5));
  float dash = smoothstep(0.2, 0.3, fract((vWorldPos.x + vWorldPos.z) * 0.45)) * (1.0 - smoothstep(0.7, 0.8, fract((vWorldPos.x + vWorldPos.z) * 0.45)));
  adaCol = mix(adaCol, vec3(0.93, 0.97, 1.0), line * dash * uBorders);
}
// Vurgulanan bölge
if (uRegionHi >= 0.0) {
  float rid = floor(texture2D(uRegionTex2, vWorldPos.xz / uMapSize).r * 255.0 + 0.5);
  float inside = step(0.0, vWorldPos.x) * step(0.0, vWorldPos.z) * step(vWorldPos.x, uMapSize.x) * step(vWorldPos.z, uMapSize.y);
  float hi = (1.0 - step(0.5, abs(rid - uRegionHi))) * inside;
  adaCol = mix(adaCol, adaCol * 1.2 + vec3(0.05, 0.08, 0.1), hi * 0.45);
}
diffuseColor.rgb = adaCol;
diffuseColor.a = mix(0.5, 1.0, smoothstep(0.0, 2.2, adaD)) ;
diffuseColor.a = max(diffuseColor.a, adaFoam);
`;

const WATER_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec2 gr = adaWaveGrad(vWorldPos.xz, uTime) * (0.03 + 0.05 * adaCalm);
  vec3 wn = normalize(vec3(-gr.x, 1.0, -gr.y));
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}
`;

/**
 * Deniz: haritanın çok ötesine uzanan tek düzlem. Rengi altındaki derinlikten,
 * köpüğü kıyıya uzaklıktan, dalgaları gürültüden hesaplanır (doku dosyası yok).
 */
export class WaterLayer {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshPhongMaterial;
  readonly uniforms: Record<string, THREE.IUniform>;

  constructor(world: World, shared: SharedUniforms, textures: WorldTextures) {
    const size = Math.max(world.width, world.height) + 1200;
    const geometry = new THREE.PlaneGeometry(size, size, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    this.uniforms = {
      uHeightTex: { value: textures.height },
      uRegionTex2: { value: textures.region },
      uVertSize: { value: new THREE.Vector2(world.vw, world.vh) },
      uBorders: { value: 0.7 },
      uRegionHi: { value: -1 },
      uDeep: { value: new THREE.Color(WATER.deep) },
      uMid: { value: new THREE.Color(WATER.mid) },
      uShallow: { value: new THREE.Color(WATER.shallow) },
      uLagoon: { value: new THREE.Color(WATER.lagoon) },
      uFoam: { value: new THREE.Color(WATER.foam) },
    };
    this.material = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      // Yansıma kapalı: parıltıyı gölgelendirici kendisi çizer (bkz. WATER_COLOR).
      specular: new THREE.Color(0x000000),
      shininess: 10,
      transparent: true,
      depthWrite: false,
    });
    this.material.onBeforeCompile = (shader) => {
      patchShared(shader, shared);
      for (const [k, v] of Object.entries(this.uniforms)) shader.uniforms[k] = v;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${WATER_PARS}`)
        .replace("#include <color_fragment>", WATER_COLOR)
        .replace("#include <normal_fragment_maps>", WATER_NORMAL);
    };
    this.material.customProgramCacheKey = () => "ada-water";
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.set(world.width / 2, SEA_LEVEL, world.height / 2);
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
  }

  setBorders(strength: number): void {
    this.uniforms.uBorders.value = strength;
  }

  setRegionHighlight(id: number): void {
    this.uniforms.uRegionHi.value = id;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
