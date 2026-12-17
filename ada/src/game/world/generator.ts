import { clamp, smoothstep } from "../core/math";
import { Noise2D } from "../core/noise";
import { hash2, Rng } from "../core/rng";
import { ISLAND_NAMES, START_ISLAND_NAMES } from "./names";
import { Biome, BIOME_TREES, pickWeighted, Terrain, TreeKind, type BiomeId, type TerrainId } from "./terrain";
import { MAX_HEIGHT, MIN_HEIGHT, World, type Region } from "./world";

export type MapSizeId = "small" | "medium" | "large";

export const MAP_SIZES: Record<MapSizeId, { tiles: number; islands: number; label: string }> = {
  small: { tiles: 128, islands: 5, label: "Küçük" },
  medium: { tiles: 160, islands: 7, label: "Orta" },
  large: { tiles: 208, islands: 10, label: "Büyük" },
};

interface IslandSeed {
  cx: number;
  cz: number;
  r: number;
  aspect: number;
  angle: number;
  biome: BiomeId;
  hilliness: number;
  mountain: number;
  cliffiness: number;
  ox: number;
  oz: number;
  lake: { x: number; z: number; r: number; depth: number } | null;
  isStart: boolean;
}

interface Noises {
  warp: Noise2D;
  hill: Noise2D;
  detail: Noise2D;
  cliff: Noise2D;
  tree: Noise2D;
  kind: Noise2D;
  patch: Noise2D;
}

/** Bir ada için biyoma uygun karakter (tepe, dağ, yalıyar, göl) üretir. */
function makeIsland(rng: Rng, cx: number, cz: number, r: number, biome: BiomeId, isStart: boolean): IslandSeed {
  let hilliness = 0.45;
  let mountain = 0;
  let cliffiness = 0.35;
  let lakeChance = 0.2;
  switch (biome) {
    case Biome.Temperate:
      hilliness = rng.range(0.35, 0.6);
      mountain = rng.chance(0.3) ? rng.range(0.15, 0.35) : 0;
      cliffiness = rng.range(0.25, 0.5);
      lakeChance = 0.35;
      break;
    case Biome.Tropical:
      hilliness = rng.range(0.2, 0.45);
      mountain = rng.chance(0.45) ? rng.range(0.25, 0.5) : 0;
      cliffiness = rng.range(0.04, 0.22);
      lakeChance = 0.25;
      break;
    case Biome.Highland:
      hilliness = rng.range(0.6, 0.9);
      mountain = rng.range(0.45, 0.8);
      cliffiness = rng.range(0.55, 0.85);
      lakeChance = 0.25;
      break;
    case Biome.Dry:
      hilliness = rng.range(0.35, 0.6);
      mountain = rng.chance(0.35) ? rng.range(0.15, 0.35) : 0;
      cliffiness = rng.range(0.35, 0.65);
      lakeChance = 0.1;
      break;
  }
  if (isStart) {
    hilliness = 0.3;
    mountain = 0.12;
    cliffiness = 0.28;
    lakeChance = 0.55;
  }
  const aspect = isStart ? rng.range(1.0, 1.25) : rng.range(1.0, 1.55);
  const angle = rng.range(0, Math.PI);
  let lake: IslandSeed["lake"] = null;
  if (r > 10 && rng.chance(lakeChance)) {
    const a = rng.range(0, Math.PI * 2);
    const dist = r * (isStart ? rng.range(0.42, 0.55) : rng.range(0.15, 0.45));
    lake = {
      x: cx + Math.cos(a) * dist,
      z: cz + Math.sin(a) * dist,
      r: rng.range(2.8, 4.4),
      depth: rng.range(2.8, 3.8),
    };
  }
  return {
    cx,
    cz,
    r,
    aspect,
    angle,
    biome,
    hilliness,
    mountain,
    cliffiness,
    ox: rng.range(-500, 500),
    oz: rng.range(-500, 500),
    lake,
    isStart,
  };
}

