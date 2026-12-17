import type { AircraftId } from "../../game/catalog/air";

/**
 * Havacılık çiziminin ortak ölçüleri (Aşama 4.6). Saf veridir: hava tarafı çizimi, bölgesel havalimanı
 * modeli ve uçakların hareketi aynı sayıları kullanır, böylece uçak tam çizilen pistin, taksi yolunun
 * ve park yerinin üstünde durur. Bir kare 100 m'dir.
 */

/** Görünüş ölçeği: gerçek boy (m) → kare. Uçaklar seçilsin diye 2,2 kat büyük çizilir (trenler 1,5). */
export const AIRCRAFT_SCALE = 2.2 / 100;

/** Uçak türlerinin çizim ölçüleri (m). Yalnızca çizimdir; simülasyon bu sayıları kullanmaz. */
export interface AircraftShape {
  lengthM: number;
  spanM: number;
  /** Gövde çapı ve gövde ekseninin yerden yüksekliği. */
  bodyM: number;
  bodyY: number;
  /** Ana iniş takımının gövde ortasından uzaklığı (boyun payı; eksi: arkada). Burun bu noktada kalkar. */
  gearZ: number;
}

export const AIRCRAFT_SHAPE: Readonly<Record<AircraftId, AircraftShape>> = {
  turboprop: { lengthM: 27, spanM: 27, bodyM: 2.8, bodyY: 2.2, gearZ: -0.02 },
  narrowbody: { lengthM: 38, spanM: 35, bodyM: 4, bodyY: 3.1, gearZ: -0.04 },
  widebody: { lengthM: 58, spanM: 60, bodyM: 5.8, bodyY: 4.3, gearZ: -0.04 },
};

/** Uçağın çizilen boyu (kare). */
export function aircraftLength(id: AircraftId): number {
  return AIRCRAFT_SHAPE[id].lengthM * AIRCRAFT_SCALE;
}

/** Burun kalkarken gövdenin yükselmesi (kare): dönüş ana tekerlek çevresinde olur, kuyruk yere değmez. */
export function pitchLift(id: AircraftId, pitch: number): number {
  const s = AIRCRAFT_SHAPE[id];
  return -s.gearZ * s.lengthM * AIRCRAFT_SCALE * Math.sin(pitch);
}

/** Hava tarafı yüzeylerinin araziden yüksekliği (kare): apron < taksi yolu < pist < işaretler < ışıklar. */
export const AIRFIELD_LIFT = { apron: 0.006, taxi: 0.009, runway: 0.011, mark: 0.013, light: 0.02 } as const;

/** Modüler park yerinin (2×2) ölçüleri: duruş çubuğu merkezden arka kenara doğru bu kadar içeride. */
export const STAND_LAYOUT = {
  stopBar: 0.6,
  /** Park yeri yüzeyinin yapının tabanından yüksekliği (zemin + beton plaka). */
  surface: 0.033,
} as const;

/**
 * Hazır bölgesel havalimanının yerleşimi: yapının yerel koordinatları (döndürülmemiş, x boyunca 8, z
 * boyunca 5 kare; merkez orijinde). Hava tarafı −z'de, terminal ve otopark +z'de.
 */
export const REGIONAL_LAYOUT = {
  /** Pist yüzeyinin (uçağın tekerleklerinin) yapı tabanından yüksekliği; taksi yolu ve apron 0,002 altta. */
  ground: 0.038,
  /** Pist ekseni (z), iki ucu (x) ve yarı genişliği. */
  runwayZ: -1.5,
  runwayEnds: [-3.85, 3.85] as readonly [number, number],
  runwayHalf: 0.45,
  /** Taksi yolu ekseni (z), iki ucu (x) ve pist bağlantılarının x'leri. */
  taxiZ: -0.62,
  taxiEnds: [-3.5, 3.5] as readonly [number, number],
  links: [-3.3, 0, 3.3] as readonly number[],
  /** Köprülü kapılar: uçağın ekseni (x) ve burnunun durduğu z (burun +z, terminale bakar). */
  gates: [-2.2, 1.2] as readonly number[],
  gateNoseZ: 0.6,
  /** Pist +x yönünde kullanılır: kalkışta hizalanma, inişte teker koyma ve pistten çıkış. */
  lineUpX: -3.3,
  touchdownX: -3.45,
  exitX: 3.3,
} as const;
