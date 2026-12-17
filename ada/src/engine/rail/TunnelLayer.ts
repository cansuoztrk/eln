import * as THREE from "three";
import { getBuildingDef } from "../../game/catalog/buildings";
import { LINE_COLORS, type LinePlan } from "../../game/transport/lines";
import { entranceTarget, stationName } from "../../game/transport/stations";
import type { Building, World } from "../../game/world/world";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { curveAt, isStraight, RAIL_DIM, stubCurve, tileCurve, tileRoutes, type Curve } from "./geometry";

type V3 = [number, number, number];

const COL = {
  casing: lin("#1d2231"),
  inner: lin("#3a425c"),
  track: lin("#9aa3b5"),
  platform: lin("#ddd6ee"),
  station: lin("#c25bd6"),
  ring: lin("#ffd166"),
  entrance: lin("#e3a8ff"),
  link: lin("#e3a8ff"),
  depot: lin("#7c8594"),
  depotLine: lin("#aab2bf"),
} as const;

/** Tünelin çizildiği yükseklik: yüzeyin hemen üstü (derinlik sınaması kapalı; izdüşüm yüzeyle hizalı kalır). */
const LIFT = 0.04;

/**
 * Yer altı görünümü (Aşama 4): bilgi katmanı "Yer altı" açıkken metro tünellerini, raylarını
 * (hat renkleriyle), istasyon peronlarını, aktarma istasyonlarını, girişlerin bağlandığı
 * istasyonu, depoları ve istasyon adlarını yüzeyin üstüne, derinlik sınaması kapalı çizer;
 * yüzey bilgi katmanıyla soluklaştığı için ağ kesit gibi okunur. Görünmezken kurulmaz; ray,
 * hat ya da yapılar değişince bir sonraki karede yeniden kurulur.
 */
export class TunnelLayer {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicMaterial;
  private mesh: THREE.Mesh | null = null;
  private labels: THREE.Sprite[] = [];
  private dirty = true;
  private shown = false;
  private readonly p = [0, 0, 0, 0];

