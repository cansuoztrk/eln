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
  /** Elektrik hattı ve su borusunun kare başına aylık bakımı (₺). Yol ve köprü bakımı türe göredir (`catalog/transport.ts`). */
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

// ───────────── Aşama 3: ulaşım ─────────────
// Yol, köprü, ulaşım biçimi ve hat aracı tanımları `catalog/transport.ts` içindedir.

/** Saatlik yolculuk dağılımı: günün 24 saatine düşen pay (toplamı yüklenirken 1'e ölçeklenir). */
export type HourProfile = readonly number[];

export const TRANSPORT = {
  /** Yürüme hızı (m/dk). */
  walkMetersPerMinute: 80,
  /** Kavşak gecikmesi (dk): üç ve dört kollu kavşak; yol türünün kavşak çarpanıyla ölçeklenir. */
  junctionDelay3: 0.1,
  junctionDelay4: 0.16,
  /** Yayanın kavşakta karşıya geçmesi (dk). */
  walkJunctionDelay: 0.05,
  /** Bir işe gidiş en fazla bu kadar sürebilir (dk); daha uzaktaki iş kabul edilmez. */
  maxCommuteMinutes: 60,
  /**
   * Kavşaksız uzun yollar en fazla bu kadar adımlık (kare) kesimlere bölünür: trafik hacmi ve
   * tıkanıklık kesim başına hesaplandığından 1,2 km'den uzun yollar parça parça izlenir.
   */
  maxSectionTiles: 12,
  /**
   * Hizmet yarıçapı (kare) yol üzerinden bir süre sınırına çevrilir:
   * sınır (dk) = yarıçap × 100 m × dolambaç ÷ referans hız. 18 karelik hastane ≈ 4,7 dk.
   */
  serviceDetour: 1.3,
  serviceReferenceMetersPerMinute: 500,
  /** Süre sınırının bu oranına kadar erişim tamdır, sınırda yarıya iner (yakın olan daha iyi). */
  serviceFullShare: 0.6,
  serviceEdgeWeight: 0.5,
} as const;

/** Günlük yolculuk üretimi: hepsi kentteki gerçek nüfus ve yapı kapasitelerinden hesaplanır. */
export const TRIPS = {
  /** Kişi başına günlük hastane ziyareti olasılığı; hastanenin günlük hasta kapasitesiyle sınırlanır. */
  healthPerPerson: 0.012,
  /** Kişi başına günlük alışveriş ve eğlence yolculuğu (gidiş). */
  shoppingPerPerson: 0.3,
  leisurePerPerson: 0.18,
  /** Alışveriş/eğlence hedefi en fazla bu kadar uzakta olabilir (dk). */
  shoppingMaxMinutes: 30,
  leisureMaxMinutes: 45,
  /** Çekim modeli: puan = günlük ziyaretçi kapasitesi × e^(−β × süre); en iyi K hedef paylaşır. */
  gravityBeta: 0.08,
  gravityTopK: 5,
  /** Ticari araç: ticaret/ofis işi başına günlük servis aracı seferi; sanayi işi başına yük seferi. */
  vansPerJob: 0.05,
  trucksPerIndustryJob: 0.12,
  /** Ticari araç hedefi en fazla bu kadar uzakta (dk) ve en iyi K hedef. */
  freightMaxMinutes: 40,
  freightTopK: 4,
  /** Hizmet araçları: yapı başına günlük sefer (çöp kamyonu için ulaştığı konut başına). */
  patrolsPerPolice: 8,
  patrolsPerFire: 3,
  ambulancePerPatient: 0.15,
  wasteTripsPerHome: 0.02,
  /** Okul ve hastane en fazla bu kadar uzakta olabilir (dk). */
  schoolMaxMinutes: 45,
  healthMaxMinutes: 60,
  /** Konaklama yapıları: katalogdaki ziyaretçi sayısı orada kalan turisttir (alışveriş hedefi değildir). */
  lodging: ["hotel"] as readonly string[],
  /** Turist başına günlük gezi (alışveriş + eğlence) ve bunun alışverişe düşen payı. */
  touristTrips: 1.5,
  touristShoppingShare: 0.4,
} as const;

