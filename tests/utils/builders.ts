import { StudentProfileSchema, type StudentProfile } from "../../src/contracts";

// Profiles use src/contracts (validated via the Zod schema). Programme shape below is still local: TODO(contracts) map to ProgramEdition once stable.
// Synthetic data only: no real people, emails use the reserved example.test domain.

export interface SyntheticProgramme {
  id: string;
  name: string;
  institution: string;
  country: string;
  level: "bachelor" | "master" | "phd";
  minCgpa: { value: number; scale: number };
  minIelts?: number;
  deadline: string; // ISO date
}

let seq = 0;
const nextId = (p: string) => `${p}-${String(++seq).padStart(4, "0")}`;
/** Call in beforeEach for stable ids across tests. */
export const resetBuilderSequence = () => void (seq = 0);

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

/** A valid, synthetic StudentProfile (contracts-validated). Override any field, nested objects merge one level deep. */
export function buildProfile(over: DeepPartial<StudentProfile> = {}): StudentProfile {
  const id = over.id ?? nextId("profile");
  const base = {
    id,
    userId: `user-${id}`,
    anonymousId: null,
    version: 1,
    personal: { displayName: `Test Student ${id}`, nationality: "NG", residenceCountry: "NG", timeZone: "Africa/Lagos", locale: "en" },
    academic: {
      highestDegree: { level: "bachelor", field: "Computer Science", country: "NG", completionYear: 2025, expected: false },
      grade: { scale: "gpa_5", value: 4.2 },
      coursework: [],
      languageTests: [{ test: "ielts_academic", overall: 7, year: 2025, planned: false }],
      workExperience: "0-1",
    },
    preferences: { desiredDegreeType: "master", interestKeywords: [], desiredFields: ["Computer Science"], studyEnvironments: [] },
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const merged = {
    ...base,
    ...over,
    personal: { ...base.personal, ...over.personal },
    academic: { ...base.academic, ...over.academic },
    preferences: { ...base.preferences, ...over.preferences },
  };
  return StudentProfileSchema.parse(merged);
}

export function buildProgramme(over: Partial<SyntheticProgramme> = {}): SyntheticProgramme {
  const id = over.id ?? nextId("programme");
  return {
    id,
    name: `MSc Test ${id}`,
    institution: "Example University",
    country: "DE",
    level: "master",
    minCgpa: { value: 3, scale: 5 },
    minIelts: 6.5,
    deadline: "2026-05-31",
    ...over,
  };
}

export const buildMany = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
