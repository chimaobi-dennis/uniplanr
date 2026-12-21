import { z } from "zod";

/** Opaque identifier (cuid/uuid/slug). Contracts never assume a format. */
export const IdSchema = z.string().min(1);
export type Id = z.infer<typeof IdSchema>;

/** An absolute point in time, ISO-8601 with offset (e.g. 2027-01-15T23:59:00+01:00 or ...Z). */
export const InstantSchema = z.iso.datetime({ offset: true });
export type Instant = z.infer<typeof InstantSchema>;

function isIanaTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
/** IANA time zone name, e.g. "Europe/Stockholm". */
export const IanaTimeZoneSchema = z.string().refine(isIanaTimeZone, "Invalid IANA time zone");
export type IanaTimeZone = z.infer<typeof IanaTimeZoneSchema>;

/** ISO 3166-1 alpha-2. */
export const CountryCodeSchema = z.string().regex(/^[A-Z]{2}$/);
export type CountryCode = z.infer<typeof CountryCodeSchema>;

/** ISO 4217. */
export const CurrencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const LocaleSchema = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);
export type Locale = z.infer<typeof LocaleSchema>;

/** Money in minor units (e.g. öre, cents). Never floats. */
export const MoneySchema = z.object({
  amountMinor: z.number().int(),
  currency: CurrencyCodeSchema,
});
export type Money = z.infer<typeof MoneySchema>;

/**
 * Deadline rule (LEGACY_PARITY M9): stored as an instant PLUS the institution's IANA
 * time zone. Students see both; reminders are computed from the instant.
 */
export const DeadlineSchema = z.object({
  at: InstantSchema,
  timeZone: IanaTimeZoneSchema,
  label: z.string().optional(),
});
export type Deadline = z.infer<typeof DeadlineSchema>;

/** Where a fact came from. Every extracted or curated fact should carry one. */
export const SourceRefSchema = z.object({
  url: z.string().url(),
  quote: z.string().optional(),
  page: z.number().int().positive().optional(),
  contentHash: z.string().optional(),
  fetchedAt: InstantSchema.optional(),
});
export type SourceRef = z.infer<typeof SourceRefSchema>;

export const VerificationStatusSchema = z.enum([
  "verified",
  "needs_verification",
  "unverified",
  "unknown", // could not be read confidently; never guessed
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const ProvenanceSchema = z.object({
  source: SourceRefSchema.optional(),
  verification: VerificationStatusSchema.default("unverified"),
  verifiedAt: InstantSchema.optional(),
  verifiedBy: IdSchema.optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** Review lifecycle for admin-managed data (programme editions, scholarships, templates, knowledge). */
export const ReviewStatusSchema = z.enum(["draft", "in_review", "published", "archived"]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const PageRequestSchema = z.object({
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(50),
});
export type PageRequest = z.infer<typeof PageRequestSchema>;

export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable(), total: z.number().int().nonnegative().optional() });
export type Page<T> = { items: T[]; nextCursor: string | null; /** total matches when cheap to compute */ total?: number };
