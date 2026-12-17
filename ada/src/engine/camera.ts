import * as THREE from "three";
import type { CameraState } from "../game/game";

/** Kamera bakış açısı (yerden yükseklik açısı). */
export const ELEVATION = THREE.MathUtils.degToRad(38);
const DISTANCE = 320;
const MIN_VIEW = 5;

function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/**
 * İzometrik dik (ortografik) kamera: sürükleyerek kaydırma (imlecin altındaki zemin
 * imleçle birlikte gider), imlece doğru yakınlaşma, 90°'lik adımlarla dönme, atalet.
 */
export class CameraController {
  readonly camera: THREE.OrthographicCamera;
  /** Bakılan zemin noktası. */
  readonly target = new THREE.Vector3(80, 0, 80);
  azimuth = Math.PI / 4;
  azimuthTarget = Math.PI / 4;
  viewSize = 40;
  viewTarget = 40;
  maxView = 160;
  /** Haritanın kamera merkezinin dolaşabileceği sınırları. */
  bounds = { x0: -10, z0: -10, x1: 170, z1: 170 };
  /** Ana menüdeki yavaş dönüş (radyan/s). */
  orbitSpeed = 0;
  /** Hareket azaltma: yumuşatmalar kısalır, atalet kapanır. */
  reducedMotion = false;
  /** Görüntü merkezinin ekrandaki kayması (piksel). Ana menüde sahne kartın yanına alınır. */
  private offsetX = 0;
  private offsetY = 0;

  private width = 1;
  private height = 1;
  private readonly velocity = new THREE.Vector2();
  private zoomAnchor: THREE.Vector2 | null = null;
  private fly: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  private readonly ray = new THREE.Ray();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly ndc = new THREE.Vector3();
  /** Son uygulamadan beri görünüm değişti mi (gölge kamerası için). */
  changed = true;

  constructor() {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    this.apply();
  }

  setViewport(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.apply();
  }

  get aspect(): number {
    return this.width / this.height;
  }

  get viewportWidth(): number {
    return this.width;
  }

  get viewportHeight(): number {
    return this.height;
  }

  setMapSize(w: number, h: number): void {
    this.bounds = { x0: -6, z0: -6, x1: w + 6, z1: h + 6 };
    this.maxView = Math.max(w, h) * 0.95;
  }

  /** Sahneyi ekranda kaydırır: (x, y) piksel sağa/aşağı. Seçim ışınları da aynı izdüşümü kullanır. */
  setScreenOffset(x: number, y: number): void {
    if (x === this.offsetX && y === this.offsetY) return;
    this.offsetX = x;
    this.offsetY = y;
    this.apply();
  }

  apply(): void {
    const c = this.camera;
    const half = this.viewSize / 2;
    const k = this.viewSize / this.height;
    const ox = this.offsetX * k;
    const oy = this.offsetY * k;
    c.left = -half * this.aspect - ox;
    c.right = half * this.aspect - ox;
    c.top = half + oy;
    c.bottom = -half + oy;
    c.near = 1;
    c.far = DISTANCE * 2.4;
    const ce = Math.cos(ELEVATION);
    c.position.set(
      this.target.x + Math.sin(this.azimuth) * ce * DISTANCE,
      this.target.y + Math.sin(ELEVATION) * DISTANCE,
      this.target.z + Math.cos(this.azimuth) * ce * DISTANCE,
    );
    c.up.set(0, 1, 0);
    c.lookAt(this.target);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.changed = true;
  }

