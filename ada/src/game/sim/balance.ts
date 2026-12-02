/**
 * Şehir simülasyonunun bütün denge sabitleri tek yerde (Aşama 2).
 * İnşaat bedelleri `economy/balance.ts`, yapı değerleri `catalog/buildings.ts` içindedir.
 * Bu dosyadaki sayıların hepsi bir sistem tarafından gerçekten kullanılır; ne işe
 * yaradıkları `docs/GAME_SYSTEMS.md` içinde anlatılır.
 */

export const TIME = {
  /** Sabit simülasyon adımı (oyun dakikası). Çizimden bağımsızdır. */
  stepMinutes: 10,
  /** 1× hızda bir oyun gününün gerçek süresi (saniye): yaklaşık 5 dakika. */
  defaultDaySeconds: 300,
  /** Ayarlarda seçilebilen gün uzunlukları (gerçek saniye). */
  daySecondsChoices: [60, 120, 300, 600] as const,
  /** Hız çarpanları: 0 = duraklatıldı. */
  speeds: [0, 1, 2, 3] as const,
  /** Bir karede en fazla bu kadar adım işlenir (yavaş cihazda donmayı önler). */
  maxStepsPerFrame: 24,
  /** Gerçek kare süresi bu değerle sınırlanır: sekme arka plandan dönünce zaman sıçramaz. */
  maxFrameSeconds: 0.1,
} as const;

export const POPULATION = {
  /** 1 oyun saatinde, uygun boş konut kapasitesinin bu oranı kadar kişi taşınır (çekicilik 1 iken). */
  arrivalRatePerHour: 0.05,
  /** Nüfus yokken (ilk haneler) kullanılan mutluluk beklentisi (0–1). */
  emptyCityHappinessTerm: 0.75,
  /** Mutluluk bu değerin altına inen haneler taşınmayı düşünmeye başlar (0–100). */
  departureHappiness: 35,
  /** Mutluluk 0 iken huzursuzluğun saatlik artışı (1'e ulaşan hane taşınır). */
  unrestPerHour: 0.04,
  /** Mutluluk eşik üstündeyken huzursuzluğun saatlik azalışı. */
  unrestDecayPerHour: 0.02,
  /** Hane mutluluğu her saat hedefe bu oranla yaklaşır. */
  happinessSmoothingPerHour: 0.1,
  /** Konut tipine göre hane türü ağırlıkları: [aile, genç yetişkin, öğrenci, emekli]. */
  householdMix: {
    default: [0.45, 0.3, 0.08, 0.17],
    house: [0.62, 0.16, 0.04, 0.18],
    villa: [0.6, 0.15, 0, 0.25],
    luxury: [0.3, 0.35, 0, 0.35],
    apartment: [0.42, 0.34, 0.1, 0.14],
    skyscraper: [0.25, 0.5, 0.12, 0.13],
    housing_block: [0.55, 0.25, 0.08, 0.12],
  } as Record<string, readonly [number, number, number, number]>,
  /** Konut tipine göre eğitim düzeyi ağırlıkları: [temel, lise, üniversite]. */
  educationMix: {
    default: [0.4, 0.4, 0.2],
    luxury: [0.1, 0.35, 0.55],
    villa: [0.1, 0.3, 0.6],
    skyscraper: [0.2, 0.4, 0.4],
    housing_block: [0.55, 0.35, 0.1],
  } as Record<string, readonly [number, number, number]>,
  /** Kentin eğitim kapsamı tam olduğunda üniversite mezunu oranına eklenen pay. */
  educationPull: 0.15,
  /**
   * Hane büyüklüğü: en az kişi ve (en az + sıra) için ağırlıklar.
   * Aile 3–5 (iki çalışan yetişkin + çocuklar), genç yetişkin 1–2, öğrenci 1–3, emekli 1–2.
   */
  householdSize: {
    0: { min: 3, weights: [0.45, 0.35, 0.2] },
    1: { min: 1, weights: [0.55, 0.45] },
    2: { min: 1, weights: [0.5, 0.3, 0.2] },
    3: { min: 1, weights: [0.45, 0.55] },
  } as Record<0 | 1 | 2 | 3, { min: number; weights: readonly number[] }>,
  /** Ailedeki bir çocuğun ilkokul çağında olma olasılığı (gerisi lise çağında). */
  kidShare: 0.6,
  /** Bir saatte en fazla bu kadar hane taşınır (yığılmayı önler). */
  maxArrivalsPerHour: 200,
} as const;

export const SERVICES = {
  /**
   * Personeli eksik hizmet yapısı, en az bu oranda çalışır (nöbetçi ekip). Kapasite =
   * hizmet kapasitesi × (bu oran + kalan × doluluk). Bütün işler doluysa tam kapasite.
   */
  minStaffEffect: 0.3,
  /** Erişimi bu değere ulaşan nüfus "kapsamda" sayılır (0–1). */
  coveredThreshold: 0.5,
  /** Çevre puanına "park" olarak katkı yapan yapılar (hizmet alanı içinde). */
  parkBuildings: ["park", "plaza", "beach"] as readonly string[],
} as const;