  constructor(
    private readonly world: World,
    /** Çalışan hatların çözümleri (hat renkleri ve aktarma istasyonları için). */
    private readonly plans: () => Iterable<LinePlan>,
  ) {
    this.material = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true, opacity: 0.96 });
    this.group.visible = false;
    this.group.renderOrder = 20;
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.group.visible = on;
    if (on) this.dirty = true;
  }

  get visible(): boolean {
    return this.shown;
  }

  markDirty(): void {
    this.dirty = true;
  }

  /** Görünürse ve bir şey değiştiyse yeniden kurar. */
  flush(): void {
    if (!this.shown || !this.dirty) return;
    this.dirty = false;
    this.rebuild();
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }

  private clear(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    for (const s of this.labels) {
      this.group.remove(s);
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.labels = [];
  }

  private y(fx: number, fz: number): number {
    return this.world.surfaceHeight(fx, fz) + LIFT;
  }

  private rebuild(): void {
    this.clear();
    const w = this.world;
    // Kare → üstünden geçen metro hatlarının renkleri; istasyon → hat sayısı.
    const colorsAt = new Map<number, string[]>();
    const linesAt = new Map<number, string[]>();
    for (const plan of this.plans()) {
      if (!plan.ok || plan.line.mode !== "metro") continue;
      const color = LINE_COLORS[plan.line.color % LINE_COLORS.length];
      for (const leg of plan.legs) {
        for (const t of leg.tiles) {
          const list = colorsAt.get(t) ?? [];
          if (!list.includes(color)) list.push(color);
          colorsAt.set(t, list);
        }
      }
      for (const id of new Set(plan.order.seq)) {
        const list = linesAt.get(id) ?? [];
        if (!list.includes(color)) list.push(color);
        linesAt.set(id, list);
      }
    }
    const b = new ModelBuilder(0);
    const curves: { i: number; c: Curve }[] = [];
    for (let i = 0; i < w.tunnel.length; i++) {
      if (!w.tunnel[i]) continue;
      const x = i % w.width;
      const z = (i - x) / w.width;
      const mask = w.trackMask(1, i);
      const { routes, stubs } = tileRoutes(w, 1, i, mask);
      for (const [a, c] of routes) curves.push({ i, c: tileCurve(x, z, a, c) });
      for (const d of stubs) curves.push({ i, c: stubCurve(x, z, d) });
      if (!mask) curves.push({ i, c: { ax: x + 0.2, az: z + 0.5, cx: x + 0.5, cz: z + 0.5, bx: x + 0.8, bz: z + 0.5 } });
    }
    // Katmanlar sırayla: kılıf, iç, istasyon ve depolar, raylar, işaretler.
    for (const { c } of curves) this.band(b, c, 0.27, COL.casing);
    for (const { c } of curves) this.band(b, c, 0.21, COL.inner);
    const metro: Building[] = [];
    for (const bld of w.buildings.values()) {
      const def = getBuildingDef(bld.defId);
      if (def.station?.modes.includes("metro")) {
        metro.push(bld);
        this.rect(b, bld.x + 0.06, bld.z + 0.06, bld.x + bld.w - 0.06, bld.z + bld.d - 0.06, COL.station);
        this.rect(b, bld.x + 0.16, bld.z + 0.16, bld.x + bld.w - 0.16, bld.z + bld.d - 0.16, COL.platform);
      } else if (def.depot?.family === "metro") {
        this.rect(b, bld.x + 0.08, bld.z + 0.08, bld.x + bld.w - 0.08, bld.z + bld.d - 0.08, COL.depot);
        for (let k = 0.5; k < bld.w + bld.d; k += 0.5) {
          const ax = bld.x + Math.min(k, bld.w);
          const az = bld.z + Math.max(0, k - bld.w);
          const bx = bld.x + Math.max(0, k - bld.d);
          const bz = bld.z + Math.min(k, bld.d);
          this.strip(b, [ax, az], [bx, bz], 0.025, COL.depotLine);
        }
      } else if (def.entrance?.modes.includes("metro")) {
        const target = entranceTarget(w, bld);
        const ex = bld.x + bld.w / 2;
        const ez = bld.z + bld.d / 2;
        if (target) this.strip(b, [ex, ez], [target.station.x + target.station.w / 2, target.station.z + target.station.d / 2], 0.05, COL.link);
        this.rect(b, ex - 0.22, ez - 0.22, ex + 0.22, ez + 0.22, COL.entrance);
      }
    }
    for (const { i, c } of curves) {
      const colors = colorsAt.get(i);
      const tracks = [-RAIL_DIM.spacing / 2, RAIL_DIM.spacing / 2];
      tracks.forEach((o, k) => {
        const col = colors ? lin(colors[k % colors.length]) : COL.track;
        this.band(b, c, colors ? 0.035 : 0.022, col, o);
      });
    }
    for (const bld of metro) {
      const lines = linesAt.get(bld.id) ?? [];
      if (lines.length < 2) continue;
      const cx = bld.x + bld.w / 2;
      const cz = bld.z + bld.d / 2;
      const y = this.y(cx, cz) + 0.01;
      b.disc(cx, y, cz, 0.34, 20, COL.ring);
      b.disc(cx, y + 0.002, cz, 0.24, 20, COL.casing);
    }
    if (b.vertexCount) {
      const g = b.toGeometry();
      g.deleteAttribute("aFacade");
      g.deleteAttribute("normal");
      const mesh = new THREE.Mesh(g, this.material);
      mesh.renderOrder = 20;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      this.mesh = mesh;
      this.group.add(mesh);
    }
    for (const bld of metro) this.label(bld, stationName(w, bld), linesAt.get(bld.id) ?? []);
  }

  /** Eğri boyunca, eksenden `offset` kayık, yarı genişliği `half` olan yatay şerit. */
  private band(b: ModelBuilder, c: Curve, half: number, col: RGB, offset = 0): void {
    const n = isStraight(c) ? 1 : 8;
    const p = this.p;
    let prev: { l: V3; r: V3 } | null = null;
    for (let k = 0; k <= n; k++) {
      curveAt(c, k / n, p);
      const x = p[0] - p[3] * offset;
      const z = p[1] + p[2] * offset;
      const y = this.y(p[0], p[1]);
      const l: V3 = [x + p[3] * half, y, z - p[2] * half];
      const r: V3 = [x - p[3] * half, y, z + p[2] * half];
      if (prev) this.up(b, prev.l, prev.r, r, l, col);
      prev = { l, r };
    }
  }

  /** İki nokta arasında düz şerit. */
  private strip(b: ModelBuilder, a: [number, number], c: [number, number], half: number, col: RGB): void {
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;
    this.up(
      b,
      [a[0] - nx, this.y(a[0], a[1]), a[1] - nz],
      [a[0] + nx, this.y(a[0], a[1]), a[1] + nz],
      [c[0] + nx, this.y(c[0], c[1]), c[1] + nz],
      [c[0] - nx, this.y(c[0], c[1]), c[1] - nz],
      col,
    );
  }

  private rect(b: ModelBuilder, x0: number, z0: number, x1: number, z1: number, col: RGB): void {
    this.up(b, [x0, this.y(x0, z0), z0], [x0, this.y(x0, z1), z1], [x1, this.y(x1, z1), z1], [x1, this.y(x1, z0), z0], col);
  }

  /** Yukarı bakan dörtgen (köşe sırası gerekirse çevrilir; arka yüzler çizilmez). */
  private up(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, col: RGB): void {
    const ux = p1[0] - p0[0];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vz = p2[2] - p0[2];
    if (uz * vx - ux * vz >= 0) b.quad(p0, p1, p2, p3, col);
    else b.quad(p3, p2, p1, p0, col);
  }

  /** İstasyon adı: tuvale yazılmış etiket (kodla çizilir; dış yazı tipi yok) ve hat renkleri. */
  private label(bld: Building, text: string, colors: string[]): void {
    const canvas = document.createElement("canvas");
    const scale = 2;
    const font = `600 ${15 * scale}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.font = font;
    const dot = 10 * scale;
    const pad = 8 * scale;
    const textW = Math.ceil(ctx.measureText(text).width);
    const dotsW = colors.length ? colors.length * (dot + 4 * scale) + 2 * scale : 0;
    canvas.width = textW + dotsW + pad * 2;
    canvas.height = 28 * scale;
    ctx.font = font;
    ctx.fillStyle = "rgba(18, 22, 34, 0.88)";
    const r = 8 * scale;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, r);
    ctx.fill();
    let x = pad;
    for (const c of colors) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + dot / 2, canvas.height / 2, dot / 2, 0, Math.PI * 2);
      ctx.fill();
      x += dot + 4 * scale;
    }
    if (colors.length) x += 2 * scale;
    ctx.fillStyle = "#f4f1fb";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, canvas.height / 2 + scale);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true });
    const sprite = new THREE.Sprite(mat);
    const h = 0.62;
    sprite.scale.set((h * canvas.width) / canvas.height, h, 1);
    const cx = bld.x + bld.w / 2;
    const cz = bld.z + bld.d / 2;
    sprite.position.set(cx, this.y(cx, cz) + 0.9, cz);
    sprite.renderOrder = 21;
    this.labels.push(sprite);
    this.group.add(sprite);
  }
}