/** Ulaşım biçimi seçimi (logit, genelleştirilmiş maliyet dakika cinsinden). */
export const MODE_CHOICE = {
  /** Duyarlılık (1/dk): büyüdükçe en hızlı seçenek daha baskın olur. */
  theta: 0.08,
  /** Biçime özgü sabitler (fayda birimi). */
  constants: { walk: 0, car: 0.4, taxi: -1.6, transit: -0.3 } as Record<"walk" | "car" | "taxi" | "transit", number>,
  /** Hane türüne göre otomobil sahipliği: [aile, genç yetişkin, öğrenci, emekli]. */
  carOwnership: [0.85, 0.6, 0.25, 0.55] as readonly number[],
  /** Araç başına ortalama yolcu: işe gidiş, okul, diğer. */
  occupancy: { commute: 1.15, school: 1.4, other: 1.5 },
  taxiOccupancy: 1.3,
  /** Park etme ve araca ulaşma (dk). */
  parkingMinutes: 2,
  /**
   * Otomobilin km başına işletme gideri (₺). Para tutarları yolcunun zaman değeriyle (₺/dk, tercih
   * profili) dakikaya çevrilir: dengeli yolcu (0,15 ₺/dk) için 0,9 dk/km.
   */
  carCostPerKm: 0.135,
  /** Taksi: bekleme (dk), açılış ücreti ve km başı ücret (₺): 3 km'lik yol otobüs biletinin ~5 katı. */
  taxiWaitMinutes: 5,
  taxiOpenFare: 1.8,
  taxiFarePerKm: 1.2,
  /** Toplu taşımada binme ve aktarma cezası (dk; aktarmayı profilin aktarma ağırlığı büyütür). */
  boardingPenalty: 2,
  transferPenalty: 5,
  /**
   * Hat türünün konforu: yolculuk dakikası bu çarpanla algılanır (1 nötr). Profilin konfor ağırlığı
   * farkı büyütür ya da küçültür: algılanan = dakika × (1 + (çarpan − 1) × ağırlık).
   */
  rideComfort: { bus: 1.1, ferry: 0.9, tram: 1, metro: 1, rail: 0.95, highSpeedRail: 0.85, air: 1 } as Record<LineModeKey, number>,
  /**
   * Güvenilirlik: yolculuk dakikası başına beklenen gecikme payı (dk; profilin güvenilirlik ağırlığıyla
   * çarpılır). Karma trafikteki otobüs en az güvenilir, kendi yolundaki metro en güvenilir olanıdır.
   */
  rideReliability: { bus: 0.12, ferry: 0.08, tram: 0.05, metro: 0.02, rail: 0.04, highSpeedRail: 0.03, air: 0 } as Record<LineModeKey, number>,
  /** En uzun yürüme ve toplu taşıma yolculuğu (dk). */
  maxWalkMinutes: 50,
  maxTransitMinutes: 120,
  /** Kapasitesi aşılan hatta bekleme artar: aşım oranı × bu değer kadar dakika. */
  crowdingMinutes: 15,
} as const;

/** Yolcu tercih profili (Aşama 4.7): yolculuğun bileşenlerine verilen ağırlıklar. */
export interface TravelerProfile {
  id: "hurried" | "thrifty" | "comfort";
  name: string;
  /** Zaman değeri (₺/dk): bilet, taksi ücreti ve otomobil gideri bu değerle dakikaya çevrilir. */
  valueOfTime: number;
  /** Bekleme, yürüme (durağa, aktarmada ve yaya yolculukta), aktarma cezası ve kalabalık ağırlıkları. */
  wait: number;
  walk: number;
  transfer: number;
  crowd: number;
  /** Hat türü konforunun (`MODE_CHOICE.rideComfort`) ve güvenilirliğinin ağırlığı. */
  comfort: number;
  reliability: number;
}