function placeIslands(rng: Rng, size: number, count: number): IslandSeed[] {
  const islands: IslandSeed[] = [];
  const center = size / 2;
  const startR = size * 0.108;
  islands.push(
    makeIsland(
      rng,
      center + rng.range(-size * 0.05, size * 0.05),
      center + rng.range(-size * 0.05, size * 0.05),
      startR,
      Biome.Temperate,
      true,
    ),
  );
  const biomes = rng.shuffle([
    Biome.Tropical,
    Biome.Highland,
    Biome.Dry,
    Biome.Temperate,
    Biome.Tropical,
    Biome.Dry,
    Biome.Highland,
    Biome.Temperate,
    Biome.Tropical,
    Biome.Highland,
    Biome.Dry,
    Biome.Temperate,
  ] as BiomeId[]);
  // Çeşitlilik: ilk üç komşu ada farklı biyomlardan gelsin.
  const order: BiomeId[] = [Biome.Tropical, Biome.Highland, Biome.Dry, ...biomes];
  for (let tries = 0; islands.length < count && tries < 4000; tries++) {
    const r = rng.range(size * 0.05, size * 0.088);
    const reach = r * 1.45;
    const margin = reach + 9;
    const cx = rng.range(margin, size - margin);
    const cz = rng.range(margin, size - margin);
    let ok = true;
    for (const o of islands) {
      const d = Math.hypot(cx - o.cx, cz - o.cz);
      if (d < reach + o.r * Math.max(1.2, o.aspect * 1.1) + 8) {
        ok = false;
        break;
      }
    }
    if (ok) islands.push(makeIsland(rng, cx, cz, r, order[islands.length - 1] ?? Biome.Temperate, false));
  }
  return islands;
}

/** Bir noktanın hangi adaya ait olduğunu ve kıyıya göre iç/dış konumunu (m) verir. */
function islandField(px: number, pz: number, islands: IslandSeed[], n: Noises): { m: number; k: number } {
  const wx = px + n.warp.fbm(px * 0.035, pz * 0.035, 3) * 5.5;
  const wz = pz + n.warp.fbm(px * 0.035 + 31.7, pz * 0.035 - 12.3, 3) * 5.5;
  let best = -Infinity;
  let bestK = 0;
  for (let k = 0; k < islands.length; k++) {
    const isl = islands[k];
    const dx = wx - isl.cx;
    const dz = wz - isl.cz;
    const ca = Math.cos(isl.angle);
    const sa = Math.sin(isl.angle);
    const lx = (dx * ca + dz * sa) / isl.aspect;
    const lz = -dx * sa + dz * ca;
    let d = Math.sqrt(lx * lx + lz * lz) / isl.r;
    d *= 1 + 0.24 * n.warp.fbm(px * 0.085 + isl.ox, pz * 0.085 + isl.oz, 3);
    const m = 1 - d;
    if (m > best) {
      best = m;
      bestK = k;
    }
  }
  return { m: best, k: bestK };
}

function heightFromField(px: number, pz: number, m: number, isl: IslandSeed, n: Noises): number {
  if (m <= 0) {
    const t = -m;
    return -0.35 - 6.0 * (1 - Math.exp(-t * 3.2)) + n.detail.noise(px * 0.1, pz * 0.1) * 0.25;
  }
  const cliffN =
    smoothstep(0.2, 0.62, n.cliff.fbm(px * 0.045 + isl.ox, pz * 0.045 + isl.oz, 2) * 0.5 + 0.5) * isl.cliffiness * 1.4;
  const cliff = clamp(cliffN, 0, 1);
  const gentle = smoothstep(0, 0.42, m) * 1.05;
  const steep = smoothstep(0, 0.075, m) * 1.8;
  let h = 0.12 + gentle * (1 - cliff) + steep * cliff;
  const hill = n.hill.fbm(px * 0.075 + isl.ox, pz * 0.075 + isl.oz, 4) * 0.5 + 0.5;
  h += hill * hill * isl.hilliness * 3.4 * smoothstep(0.12, 0.65, m);
  if (isl.mountain > 0) {
    h += n.hill.ridged(px * 0.05 + isl.oz, pz * 0.05 + isl.ox, 4) * isl.mountain * smoothstep(0.3, 0.95, m) * 7.5;
  }
  h += n.detail.noise(px * 0.32, pz * 0.32) * 0.05;
  if (isl.lake) {
    const d2 = (px - isl.lake.x) ** 2 + (pz - isl.lake.z) ** 2;
    h -= isl.lake.depth * Math.exp(-d2 / (isl.lake.r * isl.lake.r));
  }
  return h;
}

