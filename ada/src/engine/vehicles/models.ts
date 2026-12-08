import * as THREE from "three";
import { ModelBuilder } from "../buildings/kit";
import { lin, type RGB } from "../palette";
import { VEHICLE_LENGTH, type VehicleKind } from "./fleet";

/**
 * Araç modelleri: hepsi kodla, kutu ve dörtgenlerden kurulur (dosya yok). Yerel koordinat:
 * taban ortası orijinde, ön +z. Köşe başına parça kodu (`aFacade.z`) gölgelendiriciye hangi
 * yüzün boyanacağını (gövde rengi), yanacağını (far, stop, tepe lambası) ya da yolcu
 * doluluğunu göstereceğini söyler.
 */
export const PART = {
  /** Köşe rengi olduğu gibi. */
  Fixed: 0,
  /** Köşe rengi × araç rengi (gövde boyası; otobüs ve feribotta hat rengi). */
  Paint: 1,
  /** Far ve tabela: gece yanar. */
  Head: 2,
  /** Stop lambası ve iskele (sol) seyir feneri: kırmızı. */
  Tail: 3,
  /** Cam. */
  Glass: 4,
  /** Yolcu penceresi: önden arkaya doluluk kadarı dolu (u: 0 ön, 1 arka). */
  Load: 5,
  /** Tepe lambası (polis, ambulans, itfaiye): sabit ve sönük yanar (acil durum simüle edilmiyor). */
  Beacon: 6,
  /** Sancak (sağ) seyir feneri: yeşil. */
  NavGreen: 7,
  /** Uçak yolcu penceresi: `Load` gibi, sık ve küçük pencereli. */
  Cabin: 8,
  /** Uçağın iniş ve taksi ışıkları: yalnızca uçak hareket ederken yanar (aExtra.z). */
  AirLamp: 9,
  /** Uçağın kırmızı (iskele, çakar) ve yeşil (sancak) fenerleri: uçak çalışırken yanar (aExtra.y). */
  AirRed: 10,
  AirGreen: 11,
} as const;

type V3 = [number, number, number];

const WHITE: RGB = [1, 1, 1];
const TIRE = lin("#1d1f22");
const UNDER = lin("#121315");
const SHADOW = lin("#1a1c1f");
const GLASS = lin("#26323d");
const HEAD = lin("#fff4d6");
const TAIL = lin("#e0362c");

/** Kutunun ön/arka yüzüne bir ışık ya da cam dörtgeni (yüzeyin hemen önünde). */
export function faceQuad(b: ModelBuilder, z: number, front: boolean, x0: number, x1: number, y0: number, y1: number, col: RGB, part: number): void {
  const e = front ? 0.0012 : -0.0012;
  const zz = z + e;
  if (front) b.quad([x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz], col, part);
  else b.quad([x1, y0, zz], [x0, y0, zz], [x0, y1, zz], [x1, y1, zz], col, part);
}

/**
 * Yan yüze (x = ±) şerit: pencere ya da boya. `u` önden arkaya 0–1 (doluluk için): `front`
 * şeridin ön ucu, `len` boyu.
 */
export function sideStrip(b: ModelBuilder, x: number, z0: number, z1: number, y0: number, y1: number, col: RGB, part: number, len: number, front: number): void {
  const e = x < 0 ? -0.0012 : 0.0012;
  const xx = x + e;
  const u0 = (front - z1) / len;
  const u1 = (front - z0) / len;
  if (x < 0) {
    // −x yüzü (dışarıdan bakınca saat yönünün tersine): z0 → z1.
    b.quad([xx, y0, z0], [xx, y0, z1], [xx, y1, z1], [xx, y1, z0], col, part, [
      [u1, 0],
      [u0, 0],
      [u0, 1],
      [u1, 1],
    ]);
  } else {
    b.quad([xx, y0, z1], [xx, y0, z0], [xx, y1, z0], [xx, y1, z1], col, part, [
      [u0, 0],
      [u1, 0],
      [u1, 1],
      [u0, 1],
    ]);
  }
}

function wheels(b: ModelBuilder, half: number, axles: number[], r: number, t: number): void {
  for (const z of axles) {
    for (const s of [-1, 1]) b.box(s * (half - t / 2 + 0.004), 0, z, t, r * 2, r * 2.2, { color: TIRE, ao: false });
  }
}