/**
 * Yolcu tercihleri (Aşama 4.7). Herkes en hızlı yolu seçmez: zamanı değerli olan pahalı ama hızlı
 * seçeneğe, tutumlu olan ucuz ve yavaş seçeneğe, rahatına düşkün olan aktarmasız, kalabalık olmayan ve
 * konforlu seçeneğe yönelir. Her yolculuk amacının yolcuları profillere `shares` oranında bölünür; her
 * profil toplu taşımada kendi en iyi yolunu ve kendi ulaşım biçimini seçer.
 */
export const TRAVELERS = {
  profiles: [
    { id: "hurried", name: "Zamanı değerli", valueOfTime: 0.3, wait: 1.5, walk: 1.2, transfer: 1, crowd: 1, comfort: 0.5, reliability: 1.5 },
    { id: "thrifty", name: "Tutumlu", valueOfTime: 0.08, wait: 1, walk: 0.9, transfer: 0.8, crowd: 0.6, comfort: 0.5, reliability: 0.6 },
    { id: "comfort", name: "Rahatına düşkün", valueOfTime: 0.15, wait: 1.3, walk: 1.5, transfer: 2.2, crowd: 2, comfort: 1.5, reliability: 1 },
  ] as readonly TravelerProfile[],
  /** Amaç grubuna göre profil payları (sıra `profiles` ile aynı; toplamı 1). */
  shares: {
    commute: [0.4, 0.4, 0.2],
    school: [0.15, 0.65, 0.2],
    other: [0.25, 0.45, 0.3],
    tourism: [0.3, 0.2, 0.5],
    air: [0.45, 0.15, 0.4],
  } as Record<"commute" | "school" | "other" | "tourism" | "air", readonly number[]>,
} as const;

/** Trafik: BPR süre formülü ve yoğunluk düzeyleri. */
export const TRAFFIC = {
  /** t = t0 × (1 + α × (hacim/kapasite)^β) */
  bprAlpha: 0.15,
  bprBeta: 4,
  /** Hacim/kapasite eşikleri: akıcı < 0,6 ≤ yoğun < 0,85 ≤ sıkışık < 1 ≤ tıkalı. */
  levels: [0.6, 0.85, 1.0] as readonly number[],
  /** Süre çarpanının üst sınırı (aşırı yükte bile yolculuk biter). */
  maxFactor: 6,
  /** Günlük tıkanıklık çarpanının dünkü değerle harmanlanması (0–1, yeni günün payı). */
  smoothing: 0.5,
  /** Rotalamada kullanılan çarpanın adımı: çarpan bu adıma yuvarlanır (küçük oynamalar rotaları değiştirmez). */
  routingStep: 0.05,
  /**
   * Çok yollu yükleme (Dial): en kısa yoldan d dakika uzun bir yol e^(−θ·d) ağırlık alır;
   * paralel yollar trafiği paylaşır.
   */
  dialTheta: 0.5,
  /** Gösterilen trafik, değişiklik olunca en geç bu kadar saatte bir yenilenir (yol/hat değişince hemen). */
  refreshHours: 3,
  /** Geçmiş: saklanan gün sayısı. */
  historyDays: 30,
  /** Zirve saatleri (işe/okula gidiş-dönüş) ve gündüz saatleri (diğer yolculuklar). */
  peakHours: [7, 8, 16, 17, 18] as readonly number[],
  dayHours: [10, 11, 12, 13, 14, 15] as readonly number[],
} as const;

/**
 * Saatlik yolculuk dağılımları (gidiş ve dönüş ayrı). Sıra: 00:00–01:00, 01:00–02:00, …
 * Her dizi yüklenirken toplamı 1 olacak biçimde ölçeklenir.
 */
