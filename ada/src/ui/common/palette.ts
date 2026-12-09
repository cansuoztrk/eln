/**
 * Grafiklerin sıralı renk paleti (koyu yüzey). Yedi renk, istatistik penceresinin yüzeyinde
 * (#0d2032) doğrulandı: komşu çiftlerde renk körlüğü ayrımı ΔE ≥ 10,1, normal görüşte ≥ 21,1,
 * hepsi yüzeye karşı 3:1 kontrastın üstünde. Bir varlığın rengi sırasına göre değil kendisine göre
 * seçilir (ör. ulaşım türleri: `MODE_SERIES`); renk tek başına anlam taşımaz, lejant hep yazılır.
 */
export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"] as const;