/** Gövde altı gölgesi: aracı yola oturtur (araçlar gölge haritasına yazılmaz). */
export function footprint(b: ModelBuilder, w: number, l: number): void {
  b.flat(0, 0.003, 0, w * 1.08, l * 1.02, SHADOW);
}

function lights(b: ModelBuilder, half: number, len: number, y0: number, y1: number, inset = 0.012): void {
  const f = len / 2;
  const lw = Math.min(0.03, half * 0.45);
  for (const s of [-1, 1]) {
    const xa = s * (half - inset);
    const xb = s * (half - inset - lw);
    faceQuad(b, f, true, Math.min(xa, xb), Math.max(xa, xb), y0, y1, HEAD, PART.Head);
    faceQuad(b, -f, false, Math.min(xa, xb), Math.max(xa, xb), y0, y1, TAIL, PART.Tail);
  }
}

/** Binek otomobil (taksi ve polis bu gövdeyi kullanır). */
function car(b: ModelBuilder, extra: "none" | "taxi" | "police"): void {
  const L = VEHICLE_LENGTH.car;
  const W = 0.105;
  const h = W / 2;
  footprint(b, W, L);
  wheels(b, h, [L * 0.3, -L * 0.3], 0.018, 0.02);
  b.box(0, 0.012, 0, W, 0.008, L * 0.96, { color: UNDER, ao: false, skip: ["top"] });
  // Alt gövde (boya), kaput ve bagaj üstü biraz koyu.
  b.box(0, 0.02, 0, W, 0.032, L, { color: WHITE, top: [0.88, 0.88, 0.88], style: PART.Paint, topStyle: PART.Paint, ao: false });
  // Kabin: yanlar cam, tavan boya.
  const cz = -0.012;
  const cl = L * 0.52;
  b.box(0, 0.052, cz, W * 0.88, 0.034, cl, { color: GLASS, top: WHITE, style: PART.Glass, topStyle: PART.Paint, ao: false });
  // Ön ve arka cam eğimi: kabinle gövde arasında üçgen yüzler yerine ince eğik dörtgen.
  const fz = cz + cl / 2;
  const bz = cz - cl / 2;
  const hw = (W * 0.88) / 2;
  b.quad([-hw, 0.052, fz + 0.028], [hw, 0.052, fz + 0.028], [hw, 0.086, fz], [-hw, 0.086, fz], GLASS, PART.Glass);
  b.quad([hw, 0.052, bz - 0.022], [-hw, 0.052, bz - 0.022], [-hw, 0.086, bz], [hw, 0.086, bz], GLASS, PART.Glass);
  lights(b, h, L, 0.03, 0.043);
  if (extra === "taxi") {
    b.box(0, 0.086, cz, 0.042, 0.014, 0.022, { color: lin("#fff6c8"), style: PART.Head, topStyle: PART.Head, ao: false });
  } else if (extra === "police") {
    // Yan şerit (lacivert) ve tepe lambası.
    for (const s of [-1, 1]) sideStrip(b, s * h, -L / 2 + 0.01, L / 2 - 0.01, 0.028, 0.04, lin("#1d3f8f"), PART.Fixed, L, L / 2);
    b.box(-0.016, 0.086, cz, 0.03, 0.012, 0.018, { color: lin("#5b8cff"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
    b.box(0.016, 0.086, cz, 0.03, 0.012, 0.018, { color: lin("#ff5b5b"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
  }
}

/** Kamyonet ve ambulans gövdesi. */
function van(b: ModelBuilder, kind: "van" | "ambulance"): void {
  const L = VEHICLE_LENGTH[kind];
  const W = 0.11;
  const h = W / 2;
  footprint(b, W, L);
  wheels(b, h, [L * 0.32, -L * 0.3], 0.019, 0.02);
  const body: RGB = kind === "van" ? WHITE : lin("#f4f4f0");
  const part = kind === "van" ? PART.Paint : PART.Fixed;
  b.box(0, 0.014, 0, W, 0.008, L * 0.96, { color: UNDER, ao: false, skip: ["top"] });
  // Burun (motor) ve yük bölümü.
  b.box(0, 0.02, L / 2 - 0.035, W, 0.04, 0.07, { color: body, style: part, topStyle: part, ao: false });
  b.box(0, 0.02, -0.035, W, 0.1, L - 0.07, { color: body, top: body, style: part, topStyle: part, ao: false });
  // Ön cam ve kabin yan camları.
  const fz = L / 2 - 0.07;
  b.quad([-h + 0.006, 0.062, fz + 0.03], [h - 0.006, 0.062, fz + 0.03], [h - 0.006, 0.112, fz + 0.001], [-h + 0.006, 0.112, fz + 0.001], GLASS, PART.Glass);
  for (const s of [-1, 1]) sideStrip(b, s * h, fz - 0.05, fz - 0.004, 0.066, 0.104, GLASS, PART.Glass, L, L / 2);
  lights(b, h, L, 0.034, 0.048);
  if (kind === "ambulance") {
    for (const s of [-1, 1]) sideStrip(b, s * h, -L / 2 + 0.01, L / 2 - 0.08, 0.05, 0.064, lin("#d8322c"), PART.Fixed, L, L / 2);
    b.box(0, 0.12, fz - 0.02, 0.07, 0.012, 0.018, { color: lin("#5b8cff"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
  }
}

/** Kamyon, itfaiye ve çöp kamyonu: önde kabin, arkada yük. */
function truck(b: ModelBuilder, kind: "truck" | "fire" | "waste"): void {
  const L = VEHICLE_LENGTH[kind];
  const W = kind === "fire" ? 0.122 : 0.118;
  const h = W / 2;
  footprint(b, W, L);
  wheels(b, h, [L * 0.36, -L * 0.18, -L * 0.34], 0.022, 0.022);
  b.box(0, 0.016, 0, W * 0.9, 0.012, L * 0.96, { color: UNDER, ao: false });
  const cabL = 0.12;
  const cabZ = L / 2 - cabL / 2;
  const cab: RGB = kind === "truck" ? WHITE : kind === "fire" ? lin("#c9302a") : lin("#f1f1ec");
  const cabPart = kind === "truck" ? PART.Paint : PART.Fixed;
  b.box(0, 0.028, cabZ, W, 0.1, cabL, { color: cab, top: cab, style: cabPart, topStyle: cabPart, ao: false });
  // Ön cam ve yan camlar.
  faceQuad(b, L / 2, true, -h + 0.008, h - 0.008, 0.08, 0.118, GLASS, PART.Glass);
  for (const s of [-1, 1]) sideStrip(b, s * h, cabZ - 0.01, cabZ + cabL / 2 - 0.012, 0.08, 0.116, GLASS, PART.Glass, L, L / 2);
  lights(b, h, L, 0.04, 0.054, 0.01);
  const bodyL = L - cabL - 0.012;
  const bodyZ = -L / 2 + bodyL / 2;
  if (kind === "truck") {
    b.box(0, 0.028, bodyZ, W, 0.135, bodyL, { color: lin("#e7e5df"), top: lin("#d9d6ce"), ao: false });
    for (const s of [-1, 1]) sideStrip(b, s * h, bodyZ - bodyL / 2 + 0.01, bodyZ + bodyL / 2 - 0.01, 0.05, 0.062, lin("#8f949b"), PART.Fixed, L, L / 2);
  } else if (kind === "fire") {
    b.box(0, 0.028, bodyZ, W, 0.105, bodyL, { color: lin("#c9302a"), top: lin("#b02a25"), ao: false });
    for (const s of [-1, 1]) sideStrip(b, s * h, bodyZ - bodyL / 2 + 0.006, bodyZ + bodyL / 2 - 0.006, 0.07, 0.08, lin("#f3f0e8"), PART.Fixed, L, L / 2);
    // Merdiven: iki ray ve basamaklar.
    for (const s of [-1, 1]) b.box(s * 0.03, 0.135, bodyZ + 0.02, 0.008, 0.008, bodyL + 0.06, { color: lin("#c7ccd2"), ao: false });
    for (let i = 0; i < 8; i++) b.box(0, 0.135, bodyZ - bodyL / 2 + 0.02 + (i * (bodyL + 0.02)) / 8, 0.06, 0.006, 0.006, { color: lin("#c7ccd2"), ao: false });
    b.box(-0.02, 0.128, cabZ, 0.034, 0.012, 0.02, { color: lin("#5b8cff"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
    b.box(0.02, 0.128, cabZ, 0.034, 0.012, 0.02, { color: lin("#ff5b5b"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
  } else {
    // Çöp kamyonu: yeşil sıkıştırıcı gövde, arkada koyu haznesi.
    b.box(0, 0.028, bodyZ + 0.02, W, 0.125, bodyL - 0.04, { color: lin("#3f8a57"), top: lin("#357a4b"), ao: false });
    b.box(0, 0.03, -L / 2 + 0.025, W * 0.94, 0.1, 0.05, { color: lin("#2f3a35"), ao: false });
    b.box(0, 0.128, cabZ, 0.05, 0.01, 0.016, { color: lin("#ffb03a"), style: PART.Beacon, topStyle: PART.Beacon, ao: false });
  }
}

/** Otobüs: beyaz gövde, hat renginde alt bant ve tavan kenarı, önden arkaya yolcu pencereleri. */
function bus(b: ModelBuilder): void {
  const L = VEHICLE_LENGTH.bus;
  const W = 0.12;
  const h = W / 2;
  const f = L / 2;
  footprint(b, W, L);
  wheels(b, h, [L * 0.3, -L * 0.28], 0.022, 0.022);
  b.box(0, 0.016, 0, W, 0.01, L * 0.97, { color: UNDER, ao: false, skip: ["top"] });
  b.box(0, 0.024, 0, W, 0.126, L, { color: lin("#f3f4f1"), top: lin("#dfe2e2"), ao: false });
  // Hat rengi: etek bandı ve tavan kenarı.
  for (const s of [-1, 1]) {
    sideStrip(b, s * h, -f + 0.004, f - 0.004, 0.026, 0.05, WHITE, PART.Paint, L, f);
    sideStrip(b, s * h, -f + 0.004, f - 0.004, 0.136, 0.146, WHITE, PART.Paint, L, f);
  }
  // Yolcu pencereleri (kapı arası boşluklarla); ön cam ve hat tabelası.
  for (const s of [-1, 1]) sideStrip(b, s * h, -f + 0.03, f - 0.05, 0.074, 0.124, GLASS, PART.Load, L - 0.08, f - 0.05);
  faceQuad(b, f, true, -h + 0.006, h - 0.006, 0.07, 0.13, GLASS, PART.Glass);
  faceQuad(b, f, true, -h + 0.02, h - 0.02, 0.132, 0.144, lin("#ffd27a"), PART.Head);
  faceQuad(b, -f, false, -h + 0.012, h - 0.012, 0.09, 0.128, GLASS, PART.Glass);
  lights(b, h, L, 0.038, 0.054, 0.008);
}

/** Yolcu feribotu: lacivert karina, beyaz borda, hat renginde şerit, yolcu salonu ve köprü üstü. */
function ferry(b: ModelBuilder): void {
  const L = VEHICLE_LENGTH.ferry;
  const W = 0.42;
  const h = W / 2;
  const f = L / 2;
  const bowZ = f;
  const shoulder = f - 0.28;
  const sternZ = -f;
  const hull = (y0: number, y1: number, col: RGB, part: number, inset: number) => {
    // Kıçtan başlayıp sol (−x) bordadan pruvaya, sağdan geri: yan yüzler dışa bakar.
    const pts: [number, number][] = [
      [-h + inset, sternZ + inset],
      [-h + inset, shoulder],
      [0, bowZ - inset],
      [h - inset, shoulder],
      [h - inset, sternZ + inset],
    ];
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      // Dışa bakan yan yüz (saat yönü tersine, dışarıdan).
      b.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, part, [
        [(f - az) / L, 0],
        [(f - bz) / L, 0],
        [(f - bz) / L, 1],
        [(f - az) / L, 1],
      ]);
    }
    return pts;
  };
  hull(-0.06, 0.02, lin("#1f3554"), PART.Fixed, 0.01);
  hull(0.02, 0.05, WHITE, PART.Paint, 0);
  const deck = hull(0.05, 0.1, lin("#f4f4f0"), PART.Fixed, 0);
  // Güverte: beşgenin üstü (kıç köşesinden yelpaze).
  const top = (i: number): V3 => [deck[i][0], 0.1, deck[i][1]];
  for (let i = 1; i + 1 < deck.length; i++) b.tri(top(0), top(i), top(i + 1), lin("#c9b48f"));
  // Yolcu salonu ve pencereleri.
  const sz = -0.12;
  const sl = 0.95;
  b.box(0, 0.1, sz, W - 0.08, 0.12, sl, { color: lin("#f6f6f2"), top: lin("#e4e6e6"), ao: false });
  for (const s of [-1, 1]) sideStrip(b, s * (h - 0.04), sz - sl / 2 + 0.04, sz + sl / 2 - 0.04, 0.14, 0.19, GLASS, PART.Load, sl, sz + sl / 2);
  // Köprü üstü, baca ve direk.
  b.box(0, 0.22, sz + sl / 2 - 0.12, W - 0.16, 0.07, 0.2, { color: lin("#f6f6f2"), ao: false });
  faceQuad(b, sz + sl / 2 - 0.02, true, -h + 0.1, h - 0.1, 0.235, 0.275, GLASS, PART.Glass);
  b.box(0, 0.22, sz - 0.25, 0.08, 0.1, 0.1, { color: WHITE, top: lin("#2a2d31"), style: PART.Paint, ao: false });
  b.box(0, 0.29, sz + sl / 2 - 0.12, 0.012, 0.16, 0.012, { color: lin("#d9dcde"), ao: false });
  // Seyir fenerleri: sancak (sağ, −x) yeşil, iskele (sol, +x) kırmızı, direkte beyaz.
  b.box(-(h - 0.09), 0.25, sz + sl / 2 - 0.12, 0.02, 0.02, 0.02, { color: lin("#5cff8a"), style: PART.NavGreen, topStyle: PART.NavGreen, ao: false });
  b.box(h - 0.09, 0.25, sz + sl / 2 - 0.12, 0.02, 0.02, 0.02, { color: lin("#ff5b5b"), style: PART.Tail, topStyle: PART.Tail, ao: false });
  b.box(0, 0.45, sz + sl / 2 - 0.12, 0.02, 0.02, 0.02, { color: HEAD, style: PART.Head, topStyle: PART.Head, ao: false });
}

/** Uzak görünüş: tek kutu (boyu, eni, yüksekliği araca göre ölçeklenir). */
export function farBox(): THREE.BufferGeometry {
  const b = new ModelBuilder(0);
  b.box(0, 0, 0, 1, 1, 1, { color: WHITE, top: [0.86, 0.86, 0.86], style: PART.Paint, topStyle: PART.Paint, ao: false });
  return b.toGeometry();
}

/** Uzak kutunun boyutları (en, yükseklik, boy) ve ana rengi. */
export const FAR_SHAPE: Readonly<Record<VehicleKind, [number, number, number]>> = {
  car: [0.105, 0.085, VEHICLE_LENGTH.car],
  taxi: [0.105, 0.085, VEHICLE_LENGTH.taxi],
  van: [0.11, 0.12, VEHICLE_LENGTH.van],
  truck: [0.118, 0.16, VEHICLE_LENGTH.truck],
  police: [0.105, 0.085, VEHICLE_LENGTH.police],
  fire: [0.122, 0.14, VEHICLE_LENGTH.fire],
  ambulance: [0.11, 0.12, VEHICLE_LENGTH.ambulance],
  waste: [0.118, 0.15, VEHICLE_LENGTH.waste],
  bus: [0.12, 0.15, VEHICLE_LENGTH.bus],
  ferry: [0.42, 0.2, VEHICLE_LENGTH.ferry],
};

export function vehicleGeometry(kind: VehicleKind): THREE.BufferGeometry {
  const b = new ModelBuilder(0);
  switch (kind) {
    case "car":
      car(b, "none");
      break;
    case "taxi":
      car(b, "taxi");
      break;
    case "police":
      car(b, "police");
      break;
    case "van":
    case "ambulance":
      van(b, kind);
      break;
    case "truck":
    case "fire":
    case "waste":
      truck(b, kind);
      break;
    case "bus":
      bus(b);
      break;
    case "ferry":
      ferry(b);
      break;
  }
  return b.toGeometry();
}

/**
 * Far ışığı: aracın önünde yola düşen yamuk (yerel z 0'dan ileri). uv: x enine (−1…1),
 * y boyuna (0…1). Ek renkle (additive) çizilir; gece payıyla görünür.
 */
export function beamGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  // Yüzü yukarı bakmalı (üstten görülen tek yüz): a → c → b, a → d → c.
  const quad = (a: V3, b2: V3, c: V3, d: V3, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]) => {
    pos.push(...a, ...c, ...b2, ...a, ...d, ...c);
    uv.push(...ua, ...uc, ...ub, ...ua, ...ud, ...uc);
  };
  const len = 0.5;
  const w0 = 0.045;
  const w1 = 0.16;
  quad([-w0, 0.006, 0], [w0, 0.006, 0], [w1, 0.006, len], [-w1, 0.006, len], [-1, 0], [1, 0], [1, 1], [-1, 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