export const PROFILES: Record<"commuteOut" | "commuteBack" | "schoolOut" | "schoolBack" | "otherOut" | "otherBack" | "commercial" | "service", HourProfile> = {
  commuteOut: [0, 0, 0, 0, 0.2, 1, 4, 10, 9, 4, 1.5, 1, 1, 1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.1, 0, 0],
  commuteBack: [0.1, 0, 0, 0, 0, 0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 1.2, 1.2, 1, 1.5, 4, 9, 8, 3, 1.4, 0.8, 0.4, 0.2],
  schoolOut: [0, 0, 0, 0, 0, 0, 1, 8, 6, 1, 0.3, 0.2, 0.2, 0.2, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  schoolBack: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0.4, 1, 3, 5, 4, 2, 1, 0.3, 0, 0, 0, 0, 0],
  otherOut: [0, 0, 0, 0, 0, 0, 0.2, 0.5, 1, 2, 3, 3.5, 3.5, 3, 3, 3, 3, 3.5, 3.5, 3, 2, 1, 0.4, 0.1],
  otherBack: [0.2, 0.1, 0, 0, 0, 0, 0, 0.2, 0.4, 0.8, 1.5, 2.5, 3, 3.2, 3, 3, 3, 3.2, 3.5, 3.5, 3.2, 2.5, 1.5, 0.6],
  commercial: [0, 0, 0, 0, 0.2, 0.6, 1.5, 2.5, 3, 3, 3, 2.8, 2.5, 2.5, 2.5, 2.2, 2, 1.5, 0.8, 0.4, 0.2, 0.1, 0, 0],
  service: [0.3, 0.2, 0.2, 0.2, 0.3, 0.6, 1, 1.5, 1.8, 1.8, 1.8, 1.6, 1.5, 1.5, 1.5, 1.5, 1.5, 1.4, 1.2, 1, 0.8, 0.6, 0.5, 0.4],
};

/** Hat biçimleri (`catalog/transport.ts` → `LineModeId` ile aynı; denge dosyası kataloğu içe aktarmaz). */
type LineModeKey = "bus" | "ferry" | "tram" | "metro" | "rail" | "highSpeedRail" | "air";

/** Toplu taşıma hatları (otobüs, feribot, raylı sistemler). */
export const TRANSIT = {
  /** Seçilebilen sefer aralıkları (dk). */
  headways: [5, 10, 15, 20, 30, 45, 60] as readonly number[],
  /** Seyrek seferli hatlar (hızlı tren) için ek aralıklar (dk). */
  longHeadways: [90, 120] as readonly number[],
  defaultHeadway: { bus: 10, ferry: 20, tram: 10, metro: 5, rail: 15, highSpeedRail: 60, air: 180 } as Record<LineModeKey, number>,
  /** Varsayılan sefer saatleri: ilk sefer ve gündüz seferlerinin bittiği saat (hat başına değişir). */
  serviceStartHour: 6,
  serviceEndHour: 23,
  /** Araç başına günlük gider bu kadar saatlik bir sefer günü içindir (06.00–23.00). */
  referenceServiceHours: 17,
  /** Seçilebilen gece seferi aralıkları (dk). */
  nightHeadways: [15, 20, 30, 45, 60] as readonly number[],
  /** Gece seferi açılınca önerilen aralık (dk). */
  defaultNightHeadway: 30,
  /**
   * Bilet ücreti (₺): varsayılan, en fazla ve adım. Uçuşta ücret 100 km başınadır; bilet =
   * ücret × en az 1, uçuş uzaklığı ÷ 100 km (`airTicket`).
   */
  defaultFare: { bus: 1, ferry: 2, tram: 1, metro: 1.5, rail: 2, highSpeedRail: 6, air: 5 } as Record<LineModeKey, number>,
  maxFare: { bus: 5, ferry: 8, tram: 5, metro: 6, rail: 10, highSpeedRail: 30, air: 15 } as Record<LineModeKey, number>,
  fareStep: 0.25,
  /** Yeni raylı hatta önerilen araç (oyuncu hat aracında değiştirir; satın alınır). */
  defaultRailVehicles: 2,
  /** Bir hattaki en fazla durak ve en fazla hat sayısı. */
  maxStops: 24,
  maxLines: 40,
  /**
   * Durağın yürüme alanı: katalogdaki yarıçap (kare) yürüme süresine çevrilir:
   * sınır (dk) = yarıçap × 100 m × dolambaç ÷ yürüme hızı. Otobüs durağı (6 kare) ≈ 9,8 dk.
   */
  stopWalkDetour: 1.3,
  /** İki durak arasında aktarma için en uzun yürüme (dk). */
  transferWalkMinutes: 6,
  /** Feribotun geçebildiği en sığ su (kare ortalama yüksekliği); kıyı yapılarının ön cephe kuralıyla aynı. */
  navigableDepth: -0.06,
} as const;