/** Bağlı kara parçaları (4 komşuluk). */
function landComponents(world: World): { comp: Int32Array; sizes: number[] } {
  const W = world.width;
  const H = world.height;
  const comp = new Int32Array(W * H).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (comp[start] !== -1) continue;
    const sx = start % W;
    const sz = (start / W) | 0;
    if (world.tileAvg(sx, sz) <= 0) continue;
    const id = sizes.length;
    let count = 0;
    comp[start] = id;
    stack.push(start);
    while (stack.length) {
      const cur = stack.pop()!;
      count++;
      const x = cur % W;
      const z = (cur / W) | 0;
      const nb = [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ];
      for (const [nx, nz] of nb) {
        if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const ni = nz * W + nx;
        if (comp[ni] !== -1 || world.tileAvg(nx, nz) <= 0) continue;
        comp[ni] = id;
        stack.push(ni);
      }
    }
    sizes.push(count);
  }
  return { comp, sizes };
}

/** Basit ikili yığın (Dijkstra için). */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    const k = this.keys;
    const v = this.vals;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.keys;
    const v = this.vals;
    const top: [number, number] = [k[0], v[0]];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length) {
      k[0] = lastK;
      v[0] = lastV;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Her kareyi en yakın adanın bölgesine bağlar (deniz dahil). */
function assignRegions(world: World, comp: Int32Array, compToRegion: Map<number, number>): void {
  const W = world.width;
  const H = world.height;
  // Float64: yığındaki uzaklıklarla birebir karşılaştırılır (Float32 yuvarlaması düğümleri "eski" sanıp atlatıyordu).
  const dist = new Float64Array(W * H).fill(Infinity);
  const heap = new MinHeap();
  for (let i = 0; i < W * H; i++) {
    const r = compToRegion.get(comp[i]);
    if (r !== undefined) {
      dist[i] = 0;
      world.region[i] = r;
      heap.push(0, i);
    }
  }
  const SQ2 = Math.SQRT2;
  while (heap.size) {
    const [d, cur] = heap.pop();
    if (d > dist[cur]) continue;
    const x = cur % W;
    const z = (cur / W) | 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const ni = nz * W + nx;
        const nd = d + (dx && dz ? SQ2 : 1);
        if (nd < dist[ni]) {
          dist[ni] = nd;
          world.region[ni] = world.region[cur];
          heap.push(nd, ni);
        }
      }
    }
  }
}

/** Sudan uzaklık (karesel, 4 komşuluk, en fazla `cap`). */
export function waterDistance(world: World, cap = 8): Uint8Array {
  const W = world.width;
  const H = world.height;
  const out = new Uint8Array(W * H).fill(cap);
  const queue: number[] = [];
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      if (world.isWater(x, z)) {
        out[z * W + x] = 0;
        queue.push(z * W + x);
      }
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi];
    const x = cur % W;
    const z = (cur / W) | 0;
    const d = out[cur] + 1;
    if (d >= cap) continue;
    const nb = [cur - 1, cur + 1, cur - W, cur + W];
    const ok = [x > 0, x < W - 1, z > 0, z < H - 1];
    for (let k = 0; k < 4; k++) {
      if (!ok[k]) continue;
      const ni = nb[k];
      if (out[ni] > d) {
        out[ni] = d;
        queue.push(ni);
      }
    }
  }
  return out;
}

/** Bir kara karesine biyoma ve konuma uygun zemin türü verir. */
export function naturalTerrain(
  world: World,
  x: number,
  z: number,
  biome: BiomeId,
  coastDist: number,
  patch: number,
): TerrainId {
  const avg = world.tileAvg(x, z);
  if (avg < 0) return Terrain.Seabed;
  const slope = world.tileSlope(x, z);
  if (slope > 1.05) return Terrain.Rock;
  const rockLine = biome === Biome.Highland ? 5.2 : 6.6;
  if (avg > rockLine + patch * 0.8) return Terrain.Rock;
  const sandWidth = biome === Biome.Tropical ? 3 : biome === Biome.Highland ? 1 : 2;
  const sandHeight = biome === Biome.Tropical ? 0.85 : 0.55;
  if (coastDist <= sandWidth && avg < sandHeight && slope < 0.6) return Terrain.Sand;
  switch (biome) {
    case Biome.Temperate:
      return patch > 0.3 ? Terrain.Meadow : patch < -0.62 ? Terrain.Soil : Terrain.Grass;
    case Biome.Tropical:
      return patch > 0.34 ? Terrain.Meadow : Terrain.Grass;
    case Biome.Highland:
      if (patch > 0.42 && slope > 0.35) return Terrain.Rock;
      return patch > 0.12 ? Terrain.Meadow : Terrain.Grass;
    case Biome.Dry:
      return patch > 0.12 ? Terrain.DryGrass : patch > -0.4 ? Terrain.Grass : Terrain.Soil;
  }
  return Terrain.Grass;
}

