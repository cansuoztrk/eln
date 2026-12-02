import * as THREE from "three";

/**
 * Bütün malzemelerin paylaştığı tekdüzen (uniform) değerler ve GLSL parçaları:
 * zaman, bulut gölgeleri, keşfedilmemiş adaların pusu.
 */
export interface SharedUniforms {
  [key: string]: THREE.IUniform;
  uTime: THREE.IUniform<number>;
  uLockTex: THREE.IUniform<THREE.Texture | null>;
  uMapSize: THREE.IUniform<THREE.Vector2>;
  uCloudAmt: THREE.IUniform<number>;
  uNight: THREE.IUniform<number>;
}

export function createSharedUniforms(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uLockTex: { value: null },
    uMapSize: { value: new THREE.Vector2(160, 160) },
    uCloudAmt: { value: 0.22 },
    uNight: { value: 0 },
  };
}

export const NOISE_GLSL = /* glsl */ `
float adaHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float adaNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(adaHash(i), adaHash(i + vec2(1.0, 0.0)), u.x),
             mix(adaHash(i + vec2(0.0, 1.0)), adaHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float adaFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * adaNoise(p);
    p = p * 2.03 + vec2(17.1, 9.3);
    a *= 0.5;
  }
  return s;
}
`;

const SHARED_FRAG_PARS = /* glsl */ `
varying vec3 vWorldPos;
uniform float uTime;
uniform sampler2D uLockTex;
uniform vec2 uMapSize;
uniform float uCloudAmt;
uniform float uNight;
${NOISE_GLSL}
float adaCloudShade(vec2 p) {
  vec2 q = p * 0.017 + vec2(uTime * 0.011, uTime * 0.006);
  float c = adaFbm(q);
  return 1.0 - uCloudAmt * smoothstep(0.5, 0.74, c);
}
float adaLocked(vec2 p) {
  // Harita dışı da keşfedilmemiş sayılır; kenarda yumuşak geçiş.
  float l = texture2D(uLockTex, clamp(p / uMapSize, 0.0, 1.0)).r;
  vec2 o = max(max(-p, p - uMapSize), 0.0);
  return mix(l, 1.0, clamp(max(o.x, o.y) / 8.0, 0.0, 1.0));
}
vec3 adaLockHaze(vec3 c, float locked) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 hazy = mix(vec3(l), c, 0.45) * vec3(0.92, 0.97, 1.06) + vec3(0.015, 0.02, 0.03);
  return mix(c, hazy, locked * 0.62);
}
`;

export interface PatchOptions {
  /** Bulut gölgesi uygula (varsayılan: evet). */
  clouds?: boolean;
  /** Keşfedilmemiş ada pusu uygula (varsayılan: evet). */
  lockHaze?: boolean;
}

/**
 * three.js Lambert/Standard gölgelendiricisine dünya konumu, bulut gölgesi ve
 * ada pusu ekler. Diğer yamalar (`extraVertex`, `extraFragment`) bundan sonra uygulanır.
 */
export function patchShared(
  shader: THREE.WebGLProgramParametersWithUniforms,
  shared: SharedUniforms,
  opts: PatchOptions = {},
): void {
  const clouds = opts.clouds !== false;
  const haze = opts.lockHaze !== false;
  for (const [k, v] of Object.entries(shared)) shader.uniforms[k] = v;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 adaWp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        adaWp = instanceMatrix * adaWp;
      #endif
      vWorldPos = (modelMatrix * adaWp).xyz;`,
    );
  let frag = shader.fragmentShader.replace("#include <common>", `#include <common>\n${SHARED_FRAG_PARS}`);
  if (haze) {
    frag = frag.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float adaLock = adaLocked(vWorldPos.xz);`,
    );
  } else {
    frag = frag.replace("#include <color_fragment>", "#include <color_fragment>\nfloat adaLock = 0.0;");
  }
  if (clouds) {
    frag = frag.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      float adaCloud = adaCloudShade(vWorldPos.xz);
      reflectedLight.directDiffuse *= adaCloud;
      reflectedLight.directSpecular *= adaCloud;`,
    );
  }
  if (haze) {
    frag = frag.replace(
      "#include <opaque_fragment>",
      `outgoingLight = adaLockHaze(outgoingLight, adaLock);
      #include <opaque_fragment>`,
    );
  }
  shader.fragmentShader = frag;
}