/**
 * Uçuş hatları ve uçuş talebi (Aşama 4.6). Talep yalnızca nüfus modelinden gelir: konut sakinleri,
 * otel misafirleri ve ofis/ticaret çalışanları günde belli bir olasılıkla uçar; havalimanına kara
 * yolculuğu süresi, bilet ve sefer sıklığı talebi azaltır ya da artırır; koltuk ve terminal
 * kapasitesi aşılmaz.
 */
export const AIR = {
  /** Seçilebilen sefer aralıkları (dk) ve yeni hatta önerilen uçak sayısı. */
  headways: [30, 45, 60, 90, 120, 180, 240, 360, 480] as readonly number[],
  defaultAircraft: 1,
  /** Bir hatta en fazla uçak. */
  maxAircraft: 20,
  /** Tarife adımı (dk): kalkışlar ve dönüş kalkışları bu adıma yuvarlanır. */
  scheduleStep: 5,
  /** Pist başına hizalanma (dk). */
  lineUpMinutes: 1,
  /**
   * Kısa uçuşta tırmanış ve alçalma tam yapılmaz: ek süre = katalogdaki süre × uzaklık ÷ bu uzaklık
   * (en az `minClimbShare` payı, en çok tamamı).
   */
  fullClimbKm: 400,
  minClimbShare: 0.25,
  /** Günlük uçma olasılığı (tek yön kalkış): konut sakini, otel misafiri, ofis ve ticaret çalışanı. */
  tripsPerResident: 0.01,
  tripsPerGuest: 0.25,
  tripsPerJob: 0.01,
  /** Ofis/ticaret çalışanlarının iş yolculuğunda havalimanına otomobille gitme payı. */
  businessOwnShare: 0.5,
  /** Havalimanına erişim: talep × e^(−β × kara süresi); daha uzaktaki havalimanı kullanılmaz (dk). */
  accessBeta: 0.03,
  accessMaxMinutes: 90,
  /** Haritadaki bir havalimanının varış olarak ağırlığı: çevresindeki bu kadar kişi başına 1. */
  peoplePerWeight: 10_000,
  /**
   * Havalimanı yolcu geliri: şehirdeki bir havalimanından geçen (kalkan ya da inen) her yolcunun
   * terminalde bıraktığı harcama (₺; çarşı, yeme içme, otopark). Yalnızca uçağa gerçekten binen yolcudan.
   */
  passengerSpend: 1.5,
  /** Bilet esnekliği: talep × (varsayılan ücret ÷ ücret)^e, en çok bu kat. */
  fareElasticity: 1,
  maxFareBoost: 2,
  /** Sefer sıklığı: talep × (1 − e^(−günlük sefer ÷ ölçek)). */
  frequencyScale: 1.5,
  /** Haritadaki iki havalimanı arasında kara yolculuğuyla yarış (logit ölçeği, dk). */
  groundTau: 15,
  /** Yolcunun havalimanında geçirdiği süre (dk; bilet, güvenlik, biniş) — kara yolculuğu ile karşılaştırma için. */
  processMinutes: 45,
  /**
   * Yolcuların kalkış saati tercihi (saat başına göreli ağırlık): bir hattın yolcuları seferlere
   * kalkış saatlerinin bu ağırlıklarıyla dağılır.
   */
  departureProfile: [0.1, 0.05, 0.05, 0.05, 0.1, 0.3, 0.9, 1.3, 1.3, 1.1, 1, 1, 1, 1, 1, 1, 1.1, 1.3, 1.4, 1.3, 1.1, 0.8, 0.5, 0.2] as readonly number[],
} as const;
