import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SEA_LEVEL, type World } from "../../game/world/world";
import { lin } from "../palette";

/** Direğin boyu ve tellerin bağlandığı yükseklik. */
const POLE_H = 0.62;
const WIRE_SAG = 0.07;
const WIRE_SEGMENTS = 5;
/** Telin direk ekseninden yana kayması (iki tel). */
const WIRE_SPREAD = 0.11;
const PIPE_HALF = 0.075;
const PIPE_LIFT = 0.05;

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Ahşap direk: gövde, travers ve iki izolatör (tek parça geometri, örneklenerek çizilir). */
function poleGeometry(): THREE.BufferGeometry {
  const parts = [
    box(0.045, POLE_H, 0.045, 0, POLE_H / 2, 0),
    box(0.3, 0.028, 0.035, 0, POLE_H - 0.05, 0),
    box(0.03, 0.05, 0.03, -WIRE_SPREAD, POLE_H - 0.012, 0),
    box(0.03, 0.05, 0.03, WIRE_SPREAD, POLE_H - 0.012, 0),
  ];
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  for (const p of parts) p.dispose();
  // İzolatörler açık renkli: köşe rengiyle.
  const pos = merged.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  const wood = lin("#6d5138");
  const arm = lin("#5a4430");
  const insulator = lin("#d9e2e8");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const x = Math.abs(pos.getX(i));
    const c = y > POLE_H - 0.04 && x > WIRE_SPREAD - 0.03 ? insulator : y > POLE_H - 0.07 ? arm : wood;
    colors[i * 3] = c[0];
    colors[i * 3 + 1] = c[1];
    colors[i * 3 + 2] = c[2];
  }
  merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * Elektrik hatları ve su boruları. Hat kareleri ahşap direkler ve aralarında sarkan
 * tellerle çizilir; direğe bitişik yapılara bir bağlantı teli iner. Borular yer altında
 * kabul edilir: yalnızca su katmanında ya da boru aracında, zeminin üstünde ince mavi
 * şeritler olarak görünür. Bütün geometri koddan üretilir.
 */
export class NetworkLayer {
  readonly group = new THREE.Group();
  private readonly world: World;
  private readonly poleGeo = poleGeometry();
  private readonly poleMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly wireMat = new THREE.LineBasicMaterial({ color: new THREE.Color("#262a31") });
  private readonly pipeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#3a86ff"),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  });
  private poles: THREE.InstancedMesh | null = null;
  private wires: THREE.LineSegments | null = null;
  private pipes: THREE.Mesh | null = null;
  private powerDirty = true;
  private pipesDirty = true;
  private pipesVisible = false;

  constructor(world: World) {
    this.world = world;
  }

  markPower(): void {
    this.powerDirty = true;
  }

  markPipes(): void {
    this.pipesDirty = true;
  }

  markAll(): void {
    this.powerDirty = true;
    this.pipesDirty = true;
  }

  setPipesVisible(on: boolean): void {
    this.pipesVisible = on;
    if (this.pipes) this.pipes.visible = on;
  }

  /** Bekleyen değişiklikleri işler. Geometri değiştiyse true (gölge yenilenmeli). */
  flush(): boolean {
    let changed = false;
    if (this.powerDirty) {
      this.powerDirty = false;
      this.rebuildPower();
      changed = true;
    }
    if (this.pipesDirty && this.pipesVisible) {
      this.pipesDirty = false;
      this.rebuildPipes();
    }
    return changed;
  }

  private ground(x: number, z: number): number {
    return Math.max(SEA_LEVEL, this.world.surfaceHeight(x, z));
  }

  /** Direğin kare içindeki yeri: yol karesinde kenara çekilir. */
  private polePoint(x: number, z: number): [number, number] {
    return this.world.hasRoad(x, z) ? [x + 0.86, z + 0.86] : [x + 0.5, z + 0.5];
  }