export const ECONOMY = {
  /** Vergi oranı sınırları ve varsayılanları (0–1). */
  taxMin: 0,
  taxMax: 0.25,
  taxStep: 0.01,
  defaultResidentialTax: 0.1,
  defaultCommercialTax: 0.12,
  /** Çalışan başına aylık brüt ücret, eğitim düzeyine göre [temel, lise, üniversite] (₺). */
  wageByEducation: [800, 1_100, 1_600] as const,
  /** Emekli başına aylık gelir (₺). Vergiye tabidir. */
  pension: 650,
  /** Dolu iş başına aylık ciro (₺), iş türüne göre. Ticari vergi bunun üzerinden alınır. */
  revenuePerJob: { commerce: 600, office: 700, industry: 650 } as Record<string, number>,
  /** Kişi başına aylık alışveriş harcaması (₺): ticaretin müşteri havuzu (aynı adada). */
  spendingPerResident: 420,
  /** Yol, elektrik hattı ve su borusunun kare başına aylık bakımı (₺). */
  roadUpkeepPerTile: 8,
  powerLineUpkeepPerTile: 2,
  pipeUpkeepPerTile: 3,
  /** Bütçe uyarısı: para bu kadar aylık gider karşılayamıyorsa uyarılır. */
  lowBudgetMonths: 2,
  /** Saklanan aylık rapor ve günlük örnek sayısı. */
  monthlyReports: 36,
  dailySamples: 180,
} as const;

/** İş türüne göre ücret çarpanı. */
export const JOB_WAGE_FACTOR: Record<string, number> = {
  commerce: 0.9,
  office: 1.25,
  public: 1.05,
  industry: 1.1,
  transport: 1.0,
  leisure: 0.9,
  utility: 1.1,
};

export const UTILITIES = {
  /** Su deposu dolum/boşaltma: saatlik en fazla kapasitesinin bu oranı. */
  storageRatePerHour: 0.25,
  /** Ortak yapıların şebekeyi bitişik yapılara taşıyıp taşımadığı. */
  buildingsConduct: true,
} as const;

/**
 * Mutluluk ağırlıkları. Hane mutluluğu = geçerli faktörlerin ağırlıklı ortalaması (0–100).
 * Bir faktör haneye uygulanmıyorsa (ör. çocuğu olmayan hanede eğitim) hesaba katılmaz.
 */
export const HAPPINESS_WEIGHTS = {
  housing: 1.0,
  jobs: 1.4,
  electricity: 1.6,
  water: 1.6,
  health: 1.1,
  education: 0.9,
  safety: 1.0,
  environment: 0.8,
  social: 0.7,
  economy: 0.8,
  tax: 0.9,
} as const;

export type HappinessFactor = keyof typeof HAPPINESS_WEIGHTS;

export const HAPPINESS = {
  /** Konut niteliği (yapı tipine göre, 0–1). */
  housingQuality: {
    default: 0.82,
    house: 0.85,
    villa: 1,
    luxury: 1,
    apartment: 0.8,
    skyscraper: 0.88,
    housing_block: 0.7,
  } as Record<string, number>,
  /** Yola bağlı olmayan konutun niteliği bu oranla çarpılır. */
  noRoadPenalty: 0.75,
  /** Elektriği ya da suyu olmayan konutta mutluluk bu değeri geçemez (temel ihtiyaç). */
  basicNeedsCap: 30,
  /** Güvenlik ihtiyacı = polis × a + itfaiye × b. */
  safetyPolice: 0.6,
  safetyFire: 0.4,
  /** Çevre = taban + atık × a + yeşil × b + park × c − kirlilik. */
  envBase: 0.35,
  envWaste: 0.25,
  envGreen: 0.25,
  envPark: 0.15,
  /** Yeşil alan: konutun çevresindeki (yarıçap) ağaç sayısı bu değere ulaşınca tam puan. */
  greenRadius: 4,
  greenTrees: 20,
  /** Ekonomi = işsizlik etkisi × a + bütçe durumu × b − yüksek ticari vergi etkisi. */
  economyJobs: 0.7,
  economyBudget: 0.3,
  /** İşsizlik oranı × bu çarpan kadar ekonomi puanı düşer. */
  unemploymentImpact: 3,
  /** Kent borçluyken bütçe puanı. */
  debtScore: 0.3,
  /** Ticari vergi bu orandan yüksekse fiyatlar artar, ekonomi puanı düşer. */
  commercialTaxComfort: 0.12,
  commercialTaxImpact: 1.5,
  /** Konut vergisi memnuniyeti: bu oranda tam, `taxZero` oranında sıfır. */
  taxComfort: 0.05,
  taxZero: 0.25,
} as const;

/** Göç (taşınma) çekiciliği: 0–1. */
export const ATTRACTION = {
  /** Mutluluk terimi: bu değerde 0, `happinessFull`'da 1. */
  happinessZero: 30,
  happinessFull: 80,
  /** Hiç boş iş yokken iş terimi (emekliler ve öğrenciler yine gelir). */
  jobsFloor: 0.35,
  /** Boş konut kapasitesinin bu oranı kadar yeni çalışan beklenir (iş terimi için). */
  workersPerResident: 0.4,
  /** Vergi teriminin en düşük katkısı. */
  taxFloor: 0.5,
} as const;
