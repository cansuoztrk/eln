import type { Building } from "../world/world";
import { POPULATION } from "./balance";
import type { CityState } from "./CityState";
import type { EducationLevel, Household, HouseholdKind } from "./state";

export interface HouseholdSpec {
  kind: HouseholdKind;
  size: number;
}

/**
 * Vatandaşlar hane olarak tutulur. Bu sistem yeni haneleri konut tipine göre üretir ve
 * hanelerin demografik bilgisini (yaş grupları, eğitim, gelir türü) tanımlar. Bütün
 * rastgelelik kentin kayıtlı üretecinden gelir: aynı kayıt aynı haneleri üretir.
 */
export class CitizenSystem {
  constructor(private readonly city: CityState) {}

  /** Konut tipine göre hane türü ve büyüklüğü; `room` kişiden büyük olamaz. */
  drawSpec(home: Building, room: number): HouseholdSpec | null {
    if (room < 1) return null;
    const rng = this.city.rng;
    const mix = POPULATION.householdMix[home.defId] ?? POPULATION.householdMix.default;
    let kind = rng.weighted(mix) as HouseholdKind;
    const shape = POPULATION.householdSize[kind];
    let size = shape.min + rng.weighted(shape.weights);
    if (size > room) {
      if (kind === 0 && room < shape.min) {
        // Aile sığmıyor: yerine genç yetişkin hanesi.
        kind = 1;
        size = Math.min(room, 2);
      } else {
        size = room;
      }
    }
    return { kind, size };
  }

  /** Haneyi oluşturur (kente eklemez). `universityAccess`: kentin üniversite kapsamı (0–1). */
  create(spec: HouseholdSpec, home: Building, minutes: number, universityAccess: number): Household {
    const rng = this.city.rng;
    const h: Household = {
      id: this.city.nextHouseholdId++,
      kind: spec.kind,
      home: home.id,
      size: spec.size,
      kids: 0,
      teens: 0,
      students: 0,
      workers: 0,
      jobs: [],
      education: 0,
      happiness: 0,
      unrest: 0,
      since: minutes,
    };
    switch (spec.kind) {
      case 0:
        h.workers = Math.min(2, spec.size);
        for (let i = h.workers; i < spec.size; i++) {
          if (rng.float() < POPULATION.kidShare) h.kids++;
          else h.teens++;
        }
        break;
      case 1:
        h.workers = spec.size;
        break;
      case 2:
        h.students = spec.size;
        break;
      case 3:
        break;
    }
    if (spec.kind === 2) {
      h.education = 1;
    } else {
      const base = POPULATION.educationMix[home.defId] ?? POPULATION.educationMix.default;
      const pull = POPULATION.educationPull * Math.max(0, Math.min(1, universityAccess));
      h.education = rng.weighted([base[0], base[1], base[2] + pull]) as EducationLevel;
    }
    return h;
  }
}

/** Hanedeki emekli (çalışmayan yetişkin) sayısı. */
export function seniorsOf(h: Household): number {
  return Math.max(0, h.size - h.kids - h.teens - h.students - h.workers);
}

/** Hanenin ihtiyaçları (0–1): mutluluk faktörleriyle aynı adlar; arayüzde gösterilir. */
export const NEED_NAMES = {
  housing: "Konut",
  jobs: "İş",
  water: "Su",
  electricity: "Elektrik",
  health: "Sağlık",
  education: "Eğitim",
  safety: "Güvenlik",
  social: "Sosyal yaşam",
  environment: "Çevre",
  economy: "Ekonomi",
  tax: "Vergi yükü",
} as const;
