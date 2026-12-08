import { TreeKind } from "../../../game/world/terrain";
import { lin } from "../../palette";
import { lot, pickColor, S, shade, type ModelFn } from "../kit";
import { car, lamp, P, rooftopUnits, tree, vault } from "./common";

/**
 * Havalimanı yapıları (Aşama 4.6). Kurallar oyunun kuralıyla aynıdır: terminalin ön cephesi (+z) yola,
 * arka cephesi (−z) hava tarafına bakar; yolcu köprüleri arkadaki park yerlerine uzanır. Park yerinin
 * önü (+z) taksi yoluna bakar; uçak önden girer, burnu arka kenara dönük durur. Uçaklar yapı modelinin
 * parçası değildir: bir hatta çalışan uçakları (park yerinde beklerken de) uçak katmanı çizer.
 */

const G = 0.03;
const GLASS = lin("#9fc0d6");
const GLASS_DARK = lin("#6f93ad");
const MARK = lin("#f2c84b");

export const air_terminal: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  const roof = pickColor(r, ["#e9edf0", "#dfe4e8", "#f1eee8"]);
  const accent = pickColor(r, ["#3f7fc4", "#2f9a8a", "#c4573f"]);
  // Kara tarafı: yolcu indirme şeridi ve uzun saçak.
  b.flat(0, G + 0.004, 0.84, 3.9, 0.3, P.asphalt, S.Asphalt);
  b.box(0, G, 0.64, 3.7, 0.04, 0.1, { color: P.concrete, top: lin("#d7d2c8"), ao: false });
  for (let i = 0; i < 6; i++) b.box(-1.6 + i * 0.64, G, 0.72, 0.02, 0.3, 0.02, { color: P.steelDark, ao: false });
  b.box(0, G + 0.3, 0.68, 3.8, 0.025, 0.3, { color: shade(roof, 0.86), top: roof, ao: false });
  // Ana salon: iki katlı cam gövde, dalgalı çatı.
  b.box(0, G, -0.05, 3.7, 0.58, 1.0, { color: GLASS, style: S.Office, top: P.concrete, vBase: G });
  vault(b, 0, G + 0.58, -0.05, 3.9, 1.12, 0.16, roof, 10);
  b.box(0, G + 0.44, 0.455, 1.3, 0.08, 0.012, { color: accent, style: S.Glow, ao: false });
  rooftopUnits(b, r, 0, G + 0.62, -0.05, 2.6, 0.5, 2);
  // Hava tarafı iskelesi: alçak cam koridor.
  b.box(0, G, -0.72, 3.9, 0.3, 0.32, { color: GLASS_DARK, style: S.Windows, top: lin("#cfd6dc"), vBase: G });
  // Yolcu köprüleri: arkadaki iki park yerinin ortasına (x = ±1) uzanır.
  for (const x of [-1, 1]) {
    b.box(x, G + 0.16, -0.94, 0.11, 0.1, 0.12, { color: lin("#d9dde1"), top: P.white, ao: false });
    b.box(x, G, -0.97, 0.035, 0.18, 0.035, { color: P.steelDark, ao: false });
    b.box(x, G + 0.27, -0.72, 0.16, 0.04, 0.012, { color: lin("#7fd0ff"), style: S.Glow, ao: false });
  }
  // Kara tarafında otopark ve ağaçlar.
  const cols = ["#d24c42", "#3c6fb8", "#e8e4da", "#2f3238", "#6fae58", "#f0c34c"];
  for (let i = 0; i < 9; i++) if (r.chance(0.6)) car(b, -1.6 + i * 0.4, 0.86, pickColor(r, cols), "z");
  for (const x of [-1.85, 1.85]) tree(b, x, 0.52, TreeKind.Broadleaf, 0.5);
  for (const x of [-1.2, 0, 1.2]) lamp(b, x, 0.98, 0.32);
};

export const aircraft_stand: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, lin("#8d9196"), S.Asphalt);
  // Beton plaka derzleri.
  b.flat(0, G + 0.003, 0, 1.94, 1.94, lin("#9da2a7"), S.Paving);
  // Önden (taksi yolu) arkaya sarı yönlendirme çizgisi ve duruş çubuğu: uçağın burnu arka kenara döner.
  b.flat(0, G + 0.006, 0.22, 0.035, 1.56, MARK, S.Plain);
  b.flat(0, G + 0.006, -0.6, 0.34, 0.035, MARK, S.Plain);
  // Park yerinin sınırı: kırmızı-beyaz güvenlik çizgisi (kanat ucu emniyet alanı).
  for (const sx of [-1, 1]) b.flat(sx * 0.93, G + 0.006, 0, 0.03, 1.8, lin("#d8473f"), S.Plain);
  // Yer hizmeti: yer güç ünitesi, bagaj arabaları, ışık direği.
  b.box(-0.72, G, -0.82, 0.14, 0.08, 0.09, { color: pickColor(r, ["#f0c34c", "#e8833a"]), top: P.steelDark, ao: false });
  for (let i = 0; i < 3; i++) b.box(0.6 + i * 0.1, G, -0.84, 0.08, 0.05, 0.11, { color: lin("#5e6a74"), top: lin("#c7ccd1"), ao: false });
  lamp(b, 0.92, -0.92, 0.5);
};

export const atc_tower: ModelFn = (b, ctx) => {
  const r = ctx.rng;
  lot(b, ctx, P.paving, S.Paving);
  // Alçak teknik bina.
  b.box(0.12, G, 0.18, 0.62, 0.22, 0.46, { color: lin("#e3e1dc"), style: S.Windows, top: P.concrete, vBase: G });
  // Kule gövdesi, cam kabin, çatı, anten ve uyarı ışığı.
  const cx = -0.2;
  const cz = -0.18;
  const h = 1.7;
  b.cylinder(cx, G, cz, 0.11, h, 10, P.concrete, { r2: 0.085, capTop: false });
  b.cylinder(cx, G + h, cz, 0.17, 0.08, 10, P.white);
  b.cylinder(cx, G + h + 0.08, cz, 0.2, 0.16, 12, lin("#4f86a8"), { r2: 0.23, top: P.white });
  b.cylinder(cx, G + h + 0.24, cz, 0.25, 0.04, 12, pickColor(r, ["#e8eaec", "#d9dde0"]));
  b.box(cx, G + h + 0.28, cz, 0.014, 0.26, 0.014, { color: P.steel, ao: false });
  b.box(cx, G + h + 0.54, cz, 0.035, 0.035, 0.035, { color: lin("#e23b35"), style: S.Glow, ao: false });
  // Radar anteni (kabin çatısında küçük direk ve çanak).
  b.box(cx + 0.12, G + h + 0.28, cz, 0.12, 0.03, 0.02, { color: lin("#c7ccd1"), ao: false });
};
