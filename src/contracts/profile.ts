import { z } from "zod";
import { CountryCodeSchema, CurrencyCodeSchema, IdSchema, InstantSchema } from "./common";

export const DegreeLevelSchema = z.enum(["secondary", "bachelor", "master", "phd", "other"]);
export type DegreeLevel = z.infer<typeof DegreeLevelSchema>;

export const GradeScaleSchema = z.enum([
  "gpa_4", "gpa_5", "gpa_10", "percentage", "uk_class", "german_1_5", "ects", "swedish", "custom",
]);
export type GradeScale = z.infer<typeof GradeScaleSchema>;

export const GradeSchema = z.object({
  scale: GradeScaleSchema,
  value: z.number(),
  /** Needed when scale = custom, or the scale has a non-standard maximum. */
  max: z.number().positive().optional(),
});
export type Grade = z.infer<typeof GradeSchema>;

export const LanguageTestSchema = z.enum([
  "ielts_academic", "toefl_ibt", "pte_academic", "cambridge_c1", "cambridge_c2", "duolingo", "swedish_english_6", "none",
]);
export type LanguageTest = z.infer<typeof LanguageTestSchema>;

export const LanguageTestResultSchema = z.object({
  test: LanguageTestSchema,
  overall: z.number().optional(),
  subscores: z.object({
    reading: z.number().optional(), writing: z.number().optional(),
    listening: z.number().optional(), speaking: z.number().optional(),
  }).optional(),
  /** 5-year recency rule (LEGACY_PARITY S19). */
  year: z.number().int().optional(),
  planned: z.boolean().default(false),
});
export type LanguageTestResult = z.infer<typeof LanguageTestResultSchema>;

export const WorkExperienceBandSchema = z.enum(["0-1", "2-3", "4-6", "6+"]);
export type WorkExperienceBand = z.infer<typeof WorkExperienceBandSchema>;

export const CompletedCoursesSchema = z.array(z.object({
  subject: z.string(),
  /** ECTS-equivalent credits. */
  credits: z.number().nonnegative(),
}));

/** Academic background (about 50% of completion score, LEGACY_PARITY D). */
export const AcademicProfileSchema = z.object({
  highestDegree: z.object({
    level: DegreeLevelSchema,
    field: z.string().optional(),
    area: z.string().optional(),
    institution: z.string().optional(),
    country: CountryCodeSchema.optional(),
    completionYear: z.number().int().optional(),
    expected: z.boolean().default(false),
  }).optional(),
  grade: GradeSchema.optional(),
  coursework: CompletedCoursesSchema.default([]),
  languageTests: z.array(LanguageTestResultSchema).default([]),
  workExperience: WorkExperienceBandSchema.optional(),
});
export type AcademicProfile = z.infer<typeof AcademicProfileSchema>;

export const PreferencesSchema = z.object({
  desiredDegreeType: z.enum(["master", "phd"]).default("master"),
  /** up to 10 keywords, up to 3 fields, up to 3 environments (LEGACY_PARITY S19). */
  interestKeywords: z.array(z.string()).max(10).default([]),
  desiredFields: z.array(z.string()).max(3).default([]),
  studyEnvironments: z.array(z.string()).max(3).default([]),
  targetIntake: z.string().optional(), // e.g. "HT_2027"
  budget: z.object({
    maxTuitionPerYearMinor: z.number().int().nonnegative().optional(),
    currency: CurrencyCodeSchema.optional(),
    needsFunding: z.boolean().optional(),
  }).optional(),
  feePreference: z.enum(["free_only", "paid_ok", "scholarship_needed"]).optional(),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const PersonalSchema = z.object({
  displayName: z.string().optional(),
  nationality: CountryCodeSchema.optional(),
  residenceCountry: CountryCodeSchema.optional(),
  dateOfBirth: z.iso.date().optional(),
  phone: z.string().optional(),
  timeZone: z.string().optional(),
  locale: z.string().optional(),
});
export type Personal = z.infer<typeof PersonalSchema>;

/**
 * One *active* profile per student; history kept as versions (LEGACY_PARITY S19).
 * Every field is optional: the chat fills it live and asks only for what is missing.
 */
export const StudentProfileSchema = z.object({
  id: IdSchema,
  /** Owner: a user, or an anonymous session until claimed. */
  userId: IdSchema.nullable(),
  anonymousId: IdSchema.nullable(),
  version: z.number().int().positive(),
  personal: PersonalSchema.default({}),
  academic: AcademicProfileSchema.default({ coursework: [], languageTests: [] }),
  preferences: PreferencesSchema.default({ desiredDegreeType: "master", interestKeywords: [], desiredFields: [], studyEnvironments: [] }),
  updatedAt: InstantSchema,
});
export type StudentProfile = z.infer<typeof StudentProfileSchema>;

/** Partial update as sent by chat `updateProfile` / forms. Deep-partial of the profile body. */
export const ProfilePatchSchema = z.object({
  personal: PersonalSchema.partial().optional(),
  academic: AcademicProfileSchema.partial().optional(),
  preferences: PreferencesSchema.partial().optional(),
});
export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;

export const ProfileCompletenessSchema = z.object({
  score: z.number().min(0).max(100),
  missing: z.array(z.string()),
});
export type ProfileCompleteness = z.infer<typeof ProfileCompletenessSchema>;