/** Bir kareye ağaç türü seçer (gürültüyle kümelenmiş korular). */
export function naturalTreeKind(biome: BiomeId, terrain: TerrainId, kindNoise: number, jitter: number): number {
  if (terrain === Terrain.Sand) return TreeKind.Palm;
  if (terrain === Terrain.Rock) return TreeKind.Pine;
  return pickWeighted(BIOME_TREES[biome], clamp(kindNoise * 0.72 + jitter * 0.28, 0, 0.9999));
}

function populate(world: World, islands: IslandSeed[], n: Noises, startCenter: { x: number; z: number; r: number }) {
  const W = world.width;
  const H = world.height;
  const coast = waterDistance(world, 8);
  const seed = world.seed;
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x;
      const region = world.regions[world.region[i]];
      const biome = region ? region.biome : islands[0].biome;
      const patch = n.patch.fbm(x * 0.08, z * 0.08, 3);
      const t = naturalTerrain(world, x, z, biome, coast[i], patch);
      world.terrain[i] = t;
      if (t === Terrain.Seabed) continue;
      const slope = world.tileSlope(x, z);
      const jitter = hash2(x, z, seed ^ 0x51ed27);
      const kindNoise = n.kind.noise(x * 0.09, z * 0.09) * 0.5 + 0.5;
      let dens = n.tree.fbm(x * 0.055 + 13.1, z * 0.055 - 7.7, 4) * 0.5 + 0.5;
      dens += biome === Biome.Highland ? 0.06 : biome === Biome.Dry ? -0.06 : biome === Biome.Tropical ? 0.02 : 0;
      const ds = Math.hypot(x + 0.5 - startCenter.x, z + 0.5 - startCenter.z) / startCenter.r;
      if (ds < 0.55) dens -= 0.28 * (1 - ds / 0.55);
      let count = 0;
      if (t === Terrain.Grass || t === Terrain.Meadow || t === Terrain.DryGrass || t === Terrain.Soil) {
        if (slope < 1.3) {
          if (dens > 0.66) count = 3;
          else if (dens > 0.58) count = 2;
          else if (dens > 0.51) count = jitter < 0.65 ? 1 : 0;
          else count = jitter < 0.035 ? 1 : 0;
        }
      } else if (t === Terrain.Rock && slope < 1.7 && dens > 0.6 && biome !== Biome.Tropical) {
        count = jitter < 0.55 ? 1 : 0;
      } else if (t === Terrain.Sand && biome === Biome.Tropical && coast[i] >= 1 && jitter < 0.14) {
        count = 1;
      }
      if (count > 0) {
        world.treeCount[i] = count;
        world.treeKind[i] = naturalTreeKind(biome, t, kindNoise, jitter);
        if (count >= 2 && t !== Terrain.Rock) world.terrain[i] = Terrain.Forest;
      }
    }
  }
}

function unlockCostFor(area: number, distance: number): number {
  const raw = 60_000 + area * 260 + distance * 900;
  return Math.round(raw / 5_000) * 5_000;
}

export interface GeneratedWorld {
  world: World;
  attempts: number;
}

/** Başlangıç adasında kaç karenin yapıya uygun olduğunu sayar. */
export function buildableTiles(world: World, regionId: number): number {
  let n = 0;
  for (let z = 0; z < world.height; z++) {
    for (let x = 0; x < world.width; x++) {
      if (world.region[world.idx(x, z)] !== regionId) continue;
      if (world.tileMin(x, z) >= 0.2 && world.tileSlope(x, z) <= 0.6) n++;
    }
  }
  return n;
}

