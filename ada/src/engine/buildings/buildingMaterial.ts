import * as THREE from "three";
import { patchShared, type SharedUniforms } from "../shared";

/**
 * Yapı malzemesi: tek bir malzeme bütün yapıları çizer. Pencereler, cam giydirme,
 * kiremit, güneş paneli, saha çizgileri gibi ayrıntılar köşe başına gelen cephe
 * numarasına göre gölgelendiricide hesaplanır (doku dosyası yok). İnşa animasyonu ve
 * seçim vurgusu da burada.
 */

export interface BuildingUniforms {
  [key: string]: THREE.IUniform;
  uSelected: THREE.IUniform<number>;
  uHover: THREE.IUniform<number>;
  uDanger: THREE.IUniform<number>;
  uGhost: THREE.IUniform<number>;
  uGhostTint: THREE.IUniform<THREE.Color>;
}

export function createBuildingUniforms(): BuildingUniforms {
  return {
    uSelected: { value: -1 },
    uHover: { value: -1 },
    uDanger: { value: -1 },
    uGhost: { value: 0 },
    uGhostTint: { value: new THREE.Color("#5fe3b0") },
  };
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 aFacade;
attribute float aBid;
attribute vec2 aBuild;
varying vec4 vFacade;
varying float vBid;
uniform float uTime;
`;

const VERTEX_MAIN = /* glsl */ `
#include <begin_vertex>
vFacade = aFacade;
vBid = aBid;
{
  float prog = clamp((uTime - aBuild.x) / 1.2, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - prog, 3.0);
  e = e + sin(prog * 3.14159) * 0.06;
  transformed.y = aBuild.y + (transformed.y - aBuild.y) * e;
}
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec4 vFacade;
varying float vBid;
uniform float uSelected;
uniform float uHover;
uniform float uDanger;
uniform float uGhost;
uniform vec3 uGhostTint;
uniform sampler2D uInfoBld;

/** Bilgi katmanında yapının rengi (yoksa alfa 0). Kimliğe göre satır satır dizilir. */
vec4 adaBuildingInfo(float bid) {
  ivec2 size = textureSize(uInfoBld, 0);
  int id = int(bid + 0.5);
  if (bid < 0.0 || id >= size.x * size.y) return vec4(0.0);
  return texelFetch(uInfoBld, ivec2(id % size.x, id / size.x), 0);
}

vec3 adaGlassTint(float v, float s) {
  float g = clamp(0.34 + 0.26 * sin(v * 1.3 + s * 6.283) + 0.1 * sin(v * 4.7 + s * 2.0), 0.0, 1.0);
  return mix(vec3(0.07, 0.11, 0.16), vec3(0.44, 0.6, 0.74), g);
}
float adaRect(vec2 p, vec2 lo, vec2 hi, vec2 aa) {
  vec2 a = smoothstep(lo - aa, lo + aa, p) * (1.0 - smoothstep(hi - aa, hi + aa, p));
  return a.x * a.y;
}
float adaLitCell(vec2 id, float s) {
  return step(0.52, adaHash(id + vec2(s * 37.0, s * 11.0)));
}

vec3 adaFacade(vec3 wall, vec4 f, out float glass, out vec3 emit) {
  glass = 0.0;
  emit = vec3(0.0);
  float st = floor(f.z + 0.5);
  vec2 uv = f.xy;
  float s = f.w;
  if (st < 0.5) return wall;

  if (st == 1.0 || st == 2.0 || st == 4.0 || st == 7.0) {
    vec2 cell = st == 2.0 ? vec2(0.27, 0.3) : st == 7.0 ? vec2(0.3, 0.42) : vec2(0.2, 0.3);
    vec2 g = uv / cell + vec2(0.5, 0.0);
    vec2 id = floor(g);
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.7;
    vec2 lo = st == 2.0 ? vec2(0.15, 0.3) : st == 7.0 ? vec2(0.3, 0.16) : vec2(0.27, 0.34);
    vec2 hi = st == 2.0 ? vec2(0.85, 0.86) : st == 7.0 ? vec2(0.7, 0.86) : vec2(0.73, 0.8);
    float ground = step(0.07, uv.y);
    float win = adaRect(p, lo, hi, aa) * ground;
    float frame = clamp(adaRect(p, lo - 0.05, hi + 0.05, aa) - win, 0.0, 1.0) * ground;
    vec3 c = mix(wall, wall * 1.1 + 0.05, frame);
    if (st == 2.0) {
      float band = 1.0 - smoothstep(0.0, 0.07 + aa.y, p.y);
      c = mix(c, wall * 0.8, band * ground);
    }
    if (st == 7.0) {
      // Kemerli üst
      vec2 q = (p - vec2(0.5, hi.y - 0.2)) * vec2(1.0 / 0.2, 1.0 / 0.2);
      float arch = step(hi.y - 0.2, p.y) * (1.0 - smoothstep(0.9, 1.0, length(q)));
      win = max(win * step(p.y, hi.y - 0.2), arch * ground);
    }
    if (st == 4.0 && uv.y < 0.28) {
      vec2 gq = vec2(uv.x / 0.44 + 0.5, uv.y);
      vec2 q = vec2(fract(gq.x), uv.y);
      vec2 aq = vec2(fwidth(gq.x), fwidth(uv.y)) * 0.7;
      win = adaRect(q, vec2(0.07, 0.03), vec2(0.93, 0.24), aq);
      c = wall * 0.92;
      emit += win * vec3(1.0, 0.82, 0.55) * (0.08 + 0.7 * uNight);
    }
    c = mix(c, adaGlassTint(uv.y + id.x * 0.37, s), win);
    glass = win;
    emit += adaLitCell(id, s) * win * uNight * vec3(1.0, 0.78, 0.46) * 0.9;
    return c;
  }
  if (st == 3.0) {
    vec2 g = uv / vec2(0.15, 0.3) + vec2(0.5, 0.0);
    vec2 id = floor(g);
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.7;
    float mull = 1.0 - adaRect(p, vec2(0.07, -1.0), vec2(0.93, 2.0), aa);
    float spandrel = 1.0 - smoothstep(0.16 - aa.y, 0.16 + aa.y, p.y);
    float solid = max(mull, spandrel);
    vec3 c = mix(adaGlassTint(uv.y * 0.55 + id.x * 0.09, s) * 1.08, wall * 0.92, solid);
    glass = 1.0 - solid;
    emit = adaLitCell(id, s + 3.0) * glass * uNight * vec3(0.95, 0.86, 0.66);
    return c;
  }
  if (st == 5.0) {
    float k = uv.y * 9.0;
    float line = 1.0 - smoothstep(0.0, 0.2 + fwidth(k), fract(k));
    float n = adaNoise(uv * vec2(13.0, 9.0));
    return wall * (0.9 + 0.14 * n) * (1.0 - 0.22 * line);
  }
  if (st == 6.0) {
    vec2 g = uv / 0.085;
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.8;
    float cellm = adaRect(p, vec2(0.07), vec2(0.93), aa);
    glass = cellm * 0.8;
    return mix(vec3(0.72, 0.75, 0.78), vec3(0.05, 0.1, 0.22) + 0.05 * sin(uv.x * 3.0 + uv.y * 2.0), cellm);
  }
  if (st == 8.0) {
    float rib = 0.5 + 0.5 * sin(uv.x * 65.0);
    float band = smoothstep(0.02, 0.0, abs(fract(uv.y / 0.9) - 0.78) - 0.06);
    vec3 c = wall * (0.9 + 0.1 * rib);
    c = mix(c, adaGlassTint(uv.y, s), band * step(0.3, uv.y) * 0.85);
    glass = band * step(0.3, uv.y) * 0.85;
    return c;
  }
  if (st == 9.0) {
    // Futbol sahası: uzun kenar v ekseni boyunca (kaleler v = 0 ve v = 1 uçlarında)
    vec2 p = uv;
    vec2 aa = fwidth(p) * 1.2;
    float stripes = step(0.5, fract(p.y * 10.0));
    vec3 c = mix(vec3(0.15, 0.4, 0.13), vec3(0.19, 0.49, 0.16), stripes);
    vec2 m = vec2(0.06, 0.05);
    float lw = 0.012;
    float line = adaRect(p, m, 1.0 - m, aa) - adaRect(p, m + lw, 1.0 - m - lw, aa);
    line += (1.0 - smoothstep(lw * 0.5, lw * 0.5 + aa.y, abs(p.y - 0.5))) * step(m.x, p.x) * step(p.x, 1.0 - m.x);
    float r = length((p - 0.5) * vec2(1.0, 1.5));
    line += 1.0 - smoothstep(lw * 0.5, lw * 0.5 + aa.x, abs(r - 0.13));
    float box1 = adaRect(p, vec2(0.21, m.y), vec2(0.79, m.y + 0.15), aa) - adaRect(p, vec2(0.21 + lw, m.y + lw), vec2(0.79 - lw, m.y + 0.15 - lw), aa);
    float box2 = adaRect(p, vec2(0.21, 0.85 - m.y), vec2(0.79, 1.0 - m.y), aa) - adaRect(p, vec2(0.21 + lw, 0.85 - m.y + lw), vec2(0.79 - lw, 1.0 - m.y - lw), aa);
    line += max(box1, 0.0) + max(box2, 0.0);
    return mix(c, vec3(0.93), clamp(line, 0.0, 1.0));
  }
  if (st == 10.0) {
    vec2 p = uv;
    vec2 aa = fwidth(p) * 1.2;
    vec3 c = vec3(0.13, 0.14, 0.15) + 0.03 * adaNoise(p * vec2(30.0, 200.0));
    float center = (1.0 - smoothstep(0.012, 0.012 + aa.x, abs(p.x - 0.5))) * step(0.5, fract(p.y * 16.0)) * step(0.1, p.y) * step(p.y, 0.9);
    float edge = 1.0 - smoothstep(0.008, 0.008 + aa.x, abs(min(p.x, 1.0 - p.x) - 0.05));
    float thr = (step(p.y, 0.06) + step(0.94, p.y)) * step(0.5, fract(p.x * 14.0)) * step(0.12, p.x) * step(p.x, 0.88);
    float aim = (step(0.13, p.y) * step(p.y, 0.17) + step(0.83, p.y) * step(p.y, 0.87)) * (step(0.3, p.x) * step(p.x, 0.4) + step(0.6, p.x) * step(p.x, 0.7));
    return mix(c, vec3(0.92), clamp(center + edge + thr + aim, 0.0, 1.0));
  }
  if (st == 11.0 || st == 22.0) {
    float w = adaNoise(uv * 6.0 + vec2(uTime * 0.5, uTime * 0.3)) * 0.5 + adaNoise(uv * 13.0 - vec2(uTime * 0.7, -uTime * 0.4)) * 0.5;
    glass = 0.7;
    if (st == 11.0) return mix(vec3(0.12, 0.55, 0.7), vec3(0.45, 0.86, 0.92), w);
    return mix(vec3(0.08, 0.33, 0.42), vec3(0.28, 0.58, 0.64), w);
  }
  if (st == 12.0) {
    vec3 c = vec3(0.3, 0.32, 0.34);
    float r = length(uv);
    float aa = fwidth(r) * 1.2;
    float ring = 1.0 - smoothstep(0.018, 0.018 + aa, abs(r - 0.3));
    vec2 q = abs(uv);
    float H = step(q.x, 0.13) * step(0.08, q.x) * step(q.y, 0.17) + step(q.x, 0.1) * step(q.y, 0.025);
    return mix(c, vec3(0.95), clamp(ring + H, 0.0, 1.0));
  }
  if (st == 13.0) {
    vec2 g = uv / 0.17;
    vec2 id = floor(g);
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.8;
    float joint = 1.0 - adaRect(p, vec2(0.05), vec2(0.95), aa);
    float alt = mod(id.x + id.y, 2.0);
    float rad = length(uv);
    float ringPat = step(0.5, fract(rad * 2.2));
    vec3 c = wall * mix(0.92, 1.05, alt) * (0.95 + 0.08 * adaHash(id)) * mix(1.0, 0.96, ringPat);
    return mix(c, wall * 0.74, joint);
  }
  if (st == 14.0) {
    float g = uv.y * 13.0;
    float line = 1.0 - smoothstep(0.0, 0.14 + fwidth(g), fract(g));
    float n = adaHash(vec2(floor(g), floor(uv.x * 1.3)));
    return wall * (0.86 + 0.16 * n) * (1.0 - 0.3 * line);
  }
  if (st == 15.0) {
    float g = uv.y * 24.0;
    float line = 1.0 - smoothstep(0.0, 0.22 + fwidth(g), fract(g));
    return wall * (1.0 - 0.2 * line);
  }
  if (st == 16.0) {
    vec2 g = uv / 0.2;
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.8;
    float pane = adaRect(p, vec2(0.08), vec2(0.92), aa);
    glass = pane;
    return mix(wall, adaGlassTint(uv.x + uv.y, s) * 1.15 + 0.04, pane);
  }
  if (st == 17.0) {
    vec2 p = uv;
    vec2 aa = fwidth(p) * 1.2;
    float m = 0.08;
    float line = adaRect(p, vec2(m), vec2(1.0 - m), aa) - adaRect(p, vec2(m + 0.022), vec2(1.0 - m - 0.022), aa);
    line += (1.0 - smoothstep(0.008, 0.008 + aa.y, abs(p.y - 0.5))) * step(m, p.x) * step(p.x, 1.0 - m);
    float r = length((p - 0.5) * vec2(1.0, 1.6));
    line += 1.0 - smoothstep(0.01, 0.01 + aa.x, abs(r - 0.12));
    return mix(wall, vec3(0.95), clamp(line, 0.0, 1.0));
  }
  if (st == 18.0) {
    emit = wall * (0.35 + 0.55 * uNight) * (0.9 + 0.1 * sin(uTime * 2.5 + s * 20.0));
    return wall;
  }
  if (st == 19.0) {
    vec2 g = uv / vec2(0.09, 0.04);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 p = fract(g);
    vec2 aa = fwidth(g) * 0.8;
    float mortar = 1.0 - adaRect(p, vec2(0.05, 0.12), vec2(0.95, 0.88), aa);
    vec3 c = wall * (0.88 + 0.18 * adaHash(floor(g)));
    return mix(c, vec3(0.75, 0.71, 0.65), mortar * 0.8);
  }
  if (st == 20.0) {
    float g = uv.x / 0.07;
    float stripe = smoothstep(0.45, 0.55, fract(g)) * (1.0 - smoothstep(0.95, 1.0, fract(g)));
    return mix(wall, vec3(0.96, 0.95, 0.9), stripe);
  }
  if (st == 21.0) {
    float stripe = step(0.5, fract((uv.x + uv.y) * 2.6));
    float n = adaNoise(uv * 9.0);
    return wall * (0.9 + 0.07 * stripe + 0.1 * n);
  }
  if (st == 23.0) {
    float gx = uv.x / 0.13;
    float aa = fwidth(gx) * 1.2;
    float row = step(0.08, abs(fract(uv.y / 0.6) - 0.5)) * step(abs(fract(uv.y / 0.6) - 0.5), 0.42);
    float line = (1.0 - smoothstep(0.03, 0.03 + aa, abs(fract(gx) - 0.5))) * row;
    vec3 c = wall * (0.94 + 0.08 * adaNoise(uv * 25.0));
    return mix(c, vec3(0.88), line);
  }
  if (st == 24.0) {
    float rib = 0.5 + 0.5 * sin(uv.x * 95.0);
    float seam = 1.0 - smoothstep(0.0, 0.03, abs(fract(uv.x / 0.24) - 0.5) - 0.47);
    return wall * (0.86 + 0.14 * rib) * (1.0 - 0.25 * seam);
  }
  return wall;
}
`;

const FRAGMENT_COLOR = /* glsl */ `
#include <color_fragment>
float adaGlass = 0.0;
vec3 adaEmit = vec3(0.0);
diffuseColor.rgb = adaFacade(diffuseColor.rgb, vFacade, adaGlass, adaEmit);
float adaSel = 1.0 - step(0.5, abs(vBid - uSelected));
float adaHov = 1.0 - step(0.5, abs(vBid - uHover));
float adaDan = 1.0 - step(0.5, abs(vBid - uDanger));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.3, 0.22), adaDan * 0.55);
diffuseColor.rgb = mix(diffuseColor.rgb, uGhostTint, uGhost * 0.38);
diffuseColor.a *= mix(1.0, 0.66, uGhost);
if (uInfoOn > 0.001 && uGhost < 0.5) {
  vec4 adaInfo = adaBuildingInfo(vBid);
  diffuseColor.rgb = adaInfoApply(diffuseColor.rgb, vec4(adaInfo.rgb, adaInfo.a * 0.88));
  adaGlass *= 1.0 - uInfoOn * adaInfo.a;
}
`;

const FRAGMENT_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += adaEmit;
totalEmissiveRadiance += adaGlass * vec3(0.035, 0.05, 0.065);
totalEmissiveRadiance += adaSel * vec3(0.12, 0.26, 0.3) * (0.7 + 0.3 * sin(uTime * 5.0));
totalEmissiveRadiance += adaHov * vec3(0.07, 0.09, 0.1);
totalEmissiveRadiance += uGhost * uGhostTint * 0.12;
`;

