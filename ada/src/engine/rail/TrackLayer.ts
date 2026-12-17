import * as THREE from "three";
import { getBuildingDef } from "../../game/catalog/buildings";
import { trackTypeDef, type TrackTypeDef } from "../../game/catalog/rail";
import type { Rect } from "../../game/core/math";
import type { World } from "../../game/world/world";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { ROAD_LIFT } from "../roads/RoadLayer";
import { patchShared, type SharedUniforms } from "../shared";
import { CHUNK } from "../terrain/TerrainLayer";
import { airfieldGlowMaterial, airfieldTile, regionalRunwayLights } from "./airfieldTiles";
import { curveAt, curveLength, isStraight, isViaductTile, RAIL_DIM, stubCurve, tileCurve, tileRoutes, type Curve, type TrackHeights } from "./geometry";

type V3 = [number, number, number];

const COL = {
  ballast: lin("#8c8479"),
  ballastSide: lin("#6c655c"),
  slab: lin("#a6a49e"),
  slabSide: lin("#7d7b76"),
  grass: lin("#6a9a50"),
  curb: lin("#a9a59c"),
  sleeper: lin("#aaa59c"),
  sleeperDark: lin("#8a867f"),
  railTop: lin("#dfe3e8"),
  railSide: lin("#6a5e56"),
  groove: lin("#2b2d31"),
  streetBed: lin("#7b7d80"),
  concrete: lin("#bcb8b0"),
  concreteDark: lin("#8f8b84"),
  pole: lin("#59616a"),
  wire: lin("#30353b"),
  buffer: lin("#c8553d"),
} as const;

/** Sokak tramvayında rayın ve oluğun asfalttan yüksekliği. */
const STREET_RAIL = 0.006;
const STREET_GROOVE = 0.004;
const STREET_BED = 0.0025;

const UP: V3 = [0, 1, 0];
const DOWN: V3 = [0, -1, 0];

/**
 * Ray üstünün yüksekliği (trenler bunun üstünde gider): kare `i`'de girişi `from`, çıkışı `to`
 * kapısında olan eğrinin t noktası (x, z). Çizimle aynı hesap: taban (arazi, yol ya da ray
 * köprüsü tabliyesi), viyadük geçidi, sokakta yol yüzeyi, yatak ya da sokak rayı ve ray.
 */
export function railTopHeight(world: World, heights: TrackHeights, i: number, x: number, z: number, from: number, to: number, t: number): number {
  const def = trackTypeDef(world.track[i]);
  const street = !!def && def.road === "shared" && !!world.road[i];
  const bridge = !!world.trackBridge[i];
  const a = heights.portLift(i, from);
  const b = heights.portLift(i, to);
  return heights.base(i, x, z) + a + (b - a) * t + (street || bridge ? ROAD_LIFT : 0) + (street ? STREET_RAIL : RAIL_DIM.bedHeight) + RAIL_DIM.railHeight;
}

/** Normali `out` yönüne bakan dörtgen (köşe sırası gerekirse çevrilir). */
function face(b: ModelBuilder, p0: V3, p1: V3, p2: V3, p3: V3, col: RGB, out: V3): void {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vy = p2[1] - p0[1];
  const vz = p2[2] - p0[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) b.quad(p0, p1, p2, p3, col);
  else b.quad(p3, p2, p1, p0, col);
}

interface Sample {
  x: number;
  z: number;
  /** Gidiş yönü (birim). Sağ taraf (−tz, tx). */
  tx: number;
  tz: number;
  /** Rayın oturduğu yüzey (arazi, tabliye ya da geçit) ve eğri parametresi. */
  y: number;
  t: number;
}

/** Ray karesinin biçimi (çizim). */
interface TileLook {
  def: TrackTypeDef;
  /** Yolun üstünde (sokak tramvayı): yatak yok, raylar asfalta gömülü. */
  street: boolean;
  /** Köprü ya da geçit üstünde: yatak tabliyeye oturur, şev araziye inmez. */
  raised: boolean;
  /** Ray köprüsünde: tabliyenin üst yüzünü de bu katman çizer. */
  bridge: boolean;
  double: boolean;
}