  private rebuildPower(): void {
    const w = this.world;
    const W = w.width;
    const H = w.height;
    const has = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H && w.power[z * W + x] !== 0;
    let count = 0;
    for (let i = 0; i < w.power.length; i++) if (w.power[i]) count++;

    if (this.poles) {
      this.group.remove(this.poles);
      this.poles.dispose();
      this.poles = null;
    }
    if (this.wires) {
      this.group.remove(this.wires);
      this.wires.geometry.dispose();
      this.wires = null;
    }
    if (!count) return;

    const poles = new THREE.InstancedMesh(this.poleGeo, this.poleMat, count);
    poles.castShadow = true;
    poles.receiveShadow = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const wire: number[] = [];
    const top = (x: number, z: number): [number, number, number, boolean] => {
      const [px, pz] = this.polePoint(x, z);
      const horizontal = has(x - 1, z) || has(x + 1, z);
      const vertical = has(x, z - 1) || has(x, z + 1);
      return [px, this.ground(px, pz) + POLE_H, pz, horizontal && !vertical];
    };
    const span = (a: [number, number, number, boolean], b: [number, number, number, boolean], along: "x" | "z") => {
      // İki tel, traversın iki ucundan: hat x boyuncaysa z yönünde, z boyuncaysa x yönünde ayrılır.
      for (const side of [-1, 1]) {
        const ox = along === "z" ? side * WIRE_SPREAD : 0;
        const oz = along === "x" ? side * WIRE_SPREAD : 0;
        let prev: [number, number, number] | null = null;
        for (let k = 0; k <= WIRE_SEGMENTS; k++) {
          const t = k / WIRE_SEGMENTS;
          const x = a[0] + (b[0] - a[0]) * t + ox;
          const z = a[2] + (b[2] - a[2]) * t + oz;
          const y = a[1] + (b[1] - a[1]) * t - WIRE_SAG * 4 * t * (1 - t);
          if (prev) wire.push(prev[0], prev[1], prev[2], x, y, z);
          prev = [x, y, z];
        }
      }
    };
    let n = 0;
    const linked = new Set<string>();
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        if (!w.power[z * W + x]) continue;
        const t = top(x, z);
        pos.set(t[0], t[1] - POLE_H, t[2]);
        q.setFromAxisAngle(up, t[3] ? Math.PI / 2 : 0);
        m.compose(pos, q, scale);
        poles.setMatrixAt(n++, m);
        if (has(x + 1, z)) span(t, top(x + 1, z), "x");
        if (has(x, z + 1)) span(t, top(x, z + 1), "z");
        // Bitişik yapılara bağlantı teli (her direkten her yapıya bir tane).
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
          const id = w.occupant[nz * W + nx];
          if (!id) continue;
          const key = `${x},${z}:${id}`;
          if (linked.has(key)) continue;
          linked.add(key);
          const b = w.buildings.get(id);
          if (!b) continue;
          const ex = dx === 0 ? t[0] : dx > 0 ? nx : nx + 1;
          const ez = dz === 0 ? t[2] : dz > 0 ? nz : nz + 1;
          const ey = b.baseHeight + 0.32;
          const steps = 3;
          let prev: [number, number, number] = [t[0], t[1], t[2]];
          for (let k = 1; k <= steps; k++) {
            const s = k / steps;
            const p: [number, number, number] = [t[0] + (ex - t[0]) * s, t[1] + (ey - t[1]) * s - 0.03 * 4 * s * (1 - s), t[2] + (ez - t[2]) * s];
            wire.push(prev[0], prev[1], prev[2], p[0], p[1], p[2]);
            prev = p;
          }
        }
      }
    }
    poles.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    this.poles = poles;
    this.group.add(poles);
    if (wire.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
      const lines = new THREE.LineSegments(g, this.wireMat);
      lines.frustumCulled = false;
      this.wires = lines;
      this.group.add(lines);
    }
  }

  private rebuildPipes(): void {
    const w = this.world;
    const W = w.width;
    const H = w.height;
    if (this.pipes) {
      this.group.remove(this.pipes);
      this.pipes.geometry.dispose();
      this.pipes = null;
    }
    const has = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H && w.pipes[z * W + x] !== 0;
    const v: number[] = [];
    const y = (fx: number, fz: number) => this.ground(fx, fz) + PIPE_LIFT;
    const quad = (x0: number, z0: number, x1: number, z1: number) => {
      // x0..x1, z0..z1 dikdörtgeni; köşe yükseklikleri araziden.
      const a = [x0, y(x0, z0), z0];
      const b = [x1, y(x1, z0), z0];
      const c = [x1, y(x1, z1), z1];
      const d = [x0, y(x0, z1), z1];
      v.push(...a, ...d, ...b, ...b, ...d, ...c);
    };
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        if (!w.pipes[z * W + x]) continue;
        const cx = x + 0.5;
        const cz = z + 0.5;
        quad(cx - PIPE_HALF * 1.6, cz - PIPE_HALF * 1.6, cx + PIPE_HALF * 1.6, cz + PIPE_HALF * 1.6);
        if (has(x + 1, z)) quad(cx, cz - PIPE_HALF, cx + 1, cz + PIPE_HALF);
        if (has(x, z + 1)) quad(cx - PIPE_HALF, cz, cx + PIPE_HALF, cz + 1);
        // Bitişik yapıya giriş
        if (x + 1 < W && w.occupant[z * W + x + 1]) quad(cx, cz - PIPE_HALF, x + 1.15, cz + PIPE_HALF);
        if (x - 1 >= 0 && w.occupant[z * W + x - 1]) quad(x - 0.15, cz - PIPE_HALF, cx, cz + PIPE_HALF);
        if (z + 1 < H && w.occupant[(z + 1) * W + x]) quad(cx - PIPE_HALF, cz, cx + PIPE_HALF, z + 1.15);
        if (z - 1 >= 0 && w.occupant[(z - 1) * W + x]) quad(cx - PIPE_HALF, z - 0.15, cx + PIPE_HALF, cz);
      }
    }
    if (!v.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    const mesh = new THREE.Mesh(g, this.pipeMat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    mesh.visible = this.pipesVisible;
    this.pipes = mesh;
    this.group.add(mesh);
  }

  dispose(): void {
    this.poles?.dispose();
    this.wires?.geometry.dispose();
    this.pipes?.geometry.dispose();
    this.poleGeo.dispose();
    this.poleMat.dispose();
    this.wireMat.dispose();
    this.pipeMat.dispose();
  }
}
