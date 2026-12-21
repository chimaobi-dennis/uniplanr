/**
 * Synthetic seed data (pure, no database access). Everything here is fictional:
 * no real personal data, no real keys. Unit-tested in prisma/seed/data.test.ts.
 */

export const ROLES = [
  "student",
  "advisor",
  "support",
  "content_editor",
  "catalog_contributor",
  "catalog_manager",
  "admin",
  "owner",
] as const;

export const PERMISSIONS = [
  "users.read", "users.write", "users.export", "users.impersonate",
  "catalog.read", "catalog.submit", "catalog.write", "catalog.publish",
  "knowledge.write", "knowledge.publish",
  "steps.write", "steps.publish",
  "billing.read", "billing.refund", "billing.providers.edit",
  "ai.routes.edit", "ai.models.edit",
  "audit.read", "settings.write",
  "advisor.workspace", "portal_access.reveal",
  "ingestion.run", "ingestion.review",
  "email.write",
] as const;

/** role -> permissions. `owner` and `admin` get everything except the advisor-only vault reveal. */
export const ROLE_PERMISSIONS: Record<(typeof ROLES)[number], readonly string[]> = {
  student: [],
  advisor: ["advisor.workspace", "portal_access.reveal", "catalog.read"],
  support: ["users.read", "catalog.read"],
  content_editor: ["knowledge.write", "knowledge.publish", "catalog.read"],
  catalog_contributor: ["catalog.read", "catalog.submit"],
  catalog_manager: ["catalog.read", "catalog.write", "catalog.publish", "ingestion.run", "ingestion.review", "steps.write", "steps.publish"],
  admin: PERMISSIONS.filter((p) => p !== "portal_access.reveal" && p !== "billing.providers.edit"),
  owner: PERMISSIONS.filter((p) => p !== "portal_access.reveal"),
};

export const COUNTRIES = [
  { code: "SE", name: "Sweden", timezone: "Europe/Stockholm", continent: "Europe", phoneCode: "+46", isStudyDestination: true },
  { code: "NG", name: "Nigeria", timezone: "Africa/Lagos", continent: "Africa", phoneCode: "+234", isStudyDestination: false },
  { code: "GH", name: "Ghana", timezone: "Africa/Accra", continent: "Africa", phoneCode: "+233", isStudyDestination: false },
  { code: "IN", name: "India", timezone: "Asia/Kolkata", continent: "Asia", phoneCode: "+91", isStudyDestination: false },
  { code: "DE", name: "Germany", timezone: "Europe/Berlin", continent: "Europe", phoneCode: "+49", isStudyDestination: true },
] as const;

export const CITIES = [
  { slug: "demoville", name: "Demoville", countryCode: "SE", about: "Synthetic city for tests." },
  { slug: "sampleby", name: "Sampleby", countryCode: "SE", about: "Synthetic city for tests." },
  { slug: "exampelstad", name: "Exampelstad", countryCode: "SE", about: "Synthetic city for tests." },
] as const;

export const UNIVERSITIES = [
  { slug: "demo-university", name: "Demo University", universityCode: "DEMO", city: "demoville", ranking: 120, partnership: true },
  { slug: "sample-institute-of-technology", name: "Sample Institute of Technology", universityCode: "SIT", city: "sampleby", ranking: 250, partnership: false },
  { slug: "exempel-university-college", name: "Exempel University College", universityCode: "EXU", city: "exampelstad", ranking: null, partnership: false },
] as const;

export const ADMISSION_PERIODS = [
  { portalPeriodId: "30", portalCode: "HT_2027", label: "Autumn 2027", term: "autumn", academicYear: 2027, status: "open", opensAt: "2026-10-16T09:00:00Z", closesAt: "2027-01-15T22:59:00Z" },
  { portalPeriodId: "31", portalCode: "HT_2028", label: "Autumn 2028", term: "autumn", academicYear: 2028, status: "upcoming", opensAt: "2027-10-15T09:00:00Z", closesAt: "2028-01-15T22:59:00Z" },
] as const;

export const PORTAL_URL_TEMPLATES = [
  { kind: "addtobasket", template: "https://www.universityadmissions.se/intl/addtobasket?period={period_code}&id={program_code}" },
  { kind: "search", template: "https://www.universityadmissions.se/intl/search?freeText={program_code}&period={period_id}&sortBy=relevance" },
  { kind: "crawl", template: "https://www.universityadmissions.se/intl/search?period={period_id}&sortBy=nameAsc&programmes=true&advancedLevel=true&searchableOnly=true&languageOfInstruction=en" },
] as const;

export const DOCUMENT_TYPES = [
  { slug: "sop", name: "Statement of purpose", abbreviation: "SOP", isWritable: true },
  { slug: "cv", name: "Curriculum vitae", abbreviation: "CV", isWritable: true },
  { slug: "lor", name: "Letter of recommendation", abbreviation: "LOR", isWritable: true },
  { slug: "motivation-letter", name: "Motivation letter", abbreviation: null, isWritable: true },
  { slug: "transcript", name: "Academic transcript", abbreviation: null, isWritable: false },
  { slug: "degree-certificate", name: "Degree certificate", abbreviation: null, isWritable: false },
  { slug: "passport", name: "Passport copy", abbreviation: null, isWritable: false },
  { slug: "language-test", name: "English language test result", abbreviation: null, isWritable: false },
  { slug: "proof-of-citizenship", name: "Proof of citizenship", abbreviation: null, isWritable: false },
] as const;