/**
 * Yüzey rayları (Aşama 4): tramvay, banliyö ve hızlı tren hatları. Her kare, bağlantılarının
 * oluşturduğu geçişlerin eğrileri boyunca çizilir (`geometry.ts`): balast ya da beton yatak,
 * traversler, iki ray (çift hatta dört), elektrikli hatlarda katener direkleri ve teller, ray
 * sonunda tampon. Sokak tramvayının rayları asfalta gömülüdür; kendi yolundaki tramvay çimenli
 * yatakta gider. Demiryolunun yol üstü geçidi beton bir tabliyeyle, iki yanındaki karelerde
 * rampa duvarlarıyla çizilir; ray köprüsünün gövdesini köprü katmanı çizer.
 *
 * Harita 32×32'lik parçalara bölünür; ray, arazi ya da yol değişince yalnızca değen parçalar
 * yeniden kurulur. İki ağ vardır: yere yapışık parçalar (gölge almaz düşürmez) ve yükselen
 * yapılar (geçit, duvar, direk; gölge düşürür).
 */
export class TrackLayer {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly glowMat: THREE.ShaderMaterial;
  private readonly flat: (THREE.Mesh | null)[] = [];
  private readonly tall: (THREE.Mesh | null)[] = [];
  /** Havalimanı ışıkları (toplanarak çizilir, gece parlar). */
  private readonly glow: (THREE.Mesh | null)[] = [];
  private readonly cols: number;
  private readonly rows: number;
  private readonly p = [0, 0, 0, 0];

  constructor(
    private readonly world: World,
    shared: SharedUniforms,
    private readonly heights: TrackHeights,
  ) {
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    this.material.onBeforeCompile = (shader) => patchShared(shader, shared);
    this.material.customProgramCacheKey = () => "ada-track";
    this.glowMat = airfieldGlowMaterial(shared);
    this.cols = Math.ceil(world.width / CHUNK);
    this.rows = Math.ceil(world.height / CHUNK);
    for (let i = 0; i < this.cols * this.rows; i++) {
      this.flat.push(null);
      this.tall.push(null);
      this.glow.push(null);
    }
    for (let cz = 0; cz < this.rows; cz++) for (let cx = 0; cx < this.cols; cx++) this.buildChunk(cx, cz);
  }

