// TODO(contracts): replace these local shapes with types from src/contracts once ws-0/foundations is merged.
// Synthetic data only: no real people, emails use the reserved example.test domain.

export interface SyntheticProfile {
  id: string;
  name: string;
  email: string;
  nationality: string;
  countryOfStudy: string;
  degreeLevelTarget: "bachelor" | "master" | "phd";
  cgpa: { value: number; scale: number };
  fieldOfStudy: string;
  languageTests: Array<{ test: "IELTS" | "TOEFL"; overall: number }>;
  plan: "free" | "premium";
  createdAt: string;
}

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

export function buildProfile(over: Partial<SyntheticProfile> = {}): SyntheticProfile {
  const id = over.id ?? nextId("profile");
  return {
    id,
    name: `Test Student ${id}`,
    email: `${id}@example.test`,
    nationality: "NG",
    countryOfStudy: "NG",
    degreeLevelTarget: "master",
    cgpa: { value: 4.2, scale: 5 },
    fieldOfStudy: "Computer Science",
    languageTests: [{ test: "IELTS", overall: 7 }],
    plan: "free",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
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