export interface SeedProgram {
  slug: string;
  university: string;
  name: string;
  fields: string[];
  credits: number;
  durationMonths: number;
  /** programme code for the open edition */
  code: string;
  tuitionTotal: number;
  tuitionFirstInstalment: number;
  deadline: string;
  documents: { type: string; required: boolean; wordLimit?: number }[];
  siEligible: boolean;
}

export const PROGRAMS: SeedProgram[] = [
  { slug: "msc-computer-science-demo", university: "demo-university", name: "Computer Science, Master's Programme", fields: ["computer science"], credits: 120, durationMonths: 24, code: "DEMO-M-CS", tuitionTotal: 280000, tuitionFirstInstalment: 70000, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "sop", required: true, wordLimit: 800 }, { type: "cv", required: true }, { type: "transcript", required: true }], siEligible: true },
  { slug: "msc-sustainable-energy-demo", university: "demo-university", name: "Sustainable Energy Systems, Master's Programme", fields: ["energy", "engineering"], credits: 120, durationMonths: 24, code: "DEMO-M-SES", tuitionTotal: 260000, tuitionFirstInstalment: 65000, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "motivation-letter", required: true, wordLimit: 600 }, { type: "transcript", required: true }], siEligible: true },
  { slug: "msc-data-science-sit", university: "sample-institute-of-technology", name: "Data Science, Master's Programme", fields: ["data science", "statistics"], credits: 120, durationMonths: 24, code: "SIT-M-DS", tuitionTotal: 300000, tuitionFirstInstalment: 75000, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "sop", required: true, wordLimit: 1000 }, { type: "lor", required: false }, { type: "transcript", required: true }], siEligible: false },
  { slug: "msc-public-health-sit", university: "sample-institute-of-technology", name: "Public Health, Master's Programme", fields: ["public health"], credits: 60, durationMonths: 12, code: "SIT-M-PH", tuitionTotal: 150000, tuitionFirstInstalment: 75000, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "motivation-letter", required: true, wordLimit: 500 }, { type: "cv", required: true }], siEligible: true },
  { slug: "msc-business-analytics-exu", university: "exempel-university-college", name: "Business Analytics, Master's Programme", fields: ["business", "analytics"], credits: 120, durationMonths: 24, code: "EXU-M-BA", tuitionTotal: 240000, tuitionFirstInstalment: 60000, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "sop", required: true, wordLimit: 700 }, { type: "language-test", required: true }], siEligible: false },
  { slug: "msc-architecture-exu", university: "exempel-university-college", name: "Architecture and Urban Design, Master's Programme", fields: ["architecture"], credits: 120, durationMonths: 24, code: "EXU-M-AUD", tuitionTotal: 270000, tuitionFirstInstalment: 67500, deadline: "2027-01-15T22:59:00Z", documents: [{ type: "cv", required: true }, { type: "motivation-letter", required: true, wordLimit: 600 }], siEligible: false },
];

export const SCHOLARSHIPS = [
  { slug: "demo-global-scholarship", name: "Demo Global Scholarship", funder: "Demo Foundation (fictional)", scope: "list", applicationMode: "separate_application", cycleYear: 2027, deadline: "2027-02-01T22:59:00Z" },
  { slug: "sit-excellence-award", name: "SIT Excellence Award", funder: "Sample Institute of Technology (fictional)", scope: "university", applicationMode: "automatic_with_admission", cycleYear: 2027, deadline: "2027-01-15T22:59:00Z" },
] as const;

/** The four default tracks (admin can add more). */
export const TRACKS = [
  { key: "admission", name: "Admission", icon: "graduation-cap", sortOrder: 10, entitlementKey: null, phases: ["research", "documents", "portal", "decision"] },
  { key: "scholarships", name: "Scholarships", icon: "award", sortOrder: 20, entitlementKey: "scholarships", phases: ["find", "prepare", "apply"] },
  { key: "visa", name: "Visa and residence permit", icon: "passport", sortOrder: 30, entitlementKey: null, phases: ["prepare", "apply", "decision"] },
  { key: "pre_arrival", name: "Pre-arrival", icon: "plane", sortOrder: 40, entitlementKey: null, phases: ["housing", "insurance", "travel"] },
] as const;