export function createBuildingMaterial(
  shared: SharedUniforms,
  own: BuildingUniforms,
  opts: { ghost?: boolean } = {},
): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: !!opts.ghost,
    depthWrite: true,
  });
  mat.onBeforeCompile = (shader) => {
    // Önce kendi parçalarımız, sonra ortak yama: ortak bildirimler (gürültü, zaman)
    // `#include <common>` hemen ardına, yani bizimkilerin önüne yerleşir.
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <begin_vertex>", VERTEX_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}`)
      .replace("#include <color_fragment>", FRAGMENT_COLOR)
      .replace("#include <emissivemap_fragment>", FRAGMENT_EMISSIVE);
    patchShared(shader, shared, { lockHaze: !opts.ghost, info: "none" });
    for (const [k, v] of Object.entries(own)) shader.uniforms[k] = v;
    if (opts.ghost) shader.uniforms.uGhost = { value: 1 };
  };
  mat.customProgramCacheKey = () => (opts.ghost ? "ada-building-ghost" : "ada-building");
  return mat;
}

/** Gölge haritası için aynı inşa animasyonunu uygulayan derinlik malzemesi. */
export function createBuildingDepthMaterial(shared: SharedUniforms): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <begin_vertex>", VERTEX_MAIN);
  };
  mat.customProgramCacheKey = () => "ada-building-depth";
  return mat;
}