  /** Ekran pikselinden ışın (ortografik: paralel). */
  rayAt(px: number, py: number, out: THREE.Ray = this.ray): THREE.Ray {
    this.ndc.set((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1, -1);
    out.origin.copy(this.ndc).unproject(this.camera);
    this.tmpV.set(this.ndc.x, this.ndc.y, 1).unproject(this.camera);
    out.direction.copy(this.tmpV).sub(out.origin).normalize();
    return out;
  }

  /** Ekran pikselinin y yüksekliğindeki yatay düzlemle kesişimi. */
  groundAt(px: number, py: number, y = 0, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.rayAt(px, py);
    if (Math.abs(r.direction.y) < 1e-6) return null;
    const t = (y - r.origin.y) / r.direction.y;
    if (t < 0) return null;
    return out.copy(r.direction).multiplyScalar(t).add(r.origin);
  }

  private clampTarget(): void {
    const b = this.bounds;
    this.target.x = Math.min(b.x1, Math.max(b.x0, this.target.x));
    this.target.z = Math.min(b.z1, Math.max(b.z0, this.target.z));
  }

  /** Ekrandaki piksel kaymasının zemindeki karşılığı (kamera bu kadar kaymalı). */
  private pixelDelta(dx: number, dy: number): [number, number] {
    const upp = this.viewSize / this.height;
    const ca = Math.cos(this.azimuth);
    const sa = Math.sin(this.azimuth);
    // Sağ vektör (cos a, 0, −sin a); ekranın yukarısı zeminde −(sin a, 0, cos a)
    const kx = dx * upp;
    const ky = (dy * upp) / Math.sin(ELEVATION);
    return [-ca * kx - sa * ky, sa * kx - ca * ky];
  }

  /** Piksel cinsinden kaydırma (sürükleme): imlecin altındaki zemin imleçle gider. */
  panPixels(dx: number, dy: number): void {
    const [mx, mz] = this.pixelDelta(dx, dy);
    this.target.x += mx;
    this.target.z += mz;
    this.clampTarget();
    this.fly = null;
    this.velocity.set(0, 0);
    this.apply();
  }

  /** Sürükleme bırakılınca kalan hız (piksel/s). */
  fling(vx: number, vy: number): void {
    if (this.reducedMotion) return;
    const [mx, mz] = this.pixelDelta(vx, vy);
    const sp = Math.hypot(mx, mz);
    const max = this.viewSize * 3;
    const k = sp > max ? max / sp : 1;
    this.velocity.set(mx * k, mz * k);
  }

  /** Klavye ile kaydırma: yön ekrana göre (x sağ, y yukarı), hız görünüme orantılı. */
  panScreen(sx: number, sy: number, dt: number): void {
    const speed = this.viewSize * 0.9 * dt;
    const ca = Math.cos(this.azimuth);
    const sa = Math.sin(this.azimuth);
    this.target.x += ca * sx * speed - sa * sy * speed;
    this.target.z += -sa * sx * speed - ca * sy * speed;
    this.clampTarget();
    this.fly = null;
    this.apply();
  }

  stopInertia(): void {
    this.velocity.set(0, 0);
  }

  /** İmlece doğru yakınlaş/uzaklaş (factor < 1 yakınlaşır). */
  zoomAt(factor: number, px?: number, py?: number): void {
    this.viewTarget = THREE.MathUtils.clamp(this.viewTarget * factor, MIN_VIEW, this.maxView);
    this.zoomAnchor = px === undefined || py === undefined ? null : new THREE.Vector2(px, py);
    if (this.reducedMotion) this.stepZoom(1);
  }

  setZoom(view: number): void {
    this.viewTarget = THREE.MathUtils.clamp(view, MIN_VIEW, this.maxView);
    this.zoomAnchor = null;
  }

  rotate(dir: 1 | -1): void {
    this.azimuthTarget += (dir * Math.PI) / 2;
    if (this.reducedMotion) {
      this.azimuth = this.azimuthTarget;
      this.apply();
    }
  }

  /** Bir noktaya yumuşakça uç. */
  flyTo(x: number, z: number, view?: number): void {
    this.fly = { from: this.target.clone(), to: new THREE.Vector3(x, 0, z), t: 0, dur: this.reducedMotion ? 0.001 : 0.8 };
    this.velocity.set(0, 0);
    if (view !== undefined) this.setZoom(view);
  }

  private stepZoom(k: number): void {
    const before = this.zoomAnchor ? this.groundAt(this.zoomAnchor.x, this.zoomAnchor.y, 0, this.tmpV2) : null;
    const bx = before?.x ?? 0;
    const bz = before?.z ?? 0;
    this.viewSize = this.viewSize + (this.viewTarget - this.viewSize) * k;
    if (Math.abs(this.viewSize - this.viewTarget) < 1e-3) this.viewSize = this.viewTarget;
    this.apply();
    if (before && this.zoomAnchor) {
      const after = this.groundAt(this.zoomAnchor.x, this.zoomAnchor.y, 0, this.tmpV2);
      if (after) {
        this.target.x += bx - after.x;
        this.target.z += bz - after.z;
        this.clampTarget();
        this.apply();
      }
    }
  }

  update(dt: number): void {
    let moved = false;
    if (this.viewSize !== this.viewTarget) {
      this.stepZoom(1 - Math.exp(-14 * dt));
      moved = true;
    }
    if (this.orbitSpeed) {
      this.azimuth += this.orbitSpeed * dt;
      this.azimuthTarget = this.azimuth;
      moved = true;
    } else if (this.azimuth !== this.azimuthTarget) {
      this.azimuth = damp(this.azimuth, this.azimuthTarget, 12, dt);
      if (Math.abs(this.azimuth - this.azimuthTarget) < 1e-4) this.azimuth = this.azimuthTarget;
      moved = true;
    }
    if (this.fly) {
      this.fly.t += dt / this.fly.dur;
      const t = Math.min(1, this.fly.t);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.target.lerpVectors(this.fly.from, this.fly.to, e);
      if (t >= 1) this.fly = null;
      moved = true;
    } else if (this.velocity.lengthSq() > 1e-6) {
      this.target.x += this.velocity.x * dt;
      this.target.z += this.velocity.y * dt;
      this.clampTarget();
      this.velocity.multiplyScalar(Math.exp(-6 * dt));
      if (this.velocity.lengthSq() < 1e-4) this.velocity.set(0, 0);
      moved = true;
    }
    if (moved) this.apply();
  }

  getState(): CameraState {
    return { x: this.target.x, z: this.target.z, viewSize: this.viewTarget, azimuth: this.azimuthTarget };
  }

  setState(s: CameraState): void {
    this.target.set(s.x, 0, s.z);
    this.viewSize = this.viewTarget = THREE.MathUtils.clamp(s.viewSize, MIN_VIEW, this.maxView);
    this.azimuth = this.azimuthTarget = s.azimuth;
    this.velocity.set(0, 0);
    this.fly = null;
    this.clampTarget();
    this.apply();
  }

  /** Görünümün zemindeki izdüşümü (mini harita çerçevesi için): 4 köşe. */
  footprint(): { x: number; z: number }[] {
    const pts: { x: number; z: number }[] = [];
    for (const [px, py] of [
      [0, 0],
      [this.width, 0],
      [this.width, this.height],
      [0, this.height],
    ]) {
      const g = this.groundAt(px, py, 0, this.tmpV);
      if (g) pts.push({ x: g.x, z: g.z });
    }
    return pts;
  }
}