export const PLANS = [
  { key: "free", name: "Free", sortOrder: 0, entitlements: { documents: { perPeriod: 0, starter: 1 }, sms: { monthlyCap: 0 }, channels: ["email", "inapp"], aiBudgetMicros: 500000, scholarships: "teaser" } },
  { key: "pro", name: "Pro", sortOrder: 1, entitlements: { documents: { perPeriod: 5, starter: 0 }, sms: { monthlyCap: 20 }, channels: ["sms", "email", "inapp"], aiBudgetMicros: 5000000, scholarships: "full" } },
  { key: "premium", name: "Premium", sortOrder: 2, entitlements: { documents: { perPeriod: 15, starter: 0 }, sms: { monthlyCap: 60 }, channels: ["sms", "email", "inapp"], aiBudgetMicros: 15000000, scholarships: "full", advisor: true } },
] as const;

export const PLAN_PRICES = [
  { plan: "pro", interval: "monthly", currency: "SEK", amountMinor: 14900 },
  { plan: "pro", interval: "season_pass", currency: "SEK", amountMinor: 49900 },
  { plan: "premium", interval: "monthly", currency: "SEK", amountMinor: 39900 },
  { plan: "premium", interval: "season_pass", currency: "SEK", amountMinor: 129900 },
] as const;

/** Default reminder/email cadences ported from legacy (LEGACY_PARITY section A). Configurable in admin. */
export const EMAIL_RULES = [
  { key: "deadline_alert", name: "Deadline alerts", trigger: "deadline", config: { beforeDays: [30, 14, 7, 3, 1], overdueAfterDays: [1, 3, 7], runsPerDay: 2 } },
  { key: "verification_reminder", name: "Verification reminders", trigger: "unverified_email", config: { afterDays: [1, 2, 3, 4, 5, 6, 7, 8, 9, 14] } },
  { key: "welcome_series", name: "Welcome series", trigger: "signup", config: { afterDays: [1, 3, 7] } },
  { key: "profile_completion", name: "Profile completion", trigger: "incomplete_profile", config: { startAfterDays: 2, everyDays: 3, max: 3 } },
  { key: "recommendations", name: "Programme recommendations", trigger: "weekly", config: { everyDays: 7, minDaysSinceLast: 14, activeWithinDays: 7, requiresProgrammeView: true } },
  { key: "abandonment", name: "Abandonment", trigger: "abandoned_plan", config: { afterDays: [1, 3, 7] } },
  { key: "payment_reminder", name: "Payment reminders", trigger: "pending_order", config: { afterDays: [2, 5, 10] } },
  { key: "reactivation", name: "Reactivation", trigger: "inactive", config: { afterDays: [14, 30] } },
] as const;

export const EMAIL_TEMPLATES = [
  { key: "welcome", subject: "Welcome to Uniplanr", body: "Hi {{name}}, your plan is waiting: {{plan_url}}" },
  { key: "deadline_alert", subject: "{{programme}}: deadline in {{days}} days", body: "The deadline is {{deadline_local}} ({{deadline_tz}})." },
] as const;

export const AI_PROVIDERS = [
  { key: "anthropic", name: "Anthropic", credentialEnvVar: "ANTHROPIC_API_KEY" },
  { key: "openrouter", name: "OpenRouter", credentialEnvVar: "OPENROUTER_API_KEY" },
] as const;

/** Placeholder model rows: real model ids and prices are entered in the AI console, never in code. */
export const AI_MODELS = [
  { provider: "anthropic", modelId: "placeholder-small", displayName: "Small (placeholder)", inputPriceMicros: 1000000, outputPriceMicros: 5000000 },
  { provider: "anthropic", modelId: "placeholder-large", displayName: "Large (placeholder)", inputPriceMicros: 3000000, outputPriceMicros: 15000000 },
] as const;

export const AI_ROUTES = [
  { taskKey: "chat.answer", model: "placeholder-large" },
  { taskKey: "classify", model: "placeholder-small" },
  { taskKey: "ingest.extract", model: "placeholder-small" },
  { taskKey: "ingest.match", model: "placeholder-small" },
  { taskKey: "steps.generate", model: "placeholder-large" },
] as const;

/** Provider rows exist but stay disabled with no credentials until an admin adds them. */
export const PAYMENT_PROVIDERS = ["stripe", "paystack", "flutterwave", "remita"] as const;

export const KNOWLEDGE = [
  { slug: "portal-basics", title: "How the application portal works (synthetic)", body: "Synthetic example entry used in tests.", tags: ["portal"], sourceUrl: "https://example.test/portal", appliesTo: ["country:SE"] },
] as const;

export const SETTINGS = [
  { key: "ai.access", value: { mode: "open" } },
  { key: "support.hours", value: { timezone: "Africa/Lagos", days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" } },
  { key: "uploads.limits", value: { maxBytes: 10485760, types: ["pdf", "doc", "docx", "jpg", "jpeg", "png"] } },
  { key: "notifications.retentionDays", value: 30 },
] as const;

export const USERS = [
  { email: "owner@example.test", name: "Test Owner", roles: ["owner"] },
  { email: "admin@example.test", name: "Test Admin", roles: ["admin"] },
  { email: "manager@example.test", name: "Test Catalog Manager", roles: ["catalog_manager"] },
  { email: "advisor@example.test", name: "Test Advisor", roles: ["advisor"] },
  { email: "student@example.test", name: "Test Student", roles: ["student"] },
] as const;
