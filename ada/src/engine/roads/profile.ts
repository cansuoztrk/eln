/**
 * Yolun enine kesiti (dünya birimi; bir kare = 1): asfaltın yarı genişliği, ortadaki ayırıcının
 * (çift çizgi, refüj, bariyer) yarı genişliği ve yön başına şerit sayısı. Yol boyası
 * (`RoadLayer`) ile araçların şerit konumu aynı tablodan gelir; araç asfaltın dışına çıkmaz.
 * Şerit sayısı katalogdaki (`ROAD_TYPES[].lanes`) ile aynıdır; bir birim testi denetler.
 */
export interface RoadProfile {
  halfWidth: number;
  median: number;
  lanes: number;
}

export const ROAD_PROFILES: Readonly<Record<number, RoadProfile>> = {
  1: { halfWidth: 0.35, median: 0, lanes: 1 },
  2: { halfWidth: 0.27, median: 0, lanes: 1 },
  3: { halfWidth: 0.4, median: 0.03, lanes: 2 },
  4: { halfWidth: 0.45, median: 0.07, lanes: 3 },
  5: { halfWidth: 0.46, median: 0.03, lanes: 3 },
};

export function roadProfile(type: number): RoadProfile {
  return ROAD_PROFILES[type] ?? ROAD_PROFILES[1];
}

/** Bir şeridin ortasının yol ekseninden sağa uzaklığı (şerit 0 ayırıcıya en yakın olandır). */
export function laneOffset(type: number, lane: number): number {
  const p = roadProfile(type);
  const j = Math.min(p.lanes - 1, Math.max(0, lane));
  return p.median + ((p.halfWidth - p.median) * (j + 0.5)) / p.lanes;
}

function glslTable(name: string, pick: (p: RoadProfile) => number): string {
  const rows = Object.entries(ROAD_PROFILES)
    .filter(([t]) => t !== "1")
    .map(([t, p]) => `  if (t == ${t}) return ${pick(p).toFixed(3)};`);
  return `float ${name}(int t) {\n${rows.join("\n")}\n  return ${pick(ROAD_PROFILES[1]).toFixed(3)};\n}`;
}

/** Aynı tablo, yol gölgelendiricisi için (`adaHalfW`, `adaMedian`, `adaLanes`). */
export const ROAD_PROFILE_GLSL = [glslTable("adaHalfW", (p) => p.halfWidth), glslTable("adaMedian", (p) => p.median), glslTable("adaLanes", (p) => p.lanes)].join("\n");
