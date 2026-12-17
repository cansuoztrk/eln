import * as THREE from "three";
import { lin } from "../palette";
import { ModelBuilder, S, type AnimatedPart } from "./kit";

/**
 * Dönen parçalar (rüzgâr türbini pervanesi, dönme dolap, atlıkarınca). Her tür için
 * tek bir örneklenmiş çizim; her karede yalnızca dönüş matrisleri güncellenir.
 */

type Kind = AnimatedPart["kind"];

function rotorGeometry(b: ModelBuilder): void {
  const white = lin("#f1f1ee");
  b.sphere(0, 0, 0.03, 0.05, 8, 4, white);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const L = 0.82;
    const root = 0.045;
    const tip = 0.012;
    const p = (r: number, w: number, z: number): [number, number, number] => [ca * r - sa * w, sa * r + ca * w, z];
    b.quad(p(0.04, -root, 0.02), p(L, -tip, 0.02), p(L, tip, 0.02), p(0.04, root, 0.02), white);
    b.quad(p(0.04, root, 0.0), p(L, tip, 0.0), p(L, -tip, 0.0), p(0.04, -root, 0.0), white);
  }
}

function ferrisGeometry(b: ModelBuilder): void {
  const rim = lin("#f4f1ea");
  const spoke = lin("#c9cdd1");
  const R = 0.82;
  const n = 16;
  for (const z of [-0.1, 0.1]) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      b.beam([Math.cos(a0) * R, Math.sin(a0) * R, z], [Math.cos(a1) * R, Math.sin(a1) * R, z], 0.03, rim);
      if (i % 2 === 0) b.beam([0, 0, z], [Math.cos(a0) * R, Math.sin(a0) * R, z], 0.015, spoke);
    }
  }
  const cabins = ["#e05a4e", "#f0b63e", "#4a90d0", "#5cb87a", "#e886b0", "#8c72d0"];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = Math.cos(a) * R;
    const y = Math.sin(a) * R;
    b.box(x, y - 0.13, 0, 0.1, 0.1, 0.12, { color: lin(cabins[i % cabins.length]), top: lin("#f4f1ea"), ao: false });
  }
  // Aks
  b.box(0, -0.03, 0, 0.06, 0.06, 0.3, { color: spoke, ao: false });
}

function carouselGeometry(b: ModelBuilder): void {
  const canopy = lin("#e05a4e");
  const stripe = lin("#f7f3e8");
  b.cylinder(0, 0.36, 0, 0.47, 0.04, 16, stripe, { top: canopy });
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2;
    const a1 = ((i + 1) / 16) * Math.PI * 2;
    b.tri([0, 0.58, 0], [Math.cos(a1) * 0.48, 0.4, Math.sin(a1) * 0.48], [Math.cos(a0) * 0.48, 0.4, Math.sin(a0) * 0.48], i % 2 ? canopy : stripe, S.Plain);
  }
  b.box(0, 0.58, 0, 0.02, 0.08, 0.02, { color: lin("#f0c34c"), ao: false });
  const horses = ["#f7f3e8", "#d9a98a", "#2f3238", "#f0c34c"];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * 0.34;
    const z = Math.sin(a) * 0.34;
    b.box(x, 0, z, 0.012, 0.36, 0.012, { color: lin("#f0c34c"), ao: false });
    b.boxYaw(x, 0.1 + (i % 2) * 0.05, z, 0.05, 0.05, 0.13, -a, { color: lin(horses[i % horses.length]), ao: false });
  }
}

function makeGeometry(kind: Kind): THREE.BufferGeometry {
  const b = new ModelBuilder(0);
  if (kind === "rotor") rotorGeometry(b);
  else if (kind === "ferris") ferrisGeometry(b);
  else carouselGeometry(b);
  const g = b.toGeometry();
  const n = b.vertexCount;
  g.setAttribute("aBid", new THREE.Float32BufferAttribute(new Float32Array(n).fill(-1), 1));
  const build = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) build[i * 2] = -1000;
  g.setAttribute("aBuild", new THREE.Float32BufferAttribute(build, 2));
  return g;
}

interface Entry {
  part: AnimatedPart;
  /** Bu zamandan önce görünmez (inşa animasyonu bitene kadar). */
  visibleAt: number;
}

export class AnimatedParts {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<Kind, THREE.InstancedMesh>();
  private readonly geometries = new Map<Kind, THREE.BufferGeometry>();
  private readonly entries = new Map<number, Entry[]>();
  private readonly material: THREE.Material;
  private dirty = true;
  private readonly m = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly s = new THREE.Matrix4();

  constructor(material: THREE.Material) {
    this.material = material;
  }

  set(buildingId: number, parts: AnimatedPart[], visibleAt: number): void {
    if (parts.length) this.entries.set(buildingId, parts.map((part) => ({ part, visibleAt })));
    else this.entries.delete(buildingId);
    this.dirty = true;
  }

  remove(buildingId: number): void {
    if (this.entries.delete(buildingId)) this.dirty = true;
  }

  clear(): void {
    this.entries.clear();
    this.dirty = true;
  }

  private ensureMesh(kind: Kind, count: number): THREE.InstancedMesh {
    let mesh = this.meshes.get(kind);
    if (!mesh || mesh.instanceMatrix.count < count) {
      if (mesh) {
        this.group.remove(mesh);
        mesh.dispose();
      }
      let g = this.geometries.get(kind);
      if (!g) {
        g = makeGeometry(kind);
        this.geometries.set(kind, g);
      }
      mesh = new THREE.InstancedMesh(g, this.material, Math.max(8, Math.ceil(count * 1.5)));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.meshes.set(kind, mesh);
      this.group.add(mesh);
    }
    return mesh;
  }

  update(time: number): void {
    const byKind = new Map<Kind, Entry[]>();
    for (const list of this.entries.values()) {
      for (const e of list) {
        let arr = byKind.get(e.part.kind);
        if (!arr) byKind.set(e.part.kind, (arr = []));
        arr.push(e);
      }
    }
    if (this.dirty) {
      for (const [kind, mesh] of this.meshes) if (!byKind.has(kind)) mesh.count = 0;
      this.dirty = false;
    }
    for (const [kind, list] of byKind) {
      const mesh = this.ensureMesh(kind, list.length);
      for (let i = 0; i < list.length; i++) {
        const { part, visibleAt } = list[i];
        const vis = time >= visibleAt ? Math.min(1, (time - visibleAt) / 0.4) : 0;
        const angle = time * part.speed + part.phase;
        this.t.makeTranslation(part.x, part.y, part.z);
        this.r.makeRotationY(part.yaw);
        this.m.multiplyMatrices(this.t, this.r);
        if (kind === "carousel") this.r.makeRotationY(angle);
        else this.r.makeRotationZ(angle);
        this.m.multiply(this.r);
        const sc = part.scale * vis;
        this.s.makeScale(sc, sc, sc);
        this.m.multiply(this.s);
        mesh.setMatrixAt(i, this.m);
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.dispose();
    for (const g of this.geometries.values()) g.dispose();
    this.group.clear();
  }
}