function generateOnce(seed: number, sizeId: MapSizeId): World {
  const { tiles, islands: islandCount } = MAP_SIZES[sizeId];
  const rng = new Rng(seed);
  const n: Noises = {
    warp: new Noise2D(seed ^ 0xa511e9b3),
    hill: new Noise2D(seed ^ 0x63d83595),
    detail: new Noise2D(seed ^ 0x1b873593),
    cliff: new Noise2D(seed ^ 0x5bd1e995),
    tree: new Noise2D(seed ^ 0x27d4eb2f),
    kind: new Noise2D(seed ^ 0x165667b1),
    patch: new Noise2D(seed ^ 0x3c6ef372),
  };
  const islands = placeIslands(rng, tiles, islandCount);
  const world = new World(tiles, tiles, seed);
  const vw = world.vw;

  // 1) Köşe yükseklikleri
  for (let j = 0; j <= tiles; j++) {
    for (let i = 0; i <= tiles; i++) {
      const { m, k } = islandField(i, j, islands, n);
      let h = heightFromField(i, j, m, islands[k], n);
      const edge = Math.min(i, j, tiles - i, tiles - j);
      if (edge < 7) h = Math.min(h, -0.6 - (7 - edge) * 0.55);
      world.heights[j * vw + i] = clamp(h, MIN_HEIGHT, MAX_HEIGHT);
    }
  }

  // 2) Kara parçaları → adalar → bölgeler
  const { comp, sizes } = landComponents(world);
  const startTileX = Math.floor(islands[0].cx);
  const startTileZ = Math.floor(islands[0].cz);
  let startComp = comp[world.idx(startTileX, startTileZ)];
  if (startComp < 0) {
    // Başlangıç merkezi suya denk geldiyse en büyük parçayı seç.
    let best = -1;
    for (let c = 0; c < sizes.length; c++) if (best < 0 || sizes[c] > sizes[best]) best = c;
    startComp = best;
  }
  const majorComps: number[] = [];
  for (let c = 0; c < sizes.length; c++) if (sizes[c] >= 24 || c === startComp) majorComps.push(c);

  // Ağırlık merkezleri ve baskın biyom
  const sums = new Map<number, { x: number; z: number; n: number; votes: number[] }>();
  for (const c of majorComps) sums.set(c, { x: 0, z: 0, n: 0, votes: [0, 0, 0, 0] });
  for (let z = 0; z < tiles; z++) {
    for (let x = 0; x < tiles; x++) {
      const c = comp[z * tiles + x];
      const s = sums.get(c);
      if (!s) continue;
      s.x += x + 0.5;
      s.z += z + 0.5;
      s.n++;
      const { k } = islandField(x + 0.5, z + 0.5, islands, n);
      s.votes[islands[k].biome]++;
    }
  }
  const startSum = sums.get(startComp)!;
  const sx = startSum.x / startSum.n;
  const sz = startSum.z / startSum.n;
  majorComps.sort((a, b) => {
    if (a === startComp) return -1;
    if (b === startComp) return 1;
    const sa = sums.get(a)!;
    const sb = sums.get(b)!;
    return Math.hypot(sa.x / sa.n - sx, sa.z / sa.n - sz) - Math.hypot(sb.x / sb.n - sx, sb.z / sb.n - sz);
  });
  const names = rng.shuffle([...ISLAND_NAMES]);
  const startName = rng.pick(START_ISLAND_NAMES);
  const compToRegion = new Map<number, number>();
  majorComps.forEach((c, idx) => {
    const s = sums.get(c)!;
    const cx = s.x / s.n;
    const cz = s.z / s.n;
    let biome: BiomeId = Biome.Temperate;
    let bestVotes = -1;
    s.votes.forEach((v, b) => {
      if (v > bestVotes) {
        bestVotes = v;
        biome = b as BiomeId;
      }
    });
    const isStart = c === startComp;
    if (isStart) biome = Biome.Temperate;
    const region: Region = {
      id: idx,
      name: `${isStart ? startName : names[(idx - 1) % names.length]} Adası`,
      biome,
      unlocked: isStart,
      unlockCost: isStart ? 0 : unlockCostFor(s.n, Math.hypot(cx - sx, cz - sz)),
      cx,
      cz,
      isStart,
    };
    world.regions.push(region);
    compToRegion.set(c, idx);
  });
  assignRegions(world, comp, compToRegion);

  // 3) Zemin türleri ve ağaçlar
  const startRegion = world.regions[0];
  populate(world, islands, n, { x: startRegion.cx, z: startRegion.cz, r: islands[0].r });
  return world;
}

/**
 * Tohumdan bir takımada üretir. Başlangıç adasında yeterli yapı alanı yoksa tohumu
 * deterministik biçimde kaydırarak yeniden dener (aynı tohum → aynı sonuç).
 */
export function generateWorld(seed: number, sizeId: MapSizeId = "medium"): GeneratedWorld {
  const tiles = MAP_SIZES[sizeId].tiles;
  const minBuildable = Math.round(tiles * tiles * 0.012);
  let best: World | null = null;
  let bestScore = -1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const world = generateOnce((seed + attempt * 7919) >>> 0, sizeId);
    const score = buildableTiles(world, 0);
    if (world.regions.length >= 2 && score >= minBuildable) {
      world.seed = seed;
      return { world, attempts: attempt + 1 };
    }
    if (score > bestScore) {
      best = world;
      bestScore = score;
    }
  }
  best!.seed = seed;
  return { world: best!, attempts: 8 };
}