  updateTileRect(r: Rect): void {
    const c0 = Math.max(0, Math.floor((r.x0 - 1) / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor((r.x1 + 1) / CHUNK));
    const r0 = Math.max(0, Math.floor((r.z0 - 1) / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor((r.z1 + 1) / CHUNK));
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) this.buildChunk(cx, cz);
  }

  dispose(): void {
    for (const m of [...this.flat, ...this.tall, ...this.glow]) m?.geometry.dispose();
    this.material.dispose();
    this.glowMat.dispose();
    this.group.clear();
  }

  private buildChunk(cx: number, cz: number): void {
    const w = this.world;
    const key = cz * this.cols + cx;
    for (const list of [this.flat, this.tall, this.glow]) {
      const old = list[key];
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        list[key] = null;
      }
    }
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const x1 = Math.min(w.width, x0 + CHUNK);
    const z1 = Math.min(w.height, z0 + CHUNK);
    const flat = new ModelBuilder(0);
    const tall = new ModelBuilder(0);
    const glow = new ModelBuilder(0);
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const i = w.idx(x, z);
        if (!w.track[i]) continue;
        if (trackTypeDef(w.track[i])?.family === "air") airfieldTile(flat, glow, w, this.heights, x, z, i);
        else this.buildTile(flat, tall, x, z, i);
      }
    }
    // Hazır havalimanının pist ışıkları, yapının ortası bu parçadaysa.
    for (const b of w.buildings.values()) {
      if (getBuildingDef(b.defId).air?.kind !== "regional") continue;
      const mx = b.x + b.w / 2;
      const mz = b.z + b.d / 2;
      if (mx >= x0 && mx < x1 && mz >= z0 && mz < z1) regionalRunwayLights(glow, b);
    }
    this.flat[key] = this.toMesh(flat, false);
    this.tall[key] = this.toMesh(tall, true);
    this.glow[key] = this.toGlow(glow);
  }

  private toGlow(b: ModelBuilder): THREE.Mesh | null {
    if (!b.vertexCount) return null;
    const g = b.toGeometry();
    g.deleteAttribute("normal");
    const mesh = new THREE.Mesh(g, this.glowMat);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 2;
    this.group.add(mesh);
    return mesh;
  }

  private toMesh(b: ModelBuilder, shadows: boolean): THREE.Mesh | null {
    if (!b.vertexCount) return null;
    const g = b.toGeometry();
    g.deleteAttribute("aFacade");
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  private buildTile(flat: ModelBuilder, tall: ModelBuilder, x: number, z: number, i: number): void {
    const w = this.world;
    const def = trackTypeDef(w.track[i]);
    if (!def) return;
    const street = def.road === "shared" && !!w.road[i];
    const bridge = !!w.trackBridge[i];
    const look: TileLook = { def, street, raised: bridge || !!w.bridge[i] || isViaductTile(w, i), bridge, double: def.tracks === 2 };
    if (bridge) {
      // Tabliyenin üst yüzü (köprü katmanı yanları ve altı çizer; yol köprüsünde bunu yol katmanı yapar).
      const y = (fx: number, fz: number) => this.heights.base(i, fx, fz) + ROAD_LIFT - 0.002;
      face(flat, [x, y(x, z + 1), z + 1], [x + 1, y(x + 1, z + 1), z + 1], [x + 1, y(x + 1, z), z], [x, y(x, z), z], COL.concrete, UP);
    }
    const mask = w.trackMask(0, i);
    const { routes, stubs } = tileRoutes(w, 0, i, mask);
    for (const [a, b] of routes) {
      const c = tileCurve(x, z, a, b);
      this.drawCurve(flat, tall, i, look, c, this.heights.portLift(i, a), this.heights.portLift(i, b), x, z);
    }
    for (const d of stubs) {
      const c = stubCurve(x, z, d);
      const lift = this.heights.portLift(i, d);
      this.drawCurve(flat, tall, i, look, c, lift, lift, x, z);
      this.buffer(flat, i, look, c, lift);
    }
    if (!mask) {
      // Bağlantısı kalmamış tek kare: kısa bir parça ve iki ucunda tampon.
      const c: Curve = { ax: x + 0.22, az: z + 0.5, cx: x + 0.5, cz: z + 0.5, bx: x + 0.78, bz: z + 0.5 };
      this.drawCurve(flat, tall, i, look, c, 0, 0, x, z);
      this.buffer(flat, i, look, c, 0);
      this.buffer(flat, i, look, { ax: c.bx, az: c.bz, cx: c.cx, cz: c.cz, bx: c.ax, bz: c.az }, 0);
    }
  }

  private samples(i: number, c: Curve, liftA: number, liftB: number, extra: number): Sample[] {
    const n = isStraight(c) ? 2 : 8;
    const out: Sample[] = [];
    const p = this.p;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      curveAt(c, t, p);
      out.push({ x: p[0], z: p[1], tx: p[2], tz: p[3], t, y: this.heights.base(i, p[0], p[1]) + liftA + (liftB - liftA) * t + extra });
    }
    return out;
  }

  /** Sağa `o` kadar kaydırılmış nokta (sağ taraf: (−tz, tx)). */
  private at(s: Sample, o: number, y: number): V3 {
    return [s.x - s.tz * o, y, s.z + s.tx * o];
  }

  private drawCurve(flat: ModelBuilder, tall: ModelBuilder, i: number, look: TileLook, c: Curve, liftA: number, liftB: number, x: number, z: number): void {
    const def = look.def;
    const S = this.samples(i, c, liftA, liftB, look.street || look.bridge ? ROAD_LIFT : 0);
    const lifted = liftA > 0.001 || liftB > 0.001;
    const raised = look.raised || lifted;
    const tracks = look.double ? [-RAIL_DIM.spacing / 2, RAIL_DIM.spacing / 2] : [0];
    const H = look.street ? STREET_RAIL : RAIL_DIM.bedHeight;
    const top = RAIL_DIM.bedTop[look.double ? 1 : 0];
    const foot = top + RAIL_DIM.bedFoot;
    const tram = def.family === "tram";
    const hsr = def.key === "highSpeed";

    // Yatak: üst yüz ve iki şev. Sokakta yatak yoktur.
    if (!look.street) {
      const bed = tram ? COL.grass : hsr ? COL.slab : COL.ballast;
      const side = tram ? COL.curb : hsr ? COL.slabSide : COL.ballastSide;
      for (let k = 0; k + 1 < S.length; k++) {
        const a = S[k];
        const b = S[k + 1];
        const footY = (s: Sample, o: number) => (raised ? s.y : this.heights.base(i, s.x - s.tz * o, s.z + s.tx * o) - 0.004);
        const la = this.at(a, -top, a.y + H);
        const ra = this.at(a, top, a.y + H);
        const lb = this.at(b, -top, b.y + H);
        const rb = this.at(b, top, b.y + H);
        face(flat, la, ra, rb, lb, bed, UP);
        const lfa = this.at(a, -foot, footY(a, -foot));
        const lfb = this.at(b, -foot, footY(b, -foot));
        const rfa = this.at(a, foot, footY(a, foot));
        const rfb = this.at(b, foot, footY(b, foot));
        face(flat, lfa, la, lb, lfb, side, [a.tz, 0.6, -a.tx]);
        face(flat, ra, rfa, rfb, rb, side, [-a.tz, 0.6, a.tx]);
      }
      // Traversler (çimenli tramvay yatağında görünmez).
      if (!tram) this.sleepers(flat, i, c, liftA, liftB, tracks, H, hsr ? COL.sleeperDark : COL.sleeper);
    }

    // Sokakta her hattın iki rayı arası açık renk beton şerit: yol üstündeki tramvay hattı uzaktan seçilir.
    if (look.street) {
      const half = RAIL_DIM.gauge / 2 + RAIL_DIM.railWidth * 1.5;
      for (const o of tracks) {
        for (let k = 0; k + 1 < S.length; k++) {
          const a = S[k];
          const b = S[k + 1];
          face(flat, this.at(a, o - half, a.y + STREET_BED), this.at(a, o + half, a.y + STREET_BED), this.at(b, o + half, b.y + STREET_BED), this.at(b, o - half, b.y + STREET_BED), COL.streetBed, UP);
        }
      }
    }

    // Raylar: her hatta iki ray. Sokakta asfalta gömülü (oluk + üst yüz).
    for (const o of tracks) {
      for (const r of [o - RAIL_DIM.gauge / 2, o + RAIL_DIM.gauge / 2]) {
        const hw = RAIL_DIM.railWidth / 2;
        for (let k = 0; k + 1 < S.length; k++) {
          const a = S[k];
          const b = S[k + 1];
          if (look.street) {
            face(flat, this.at(a, r - hw * 2, a.y + STREET_GROOVE), this.at(a, r + hw * 2, a.y + STREET_GROOVE), this.at(b, r + hw * 2, b.y + STREET_GROOVE), this.at(b, r - hw * 2, b.y + STREET_GROOVE), COL.groove, UP);
            face(flat, this.at(a, r - hw, a.y + H), this.at(a, r + hw, a.y + H), this.at(b, r + hw, b.y + H), this.at(b, r - hw, b.y + H), COL.railTop, UP);
            continue;
          }
          const yt = (s: Sample) => s.y + H + RAIL_DIM.railHeight;
          const yb = (s: Sample) => s.y + H;
          face(flat, this.at(a, r - hw, yt(a)), this.at(a, r + hw, yt(a)), this.at(b, r + hw, yt(b)), this.at(b, r - hw, yt(b)), COL.railTop, UP);
          face(flat, this.at(a, r - hw, yb(a)), this.at(a, r - hw, yt(a)), this.at(b, r - hw, yt(b)), this.at(b, r - hw, yb(b)), COL.railSide, [a.tz, 0, -a.tx]);
          face(flat, this.at(a, r + hw, yt(a)), this.at(a, r + hw, yb(a)), this.at(b, r + hw, yb(b)), this.at(b, r + hw, yt(b)), COL.railSide, [-a.tz, 0, a.tx]);
        }
      }
    }

    // Yol üstü geçit: tabliye ve korkuluk; rampa karesinde iki yanda istinat duvarı.
    if (lifted && !look.street) this.raisedStructure(tall, i, S, foot, isViaductTile(this.world, i));

    // Katener: elektrikli hatta teller ve düz geçişlerde direkler.
    if (def.electrified) this.catenary(tall, S, tracks, H, look, isStraight(c), x, z);
  }

  private sleepers(b: ModelBuilder, i: number, c: Curve, liftA: number, liftB: number, tracks: number[], H: number, col: RGB): void {
    const n = Math.max(1, Math.round(curveLength(c) / RAIL_DIM.sleeperStep));
    const p = this.p;
    const half = RAIL_DIM.gauge / 2 + 0.034;
    const hw = 0.012;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      curveAt(c, t, p);
      const y = this.heights.base(i, p[0], p[1]) + liftA + (liftB - liftA) * t + H + 0.002;
      const tx = p[2];
      const tz = p[3];
      for (const o of tracks) {
        const cx = p[0] - tz * o;
        const cz = p[1] + tx * o;
        const corner = (u: number, v: number): V3 => [cx - tz * u + tx * v, y, cz + tx * u + tz * v];
        face(b, corner(-half, -hw), corner(half, -hw), corner(half, hw), corner(-half, hw), col, UP);
      }
    }
  }

  /** Ray sonu tamponu: eğrinin bitişinde, her hatta bir. */
  private buffer(b: ModelBuilder, i: number, look: TileLook, c: Curve, lift: number): void {
    const p = this.p;
    curveAt(c, 1, p);
    const tx = p[2];
    const tz = p[3];
    const H = look.street ? STREET_RAIL : RAIL_DIM.bedHeight;
    const y = this.heights.base(i, p[0], p[1]) + lift + H + (look.street || look.bridge ? ROAD_LIFT : 0);
    const tracks = look.double ? [-RAIL_DIM.spacing / 2, RAIL_DIM.spacing / 2] : [0];
    for (const o of tracks) {
      const cx = p[0] - tz * o - tx * 0.03;
      const cz = p[1] + tx * o - tz * 0.03;
      b.boxYaw(cx, y, cz, RAIL_DIM.gauge + 0.06, 0.05, 0.04, Math.atan2(-tx, -tz), { color: COL.buffer, ao: false });
    }
  }

  /**
   * Geçit karesinde beton tabliye (altı ve yanları) ve korkuluk; rampa karesinde iki yanda arazi
   * ile ray yüksekliği arasında istinat duvarı.
   */
  private raisedStructure(b: ModelBuilder, i: number, S: Sample[], foot: number, deck: boolean): void {
    const edge = foot + 0.035;
    for (let k = 0; k + 1 < S.length; k++) {
      const a = S[k];
      const c = S[k + 1];
      for (const side of [-1, 1]) {
        const o = edge * side;
        const out: V3 = [-a.tz * side, 0, a.tx * side];
        // Tabliye kenarı ile yatak tabanı arasındaki kapak.
        face(b, this.at(a, foot * side, a.y), this.at(a, o, a.y), this.at(c, o, c.y), this.at(c, foot * side, c.y), COL.concrete, UP);
        if (deck) {
          const lo = (s: Sample) => s.y - 0.08;
          face(b, this.at(a, o, lo(a)), this.at(a, o, a.y + 0.06), this.at(c, o, c.y + 0.06), this.at(c, o, lo(c)), COL.concreteDark, out);
          face(b, this.at(a, o - side * 0.02, a.y + 0.06), this.at(a, o, a.y + 0.06), this.at(c, o, c.y + 0.06), this.at(c, o - side * 0.02, c.y + 0.06), COL.concrete, UP);
          face(b, this.at(a, o - side * 0.02, a.y), this.at(a, o - side * 0.02, a.y + 0.06), this.at(c, o - side * 0.02, c.y + 0.06), this.at(c, o - side * 0.02, c.y), COL.concrete, [-out[0], 0, -out[2]]);
        } else {
          const g = (s: Sample) => this.heights.base(i, s.x - s.tz * o, s.z + s.tx * o) - 0.02;
          face(b, this.at(a, o, g(a)), this.at(a, o, a.y), this.at(c, o, c.y), this.at(c, o, g(c)), COL.concreteDark, out);
        }
      }
      if (deck) face(b, this.at(a, -edge, a.y - 0.08), this.at(a, edge, a.y - 0.08), this.at(c, edge, c.y - 0.08), this.at(c, -edge, c.y - 0.08), COL.concreteDark, DOWN);
    }
  }

  /** Katener: her hattın üstünde tel; düz geçişte karenin ortasında, iki karede bir direk ve kol. */
  private catenary(b: ModelBuilder, S: Sample[], tracks: number[], H: number, look: TileLook, straight: boolean, x: number, z: number): void {
    const wireY = (s: Sample) => s.y + H + RAIL_DIM.railHeight + RAIL_DIM.wireHeight;
    for (const o of tracks) {
      for (let k = 0; k + 1 < S.length; k++) {
        const a = S[k];
        const c = S[k + 1];
        b.beam(this.at(a, o, wireY(a)), this.at(c, o, wireY(c)), 0.007, COL.wire);
      }
    }
    if (!straight) return;
    const mid = S[Math.floor(S.length / 2)];
    const along = Math.abs(mid.tx) >= Math.abs(mid.tz) ? x : z;
    if (along % 2 !== 0) return;
    const side = (x + z) % 4 < 2 ? -1 : 1;
    const off = look.street ? 0.43 * side : (RAIL_DIM.bedTop[look.double ? 1 : 0] + RAIL_DIM.bedFoot + 0.02) * side;
    const base = this.at(mid, off, mid.y - 0.01);
    const topY = wireY(mid) + 0.05;
    b.beam(base, [base[0], topY, base[2]], 0.024, COL.pole);
    const far = tracks[side < 0 ? tracks.length - 1 : 0];
    b.beam([base[0], topY - 0.02, base[2]], this.at(mid, far + 0.04 * Math.sign(far - off || 1), topY - 0.02), 0.012, COL.pole);
  }
}
