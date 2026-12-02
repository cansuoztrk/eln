/** Oyun dengesi sabitleri: tek yerden ayarlanır (Aşama 5'te ince ayar). */

export type DifficultyId = "relaxed" | "balanced" | "hard" | "creative";

export interface Difficulty {
  id: DifficultyId;
  name: string;
  description: string;
  money: number;
  unlimited: boolean;
}

export const DIFFICULTIES: Record<DifficultyId, Difficulty> = {
  relaxed: {
    id: "relaxed",
    name: "Rahat",
    description: "Geniş bütçe: denemeye ve büyük düşünmeye alan.",
    money: 1_500_000,
    unlimited: false,
  },
  balanced: {
    id: "balanced",
    name: "Dengeli",
    description: "Her harcama bir seçim. Önerilen başlangıç.",
    money: 750_000,
    unlimited: false,
  },
  hard: {
    id: "hard",
    name: "Zorlu",
    description: "Kısıtlı bütçe: önce en gerekli olanı kur.",
    money: 400_000,
    unlimited: false,
  },
  creative: {
    id: "creative",
    name: "Yaratıcı",
    description: "Sınırsız bütçe. Maliyetler yine gösterilir ama düşülmez.",
    money: 0,
    unlimited: true,
  },
};

export const BALANCE = {
  roadPerTile: 400,
  roadUpkeepPerTile: 8,
  /** Yıkımda iade oranı (inşaat + yükseltmeler). */
  demolishRefund: 0.5,
  roadRefund: 0.5,
  /** Yapı alanındaki her ağaç için temizlik bedeli. */
  treeClear: 120,
  /** Arazi araçlarıyla ağaç dikme/kesme. */
  treePlant: 90,
  treeCut: 40,
  /** Yapı yerleştirirken düzleştirme (hafriyat), yükseklik birimi başına. */
  earthwork: 650,
  /** Arazi yükseltme/alçaltma, yükseklik birimi başına. */
  terraform: 900,
  paintPerTile: 20,
  /** Yeni ada oluşturmanın sabit kısmı (hacim bedeline eklenir). */
  newIsland: 20_000,
} as const;
