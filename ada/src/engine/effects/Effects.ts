import * as THREE from "three";
import { hash2i } from "../../game/core/rng";

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  start: number;
  life: number;
  size: number;
}

interface Ring {
  mesh: THREE.Mesh;
  start: number;
  life: number;
  size: number;
}

const MAX_PUFFS = 160;

/**
 * Küçük görsel geri bildirimler: inşa/yıkımda toz bulutu, yerleşimde yayılan halka.
 * Hepsi önceden ayrılmış havuzlardan; çöp üretmez.
 */
export class Effects {
  readonly group = new THREE.Group();
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private readonly rings: Ring[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private seq = 0;

  constructor() {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xe9e1d2, flatShading: true });
    this.puffMesh = new THREE.InstancedMesh(geo, mat, MAX_PUFFS);
    this.puffMesh.count = 0;
    this.puffMesh.frustumCulled = false;
    this.group.add(this.puffMesh);
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 48, 1),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, opacity: 0 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      ring.renderOrder = 7;
      this.group.add(ring);
      this.rings.push({ mesh: ring, start: -1, life: 0.9, size: 1 });
    }
  }

  /** Dikdörtgen alanın çevresinde toz bulutu. */
  dust(x0: number, z0: number, x1: number, z1: number, y: number, now: number, amount = 1): void {
    const w = x1 - x0;
    const d = z1 - z0;
    const n = Math.min(40, Math.round((8 + (w + d) * 3) * amount));
    for (let i = 0; i < n; i++) {
      const h = hash2i(i, this.seq++, 991);
      const t = (h & 1023) / 1023;
      const side = (h >>> 10) & 3;
      let x: number;
      let z: number;
      if (side === 0) {
        x = x0 + t * w;
        z = z0;
      } else if (side === 1) {
        x = x1;
        z = z0 + t * d;
      } else if (side === 2) {
        x = x0 + t * w;
        z = z1;
      } else {
        x = x0;
        z = z0 + t * d;
      }
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const dx = x - cx;
      const dz = z - cz;
      const len = Math.hypot(dx, dz) || 1;
      const sp = 0.4 + ((h >>> 12) & 255) / 255;
      const puff: Puff = {
        x,
        y: y + 0.05,
        z,
        vx: (dx / len) * sp,
        vy: 0.25 + ((h >>> 20) & 255) / 512,
        vz: (dz / len) * sp,
        start: now + ((h >>> 4) & 63) / 400,
        life: 0.9 + ((h >>> 8) & 127) / 200,
        size: 0.1 + ((h >>> 16) & 127) / 700,
      };
      if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
      this.puffs.push(puff);
    }
  }

  /** Zeminde yayılan halka. */
  ring(cx: number, cz: number, y: number, size: number, now: number, color = "#ffffff"): void {
    const r = this.rings.find((x) => x.start < 0) ?? this.rings[0];
    r.start = now;
    r.size = size;
    r.mesh.position.set(cx, y + 0.06, cz);
    (r.mesh.material as THREE.MeshBasicMaterial).color.set(color);
    r.mesh.visible = true;
  }

  /** Etkin efekt varsa true. */
  update(now: number): boolean {
    let alive = 0;
    for (let i = 0; i < this.puffs.length; i++) {
      const pf = this.puffs[i];
      const t = (now - pf.start) / pf.life;
      if (t >= 1) {
        this.puffs.splice(i, 1);
        i--;
        continue;
      }
      if (t < 0) {
        this.s.set(0, 0, 0);
      } else {
        const ease = 1 - Math.pow(1 - t, 2);
        this.p.set(pf.x + pf.vx * ease * 0.6, pf.y + pf.vy * ease, pf.z + pf.vz * ease * 0.6);
        const sc = pf.size * (0.6 + ease * 1.4) * (1 - t * t);
        this.s.set(sc, sc * 0.8, sc);
      }
      this.m.compose(this.p, this.q, this.s);
      this.puffMesh.setMatrixAt(alive++, this.m);
    }
    this.puffMesh.count = alive;
    if (alive) this.puffMesh.instanceMatrix.needsUpdate = true;

    let rings = 0;
    for (const r of this.rings) {
      if (r.start < 0) continue;
      const t = (now - r.start) / r.life;
      if (t >= 1) {
        r.start = -1;
        r.mesh.visible = false;
        continue;
      }
      rings++;
      const sc = r.size * (0.6 + t * 0.8);
      r.mesh.scale.set(sc, sc, sc);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.8;
    }
    return alive > 0 || rings > 0;
  }

  dispose(): void {
    this.puffMesh.geometry.dispose();
    (this.puffMesh.material as THREE.Material).dispose();
    this.puffMesh.dispose();
    for (const r of this.rings) {
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.group.clear();
  }
}
